# tinyhttp v2: Implementation Guide

This is the follow-up to `IMPLEMENTATION.md`. v1 served **one client at a time** and only `GET`/`HEAD`.
v2 adds:

1. **Concurrency with a thread pool.** The main thread accepts connections and 8 worker threads serve them.
2. **More request methods.** `OPTIONS` (on every path) and `POST /echo` (a request body, sent back).

As in v1, every code block is the **complete file**. Work through the steps in order: each one ends at a
**checkpoint** where the project builds and the tests pass. The code was compiled with
`-Wall -Wextra -Wpedantic -Werror` plus the extra warnings, and tested with CTest under
AddressSanitizer + UBSan **and** under ThreadSanitizer. It was also checked with curl, with a 300-request
parallel load test under TSan (0 reports) and with macOS `leaks` (0 leaks). clang-tidy and clang-format
were not installed when this was checked, so run them yourself (§12).

**What it does (v2)**
- `GET` / `HEAD` / `OPTIONS` / `POST`. Any other method gets `501`. A method the server implements but
  this path doesn't accept gets `405` plus an `Allow` header built from the route table.
- Routes: `/health` (`GET`, `HEAD`, `OPTIONS`), `/echo` (`POST`, `OPTIONS`). Every other path is a static
  file from `public/` (`GET`, `HEAD`, `OPTIONS`).
- Up to 8 clients are served at the same time. Up to 64 more wait in a queue, and beyond that, in the kernel's listen backlog.
- Request headers are now parsed: `Content-Length` (max 1 MiB) is used, and `Transfer-Encoding` is rejected.
- Status codes: 200, **204**, 400, 403, 404, 405, **411**, **413**, 414, 431, 500, **501**, 505.

---

## 0. How Go does it (your gorilla/mux question)

gorilla/mux is **only a router**, the same job as our `router.c`. The concurrency comes from Go's `net/http`:
`Server.Serve` loops on `Accept()` and runs `go c.serve()` for **each connection**, so there is one goroutine
per connection. Goroutines are cheap because the Go runtime multiplexes them onto a few OS threads and
parks blocked ones on kqueue/epoll (the "netpoller").

C has no goroutines. OS threads cost roughly 512 KiB of stack each and are expensive to create, so we build
what the Go runtime does underneath: **a fixed pool of threads fed by a queue**.

| Go (`net/http` + gorilla/mux) | tinyhttp v2 (C) |
|---|---|
| `ln.Accept()` loop in `Server.Serve` | `accept()` loop in `server_run` (main thread) |
| `go c.serve(ctx)`: one goroutine per connection | `fd_queue_push`: a worker thread from the pool picks it up |
| Go scheduler: M goroutines on N OS threads | `WORKER_COUNT` pthreads popping from `FdQueue` |
| `chan` with a buffer | `FdQueue`: mutex + 2 condition variables + ring buffer |
| `r.HandleFunc("/echo", h).Methods("POST")` | `{"/echo", HTTP_POST \| HTTP_OPTIONS, handle_echo}` in `ROUTES[]` |
| mux returns 405 for a wrong method | `router_dispatch` returns 405 + `Allow` from the bitmask |
| `r.Body` (an `io.Reader`) | `char *body`, exactly `Content-Length` bytes on the heap |
| `http.MaxBytesReader` | `HTTP_BODY_MAX` checked while parsing `Content-Length` → 413 |

---

## 1. What changes

```
tinyHTTPServer/
├── NEXT_IMPLEMENTATION.md      ← this file
├── CMakeLists.txt              CHANGED  pthreads, TSan option, 2 new tests
├── src/
│   ├── http_status.h           CHANGED  204, 411, 413, 501
│   ├── fd_queue.h/.c           NEW      thread-safe bounded queue of client fds
│   ├── http_request.h/.c       CHANGED  method bit flags, header parsing, Content-Length
│   ├── http_response.h/.c      CHANGED  Allow header per route, 204 for OPTIONS
│   ├── router.h/.c             CHANGED  per-route method bitmask, 405/501, POST /echo
│   ├── server.h/.c             CHANGED  worker pool, signal mask, reads the request body
│   ├── static_files.h/.c       unchanged
│   └── main.c                  unchanged
└── tests/
    ├── check.h                 unchanged
    ├── test_fd_queue.c         NEW
    ├── test_http_request.c     CHANGED  method + header tests
    ├── test_router.c           NEW
    └── test_static_files.c     unchanged
```

**Dependency direction** (each module only knows about the ones to its right):

```
main → server ─┬→ fd_queue → pthreads
               ├→ router ─┬→ static_files → http_response → http_status
               │          └→ http_request ───────────────→ http_status
               └→ http_request
```

**Order of work and checkpoints**

| Step | Files | Checkpoint |
|---|---|---|
| 1 | `CMakeLists.txt`, `http_status.h` | builds; the v1 tests pass |
| 2 | `fd_queue.h/.c`, `test_fd_queue.c` | `test_fd_queue` passes under ASan **and** TSan |
| 3 | `http_request.h/.c`, `test_http_request.c` | `test_http_request` passes (the v1 router still compiles) |
| 4 | `http_response.h/.c` | builds (temporarily, 405 has no `Allow` header) |
| 5 | `router.h/.c`, `server.h/.c`, `test_router.c` | everything green; try it with curl |

While you work, keep the `foreach(test_name IN ITEMS ...)` list in `CMakeLists.txt` to the test files that
**exist**. CMake refuses to configure if one is missing. Add `test_fd_queue` in step 2 and `test_router` in step 5.

---

## 2. Step 1: `CMakeLists.txt`

What changed from v1:
- `find_package(Threads REQUIRED)` + `Threads::Threads` is the portable way to link pthreads. On macOS
  they're in libc, but on Linux this adds `-pthread`. It's linked `PUBLIC` into the core library, so the tests get it too.
- **`TINYHTTP_TSAN`**: ThreadSanitizer finds **data races** (two threads touching the same memory, at least one
  writing, with no lock) and lock misuse. A race is undefined behaviour that tests usually don't catch,
  because it only shows up on some runs. TSan finds it on the first run that executes the racy code.
- ASan and TSan can't be in the same binary, so CMake refuses that combination: use one build directory for each.

```cmake
cmake_minimum_required(VERSION 3.20)
project(tinyhttp VERSION 0.2.0 LANGUAGES C)

# ---- Language standard: strict C17, no GNU extensions -----------------------
set(CMAKE_C_STANDARD 17)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON) # for clang-tidy and editors (clangd)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Debug CACHE STRING "Build type" FORCE)
endif()

# ---- Options ----------------------------------------------------------------
option(TINYHTTP_SANITIZE "Build with AddressSanitizer + UndefinedBehaviorSanitizer" OFF)
option(TINYHTTP_TSAN "Build with ThreadSanitizer (data races, lock misuse)" OFF)
option(TINYHTTP_WERROR "Treat compiler warnings as errors" OFF)
option(TINYHTTP_CLANG_TIDY "Run clang-tidy on every file while building" OFF)

if(TINYHTTP_SANITIZE AND TINYHTTP_TSAN)
  message(FATAL_ERROR "ASan and TSan cannot be combined: use one build dir for each")
endif()

if(TINYHTTP_CLANG_TIDY)
  find_program(CLANG_TIDY_EXE
    NAMES clang-tidy clang-tidy-mp-19 clang-tidy-mp-20
    HINTS /opt/homebrew/opt/llvm/bin /usr/local/opt/llvm/bin)
  if(CLANG_TIDY_EXE)
    set(CMAKE_C_CLANG_TIDY ${CLANG_TIDY_EXE})
  else()
    message(WARNING "TINYHTTP_CLANG_TIDY is ON but clang-tidy was not found")
  endif()
endif()

find_package(Threads REQUIRED) # pthreads, portably (-pthread where needed)

# ---- Shared flags (an INTERFACE target: anything linking it inherits these) --
add_library(tinyhttp_flags INTERFACE)
target_compile_definitions(tinyhttp_flags INTERFACE _POSIX_C_SOURCE=200809L)
target_compile_options(tinyhttp_flags INTERFACE
  -Wall -Wextra -Wpedantic
  -Wshadow -Wconversion -Wsign-conversion
  -Wformat=2 -Wstrict-prototypes -Wmissing-prototypes
  -Wcast-qual -Wnull-dereference -Wvla
  $<$<BOOL:${TINYHTTP_WERROR}>:-Werror>)

if(TINYHTTP_SANITIZE)
  target_compile_options(tinyhttp_flags INTERFACE
    -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer)
  target_link_options(tinyhttp_flags INTERFACE -fsanitize=address,undefined)
endif()

if(TINYHTTP_TSAN)
  target_compile_options(tinyhttp_flags INTERFACE -fsanitize=thread -fno-omit-frame-pointer)
  target_link_options(tinyhttp_flags INTERFACE -fsanitize=thread)
endif()

# ---- Core library (everything except main, so tests can link it) ------------
add_library(tinyhttp_core STATIC
  src/fd_queue.c
  src/http_request.c
  src/http_response.c
  src/static_files.c
  src/router.c
  src/server.c)
target_include_directories(tinyhttp_core PUBLIC src)
target_link_libraries(tinyhttp_core PUBLIC tinyhttp_flags Threads::Threads)

# ---- Server executable ------------------------------------------------------
add_executable(tinyhttp src/main.c)
target_link_libraries(tinyhttp PRIVATE tinyhttp_core)

# ---- Tests (run with: ctest --test-dir build) --------------------------------
enable_testing()
foreach(test_name IN ITEMS test_fd_queue test_http_request test_router test_static_files)
  add_executable(${test_name} tests/${test_name}.c)
  target_link_libraries(${test_name} PRIVATE tinyhttp_core)
  target_compile_definitions(${test_name} PRIVATE
    TINYHTTP_TEST_ROOT="${CMAKE_CURRENT_SOURCE_DIR}/public")
  add_test(NAME ${test_name} COMMAND ${test_name})
endforeach()
```

---

## 3. Step 1: `src/http_status.h`

Four new codes:
- **204 No Content**: the answer to `OPTIONS`. RFC 9110 forbids a body **and** a `Content-Length` on a 204.
- **411 Length Required**: a `POST` without `Content-Length`. Without it we can't tell where the body ends.
- **413 Content Too Large**: the body is over 1 MiB.
- **501 Not Implemented**: a method we don't implement at all (`PUT`, `DELETE`, …), or `Transfer-Encoding`.

The `switch` still has no `default`, so `-Wall` reminds you to add a reason phrase for each new code.

```c
#ifndef TINYHTTP_HTTP_STATUS_H
#define TINYHTTP_HTTP_STATUS_H

/* The only status codes this server ever sends. */
typedef enum {
    HTTP_OK = 200,
    HTTP_NO_CONTENT = 204,
    HTTP_BAD_REQUEST = 400,
    HTTP_FORBIDDEN = 403,
    HTTP_NOT_FOUND = 404,
    HTTP_METHOD_NOT_ALLOWED = 405,
    HTTP_LENGTH_REQUIRED = 411,
    HTTP_CONTENT_TOO_LARGE = 413,
    HTTP_URI_TOO_LONG = 414,
    HTTP_HEADERS_TOO_LARGE = 431,
    HTTP_INTERNAL_ERROR = 500,
    HTTP_NOT_IMPLEMENTED = 501,
    HTTP_VERSION_NOT_SUPPORTED = 505,
} HttpStatus;

static inline const char *http_status_reason(HttpStatus status)
{
    switch (status) {
    case HTTP_OK:
        return "OK";
    case HTTP_NO_CONTENT:
        return "No Content";
    case HTTP_BAD_REQUEST:
        return "Bad Request";
    case HTTP_FORBIDDEN:
        return "Forbidden";
    case HTTP_NOT_FOUND:
        return "Not Found";
    case HTTP_METHOD_NOT_ALLOWED:
        return "Method Not Allowed";
    case HTTP_LENGTH_REQUIRED:
        return "Length Required";
    case HTTP_CONTENT_TOO_LARGE:
        return "Content Too Large";
    case HTTP_URI_TOO_LONG:
        return "URI Too Long";
    case HTTP_HEADERS_TOO_LARGE:
        return "Request Header Fields Too Large";
    case HTTP_INTERNAL_ERROR:
        return "Internal Server Error";
    case HTTP_NOT_IMPLEMENTED:
        return "Not Implemented";
    case HTTP_VERSION_NOT_SUPPORTED:
        return "HTTP Version Not Supported";
    }
    return "Unknown";
}

#endif /* TINYHTTP_HTTP_STATUS_H */
```

> **Checkpoint 1:** `cmake -S . -B build -DTINYHTTP_SANITIZE=ON -DTINYHTTP_WERROR=ON && cmake --build build && ctest --test-dir build`
> builds, and the two v1 tests pass. (List only `test_http_request test_static_files` in the `foreach` for now.)

---

## 4. Step 2: `src/fd_queue.h` / `src/fd_queue.c`, the thread-safe queue

This is the only state shared between threads. The main thread is the **producer** (it pushes client fds)
and the workers are **consumers** (they pop them).

**The parts**
- A **ring buffer**: `fds[64]`, `head` (oldest item), `count`. The next free slot is `(head + count) % CAPACITY`.
  There is no `malloc`, and nothing ever moves.
- A **mutex** (`pthread_mutex_t`): only one thread at a time may read or write the fields.
- Two **condition variables** (`pthread_cond_t`): a way to *sleep until something changes*, without
  spinning. Workers sleep on `not_empty`. The producer sleeps on `not_full` when 64 clients are already waiting.
- `closed`: lets shutdown wake every sleeper and tell it to stop.

**The rules (where the bugs usually are)**
1. **Always wait in a `while` loop**, never an `if`. `pthread_cond_wait` can return without a signal
   (a *spurious wakeup*). Also, another thread can grab the item between the signal and your thread
   getting the lock back. Re-check the condition every time (CERT CON36-C).
2. **`pthread_cond_wait(&cond, &lock)` unlocks the mutex while it sleeps and locks it again before
   returning.** That's why you must hold the lock when you call it.
3. **`signal` vs `broadcast`:** one new item can only be used by one worker, so push uses `signal`. On close,
   **every** sleeper must wake up and see `closed`, so close uses `broadcast` (CERT CON38-C).
4. **Unlock on every return path.** C has no `std::lock_guard`, so count the `unlock` calls by eye.
5. `pop` returns false only when the queue is **closed and empty**. Clients that were already queued at
   shutdown still get served (a graceful drain).

**Error handling:** pthread functions **return** an error number. They don't set `errno`. `init` can fail
(ENOMEM, EAGAIN), so it's checked, and a failed init undoes the earlier inits. `lock`, `unlock`, `wait` and
`signal` can only fail on programming errors (an uninitialised or destroyed object), so their result is
ignored with `(void)`, and a comment in the file says so.

```c
#ifndef TINYHTTP_FD_QUEUE_H
#define TINYHTTP_FD_QUEUE_H

#include <pthread.h>
#include <stdbool.h>
#include <stddef.h>

enum { FD_QUEUE_CAPACITY = 64 };

/*
 * A fixed-size, thread-safe FIFO of file descriptors (a ring buffer).
 * The accept thread pushes client fds; worker threads pop them.
 * Every field is protected by `lock`: touch them only through the functions below.
 */
typedef struct {
    int fds[FD_QUEUE_CAPACITY];
    size_t head;  /* index of the oldest fd */
    size_t count; /* number of fds in the queue */
    bool closed;
    pthread_mutex_t lock;
    pthread_cond_t not_empty; /* signalled when count goes up, or on close */
    pthread_cond_t not_full;  /* signalled when count goes down, or on close */
} FdQueue;

/* Returns 0 on success, or an error number (pthread functions don't set errno). */
int fd_queue_init(FdQueue *q);

/* Only call once no thread is using the queue any more (after pthread_join). */
void fd_queue_destroy(FdQueue *q);

/* Adds fd, waiting while the queue is full. Returns false if the queue is closed. */
bool fd_queue_push(FdQueue *q, int fd);

/*
 * Removes the oldest fd into *fd, waiting while the queue is empty.
 * Returns false only when the queue is closed AND empty, so fds that were
 * queued before the close are still handed out.
 */
bool fd_queue_pop(FdQueue *q, int *fd);

/* Wakes every waiting thread; later pushes fail, pops drain what is left. */
void fd_queue_close(FdQueue *q);

#endif /* TINYHTTP_FD_QUEUE_H */
```

```c
#include "fd_queue.h"

/*
 * pthread_mutex_lock/unlock and pthread_cond_wait/signal/broadcast can only
 * fail on programming errors (an uninitialised or destroyed object). Their
 * results are ignored with (void); the init calls, which can fail on lack of
 * resources, are checked.
 */

int fd_queue_init(FdQueue *q)
{
    q->head = 0;
    q->count = 0;
    q->closed = false;

    int err = pthread_mutex_init(&q->lock, NULL);
    if (err != 0) {
        return err;
    }
    err = pthread_cond_init(&q->not_empty, NULL);
    if (err != 0) {
        (void)pthread_mutex_destroy(&q->lock);
        return err;
    }
    err = pthread_cond_init(&q->not_full, NULL);
    if (err != 0) {
        (void)pthread_cond_destroy(&q->not_empty);
        (void)pthread_mutex_destroy(&q->lock);
        return err;
    }
    return 0;
}

void fd_queue_destroy(FdQueue *q)
{
    (void)pthread_cond_destroy(&q->not_full);
    (void)pthread_cond_destroy(&q->not_empty);
    (void)pthread_mutex_destroy(&q->lock);
}

bool fd_queue_push(FdQueue *q, int fd)
{
    (void)pthread_mutex_lock(&q->lock);
    /* `while`, not `if`: wakeups can be spurious, and another thread may
     * have filled the slot before we got the lock back (CERT CON36-C). */
    while (q->count == FD_QUEUE_CAPACITY && !q->closed) {
        (void)pthread_cond_wait(&q->not_full, &q->lock);
    }
    if (q->closed) {
        (void)pthread_mutex_unlock(&q->lock);
        return false;
    }
    q->fds[(q->head + q->count) % FD_QUEUE_CAPACITY] = fd;
    q->count++;
    (void)pthread_cond_signal(&q->not_empty); /* one new fd: wake one worker */
    (void)pthread_mutex_unlock(&q->lock);
    return true;
}

bool fd_queue_pop(FdQueue *q, int *fd)
{
    (void)pthread_mutex_lock(&q->lock);
    while (q->count == 0 && !q->closed) {
        (void)pthread_cond_wait(&q->not_empty, &q->lock);
    }
    if (q->count == 0) { /* closed and drained */
        (void)pthread_mutex_unlock(&q->lock);
        return false;
    }
    *fd = q->fds[q->head];
    q->head = (q->head + 1) % FD_QUEUE_CAPACITY;
    q->count--;
    (void)pthread_cond_signal(&q->not_full); /* one free slot: wake one pusher */
    (void)pthread_mutex_unlock(&q->lock);
    return true;
}

void fd_queue_close(FdQueue *q)
{
    (void)pthread_mutex_lock(&q->lock);
    q->closed = true;
    /* broadcast, not signal: EVERY waiting thread must wake up and see `closed`. */
    (void)pthread_cond_broadcast(&q->not_empty);
    (void)pthread_cond_broadcast(&q->not_full);
    (void)pthread_mutex_unlock(&q->lock);
}
```

### `tests/test_fd_queue.c`

- `test_fifo_and_close` pins down the close semantics the server's shutdown depends on.
- `test_wraps_around` pushes 3× the capacity through, so `head` wraps past the end of the array.
- `test_many_threads`: 1 producer and 4 consumers move 10,000 items. If the count and the sum are both right,
  every item arrived **exactly once**. Each `Consumer` struct is written only by its own thread and read by
  `main` after `pthread_join`. `join` is a synchronisation point, so this is not a data race (TSan agrees).

```c
#include "check.h"
#include "fd_queue.h"

#include <pthread.h>
#include <stddef.h>

enum { CONSUMER_COUNT = 4, ITEM_COUNT = 10000 };

static void test_fifo_and_close(void)
{
    FdQueue q;
    CHECK(fd_queue_init(&q) == 0);

    CHECK(fd_queue_push(&q, 10));
    CHECK(fd_queue_push(&q, 11));
    CHECK(fd_queue_push(&q, 12));

    int fd = -1;
    CHECK(fd_queue_pop(&q, &fd) && fd == 10); /* first in, first out */

    fd_queue_close(&q);
    CHECK(!fd_queue_push(&q, 13));            /* closed: push refused */
    CHECK(fd_queue_pop(&q, &fd) && fd == 11); /* ...but queued fds still drain */
    CHECK(fd_queue_pop(&q, &fd) && fd == 12);
    CHECK(!fd_queue_pop(&q, &fd)); /* closed and empty: workers exit */

    fd_queue_destroy(&q);
}

static void test_wraps_around(void)
{
    FdQueue q;
    CHECK(fd_queue_init(&q) == 0);
    /* Push and pop more than the capacity so head wraps past the end. */
    for (int i = 0; i < FD_QUEUE_CAPACITY * 3; i++) {
        int fd = -1;
        CHECK(fd_queue_push(&q, i));
        CHECK(fd_queue_pop(&q, &fd) && fd == i);
    }
    fd_queue_destroy(&q);
}

typedef struct {
    FdQueue *queue;
    long long sum; /* written only by its own consumer thread */
    int count;
} Consumer;

static void *consume(void *arg)
{
    Consumer *c = arg;
    int fd;
    while (fd_queue_pop(c->queue, &fd)) {
        c->sum += fd;
        c->count++;
    }
    return NULL;
}

/* One producer, several consumers: every item arrives exactly once.
 * Run this under ThreadSanitizer to also prove there is no data race. */
static void test_many_threads(void)
{
    FdQueue q;
    CHECK(fd_queue_init(&q) == 0);

    pthread_t threads[CONSUMER_COUNT];
    Consumer consumers[CONSUMER_COUNT];
    for (size_t i = 0; i < CONSUMER_COUNT; i++) {
        consumers[i] = (Consumer){.queue = &q, .sum = 0, .count = 0};
        CHECK(pthread_create(&threads[i], NULL, consume, &consumers[i]) == 0);
    }

    for (int i = 1; i <= ITEM_COUNT; i++) {
        CHECK(fd_queue_push(&q, i)); /* blocks whenever the queue is full */
    }
    fd_queue_close(&q);

    long long sum = 0;
    int count = 0;
    for (size_t i = 0; i < CONSUMER_COUNT; i++) {
        CHECK(pthread_join(threads[i], NULL) == 0);
        sum += consumers[i].sum;
        count += consumers[i].count;
    }
    CHECK(count == ITEM_COUNT);
    CHECK(sum == (long long)ITEM_COUNT * (ITEM_COUNT + 1) / 2);

    fd_queue_destroy(&q);
}

int main(void)
{
    test_fifo_and_close();
    test_wraps_around();
    test_many_threads();
    puts("test_fd_queue: all passed");
    return 0;
}
```

> **Checkpoint 2:** add `test_fd_queue` to the `foreach`, then build and run `ctest` in **both** build dirs:
> ```sh
> cmake -S . -B build-tsan -DTINYHTTP_TSAN=ON -DTINYHTTP_WERROR=ON
> cmake --build build-tsan && ctest --test-dir build-tsan --output-on-failure
> ```
> To see TSan catch a bug, temporarily delete the `pthread_mutex_lock`/`unlock` pair in `fd_queue_pop`
> and run `./build-tsan/test_fd_queue`. You get `WARNING: ThreadSanitizer: data race` with both stack traces.

---

## 5. Step 3: `src/http_request.h` / `src/http_request.c`, methods and headers

The parser is still the **trust boundary**, and it's still a pure function with no I/O. Every new rule lives here,
so each one is unit-tested without a socket.

**Methods as bit flags.** `HTTP_GET = 1 << 0`, `HTTP_HEAD = 1 << 1`, … Each method is one bit, so a **set**
of methods is a single `unsigned`: `HTTP_GET | HTTP_HEAD` is "GET or HEAD", and `mask & HTTP_POST` tests membership.
The router uses this to say which methods each route accepts. `HTTP_METHOD_UNKNOWN = 0` is a well-formed method
(`PUT`) that we don't implement: it **parses fine**, and the router answers 501. `http_method_name` is the single
table of names. The parser uses it to recognise methods, and the router uses it to build `Allow`.

**Header parsing** walks the head line by line until the blank line. For each `Name: value` line:
- **Every byte of the name must be a token character** (RFC 9110 `tchar`). That one loop also rejects
  *obsolete line folding* (a line starting with a space) and `Name : value` (a space before the colon). RFC 9112
  requires a 400 for both: proxies disagree on how to read them, and attackers exploit that disagreement.
- The value has its leading and trailing spaces and tabs trimmed. Names are compared case-insensitively (`strncasecmp`).
- **`Content-Length`:** digits only, so no `+`, `-` or spaces inside. The loop checks `n > HTTP_BODY_MAX` **after each
  digit**. `n` is then at most `1048576 * 10 + 9`, so it **can never overflow** (CERT INT30-C), however
  many digits the client sends. A second `Content-Length` → 400.
- **`Transfer-Encoding` → 501.** Chunked bodies aren't supported. Rejecting the header outright also blocks
  **request smuggling**, where a proxy and a server disagree about where a body ends because one trusts
  `Content-Length` and the other `Transfer-Encoding`.
- Any other header is syntax-checked and then ignored.
- `POST` without `Content-Length` → 411.

`HttpRequest.content_length` is `size_t` plus a `bool has_content_length`. That keeps "no header" separate from
"`Content-Length: 0`" without a signed `-1` sentinel. The old `http_request_parse` is split into
`parse_request_line`, `parse_header` and `parse_content_length`. The request-line logic is unchanged.

```c
#ifndef TINYHTTP_HTTP_REQUEST_H
#define TINYHTTP_HTTP_REQUEST_H

#include "http_status.h"

#include <stdbool.h>
#include <stddef.h>

enum {
    HTTP_METHOD_MAX = 7,         /* longest standard method: "OPTIONS" */
    HTTP_PATH_MAX = 1024,        /* longest request target we accept */
    HTTP_VERSION_LENGTH = 8,     /* "HTTP/1.1" */
    HTTP_BODY_MAX = 1024 * 1024, /* largest request body we accept (1 MiB) */
};

/* Each method we implement is one bit, so a SET of methods fits in an
 * unsigned mask: (HTTP_GET | HTTP_HEAD), mask & HTTP_POST, ... */
typedef enum {
    HTTP_METHOD_UNKNOWN = 0, /* well-formed, but not one we implement */
    HTTP_GET = 1 << 0,
    HTTP_HEAD = 1 << 1,
    HTTP_POST = 1 << 2,
    HTTP_OPTIONS = 1 << 3,
    HTTP_METHOD_LAST = HTTP_OPTIONS, /* highest bit, for loops over all methods */
} HttpMethod;

typedef struct {
    char method[HTTP_METHOD_MAX + 1]; /* as sent, e.g. "PUT" (for logging) */
    HttpMethod method_id;             /* HTTP_METHOD_UNKNOWN if not implemented */
    char path[HTTP_PATH_MAX + 1];     /* percent-decoded, query string removed */
    char version[HTTP_VERSION_LENGTH + 1];
    bool has_content_length;
    size_t content_length; /* 0 unless has_content_length; never > HTTP_BODY_MAX */
} HttpRequest;

/* "GET", "HEAD", ... for a single method bit; NULL for HTTP_METHOD_UNKNOWN. */
const char *http_method_name(HttpMethod method);

/*
 * Returns the length of the request head (request line + headers + the
 * terminating blank line) if buf contains a complete head, otherwise 0.
 */
size_t http_request_head_length(const char *buf, size_t len);

/*
 * Parses a complete request head: the request line, then the header fields.
 * Only Content-Length and Transfer-Encoding are interpreted; every header line
 * is still checked for basic syntax.
 * Returns HTTP_OK and fills *out, or the error status to send back.
 */
HttpStatus http_request_parse(const char *head, size_t len, HttpRequest *out);

#endif /* TINYHTTP_HTTP_REQUEST_H */
```

```c
#include "http_request.h"

#include <string.h>
#include <strings.h>

const char *http_method_name(HttpMethod method)
{
    switch (method) {
    case HTTP_GET:
        return "GET";
    case HTTP_HEAD:
        return "HEAD";
    case HTTP_POST:
        return "POST";
    case HTTP_OPTIONS:
        return "OPTIONS";
    case HTTP_METHOD_UNKNOWN:
        return NULL;
    }
    return NULL;
}

size_t http_request_head_length(const char *buf, size_t len)
{
    for (size_t i = 0; i + 3 < len; i++) {
        if (buf[i] == '\r' && buf[i + 1] == '\n' && buf[i + 2] == '\r' && buf[i + 3] == '\n') {
            return i + 4;
        }
    }
    return 0;
}

static const char *find_crlf(const char *buf, size_t len)
{
    for (size_t i = 0; i + 1 < len; i++) {
        if (buf[i] == '\r' && buf[i + 1] == '\n') {
            return buf + i;
        }
    }
    return NULL;
}

static int hex_value(char c)
{
    if (c >= '0' && c <= '9') {
        return c - '0';
    }
    if (c >= 'a' && c <= 'f') {
        return c - 'a' + 10;
    }
    if (c >= 'A' && c <= 'F') {
        return c - 'A' + 10;
    }
    return -1;
}

/* Control characters (incl. NUL and DEL) are never allowed in a path. */
static bool is_control(int c)
{
    return c < 0x20 || c == 0x7f;
}

/* RFC 9110 "tchar": the characters allowed in a header field name. */
static bool is_token_char(char c)
{
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
        return true;
    }
    return c != '\0' && strchr("!#$%&'*+-.^_`|~", c) != NULL;
}

static bool is_valid_method(const char *method, size_t len)
{
    if (len == 0 || len > HTTP_METHOD_MAX) {
        return false;
    }
    for (size_t i = 0; i < len; i++) {
        if (method[i] < 'A' || method[i] > 'Z') {
            return false;
        }
    }
    return true;
}

static HttpMethod method_from_string(const char *method)
{
    for (unsigned bit = 1; bit <= HTTP_METHOD_LAST; bit <<= 1) {
        if (strcmp(method, http_method_name((HttpMethod)bit)) == 0) {
            return (HttpMethod)bit;
        }
    }
    return HTTP_METHOD_UNKNOWN;
}

/*
 * Copies target into dst (capacity dst_size), decoding %XX escapes and
 * dropping the query string. Rejects malformed escapes and control chars.
 */
static HttpStatus decode_path(const char *target, size_t len, char *dst, size_t dst_size)
{
    if (len == 0 || target[0] != '/') {
        return HTTP_BAD_REQUEST;
    }

    size_t out = 0;
    for (size_t i = 0; i < len && target[i] != '?'; i++) {
        int c = (unsigned char)target[i];

        if (c == '%') {
            if (i + 2 >= len) {
                return HTTP_BAD_REQUEST;
            }
            int hi = hex_value(target[i + 1]);
            int lo = hex_value(target[i + 2]);
            if (hi < 0 || lo < 0) {
                return HTTP_BAD_REQUEST;
            }
            c = (hi * 16) + lo;
            i += 2;
        }
        if (is_control(c)) {
            return HTTP_BAD_REQUEST;
        }
        if (out + 1 >= dst_size) {
            return HTTP_URI_TOO_LONG;
        }
        dst[out++] = (char)c;
    }
    dst[out] = '\0';
    return HTTP_OK;
}

/* Request line: METHOD SP TARGET SP VERSION (without the CRLF). */
static HttpStatus parse_request_line(const char *line, size_t len, HttpRequest *out)
{
    const char *line_end = line + len;
    const char *method = line;
    const char *sp1 = memchr(method, ' ', len);
    if (sp1 == NULL) {
        return HTTP_BAD_REQUEST;
    }
    const char *target = sp1 + 1;
    const char *sp2 = memchr(target, ' ', (size_t)(line_end - target));
    if (sp2 == NULL) {
        return HTTP_BAD_REQUEST;
    }
    const char *version = sp2 + 1;

    size_t method_len = (size_t)(sp1 - method);
    size_t target_len = (size_t)(sp2 - target);
    size_t version_len = (size_t)(line_end - version);

    if (!is_valid_method(method, method_len)) {
        return HTTP_BAD_REQUEST;
    }
    if (target_len > HTTP_PATH_MAX) {
        return HTTP_URI_TOO_LONG;
    }
    if (version_len != HTTP_VERSION_LENGTH || strncmp(version, "HTTP/", 5) != 0) {
        return HTTP_BAD_REQUEST;
    }
    if (strncmp(version, "HTTP/1.0", version_len) != 0 &&
        strncmp(version, "HTTP/1.1", version_len) != 0) {
        return HTTP_VERSION_NOT_SUPPORTED;
    }

    HttpStatus status = decode_path(target, target_len, out->path, sizeof out->path);
    if (status != HTTP_OK) {
        return status;
    }
    memcpy(out->method, method, method_len);
    out->method[method_len] = '\0';
    out->method_id = method_from_string(out->method);
    memcpy(out->version, version, version_len);
    out->version[version_len] = '\0';
    return HTTP_OK;
}

/*
 * Digits only, no sign, no spaces. Stops as soon as the value passes
 * HTTP_BODY_MAX, so `value` can never overflow (CERT INT30-C).
 */
static HttpStatus parse_content_length(const char *text, size_t len, size_t *value)
{
    if (len == 0) {
        return HTTP_BAD_REQUEST;
    }
    size_t n = 0;
    for (size_t i = 0; i < len; i++) {
        if (text[i] < '0' || text[i] > '9') {
            return HTTP_BAD_REQUEST;
        }
        n = (n * 10) + (size_t)(text[i] - '0');
        if (n > HTTP_BODY_MAX) {
            return HTTP_CONTENT_TOO_LARGE;
        }
    }
    *value = n;
    return HTTP_OK;
}

static bool name_equals(const char *name, size_t len, const char *expected)
{
    return len == strlen(expected) && strncasecmp(name, expected, len) == 0;
}

/* One header line: NAME ":" OWS VALUE OWS (without the CRLF). */
static HttpStatus parse_header(const char *line, size_t len, HttpRequest *out)
{
    const char *colon = memchr(line, ':', len);
    if (colon == NULL || colon == line) {
        return HTTP_BAD_REQUEST;
    }
    /* Every name byte must be a token char. That also rejects obsolete line
     * folding (a line starting with SP/HTAB) and "Name : value" (RFC 9112 §5). */
    size_t name_len = (size_t)(colon - line);
    for (size_t i = 0; i < name_len; i++) {
        if (!is_token_char(line[i])) {
            return HTTP_BAD_REQUEST;
        }
    }

    const char *value = colon + 1;
    size_t value_len = len - name_len - 1;
    while (value_len > 0 && (value[0] == ' ' || value[0] == '\t')) {
        value++;
        value_len--;
    }
    while (value_len > 0 && (value[value_len - 1] == ' ' || value[value_len - 1] == '\t')) {
        value_len--;
    }

    /* Chunked bodies are not supported. Rejecting Transfer-Encoding outright also
     * means we can never disagree with a proxy about where a body ends
     * (request smuggling). */
    if (name_equals(line, name_len, "Transfer-Encoding")) {
        return HTTP_NOT_IMPLEMENTED;
    }
    if (name_equals(line, name_len, "Content-Length")) {
        if (out->has_content_length) {
            return HTTP_BAD_REQUEST; /* two lengths: which one is true? */
        }
        HttpStatus status = parse_content_length(value, value_len, &out->content_length);
        if (status != HTTP_OK) {
            return status;
        }
        out->has_content_length = true;
    }
    return HTTP_OK;
}

HttpStatus http_request_parse(const char *head, size_t len, HttpRequest *out)
{
    const char *end = head + len;
    const char *line_end = find_crlf(head, len);
    if (line_end == NULL) {
        return HTTP_BAD_REQUEST;
    }
    HttpStatus status = parse_request_line(head, (size_t)(line_end - head), out);
    if (status != HTTP_OK) {
        return status;
    }

    out->has_content_length = false;
    out->content_length = 0;
    for (const char *line = line_end + 2;; line = line_end + 2) {
        line_end = find_crlf(line, (size_t)(end - line));
        if (line_end == NULL) {
            return HTTP_BAD_REQUEST; /* head did not end with a blank line */
        }
        if (line_end == line) {
            break; /* the blank line: end of the head */
        }
        status = parse_header(line, (size_t)(line_end - line), out);
        if (status != HTTP_OK) {
            return status;
        }
    }

    if (out->method_id == HTTP_POST && !out->has_content_length) {
        return HTTP_LENGTH_REQUIRED;
    }
    return HTTP_OK;
}
```

### `tests/test_http_request.c`

The v1 tests are kept. New: `test_methods`, `test_headers` and `test_bad_headers`. Note the two overflow cases:
`1048577` (one byte over) and a 23-digit number. Both must give 413, not wrap around.

```c
#include "check.h"
#include "http_request.h"

#include <string.h>

static HttpStatus parse(const char *raw, HttpRequest *req)
{
    return http_request_parse(raw, strlen(raw), req);
}

static void test_head_length(void)
{
    const char *complete = "GET / HTTP/1.1\r\nHost: x\r\n\r\nBODY";
    CHECK(http_request_head_length(complete, strlen(complete)) == strlen(complete) - 4);

    const char *partial = "GET / HTTP/1.1\r\nHost: x\r\n";
    CHECK(http_request_head_length(partial, strlen(partial)) == 0);
    CHECK(http_request_head_length("", 0) == 0);
}

static void test_valid_request(void)
{
    HttpRequest req;
    CHECK(parse("GET /index.html HTTP/1.1\r\nHost: x\r\n\r\n", &req) == HTTP_OK);
    CHECK(strcmp(req.method, "GET") == 0);
    CHECK(strcmp(req.path, "/index.html") == 0);
    CHECK(strcmp(req.version, "HTTP/1.1") == 0);

    CHECK(req.method_id == HTTP_GET);
    CHECK(!req.has_content_length);

    CHECK(parse("HEAD / HTTP/1.0\r\n\r\n", &req) == HTTP_OK);
    CHECK(strcmp(req.method, "HEAD") == 0);
    CHECK(req.method_id == HTTP_HEAD);
}

static void test_methods(void)
{
    HttpRequest req;
    CHECK(parse("OPTIONS / HTTP/1.1\r\n\r\n", &req) == HTTP_OK);
    CHECK(req.method_id == HTTP_OPTIONS);

    /* Well-formed but not implemented: parses fine, the router answers 501. */
    CHECK(parse("PUT / HTTP/1.1\r\n\r\n", &req) == HTTP_OK);
    CHECK(req.method_id == HTTP_METHOD_UNKNOWN);
    CHECK(strcmp(req.method, "PUT") == 0);

    CHECK(strcmp(http_method_name(HTTP_POST), "POST") == 0);
    CHECK(http_method_name(HTTP_METHOD_UNKNOWN) == NULL);
}

static void test_headers(void)
{
    HttpRequest req;
    CHECK(parse("POST /echo HTTP/1.1\r\nHost: x\r\nContent-Length: 5\r\n\r\n", &req) ==
          HTTP_OK);
    CHECK(req.method_id == HTTP_POST);
    CHECK(req.has_content_length && req.content_length == 5);

    /* Names are case-insensitive; spaces/tabs around the value are trimmed. */
    CHECK(parse("POST / HTTP/1.1\r\ncontent-length: \t 42 \r\n\r\n", &req) == HTTP_OK);
    CHECK(req.content_length == 42);

    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 0\r\n\r\n", &req) == HTTP_OK);
    CHECK(req.has_content_length && req.content_length == 0);
}

static void test_bad_headers(void)
{
    HttpRequest req;
    /* POST must say how long its body is. */
    CHECK(parse("POST / HTTP/1.1\r\n\r\n", &req) == HTTP_LENGTH_REQUIRED);
    /* Malformed lengths. */
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: -1\r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 1x\r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: \r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 1 2\r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 1\r\n\r\n", &req) ==
          HTTP_BAD_REQUEST); /* duplicate */
    /* Too large, including values that would overflow size_t. */
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 1048577\r\n\r\n", &req) ==
          HTTP_CONTENT_TOO_LARGE);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 99999999999999999999999\r\n\r\n", &req) ==
          HTTP_CONTENT_TOO_LARGE);
    CHECK(parse("POST / HTTP/1.1\r\nContent-Length: 1048576\r\n\r\n", &req) == HTTP_OK);
    /* Chunked bodies are not supported. */
    CHECK(parse("POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n", &req) ==
          HTTP_NOT_IMPLEMENTED);
    /* Header syntax. */
    CHECK(parse("GET / HTTP/1.1\r\nHost : x\r\n\r\n", &req) == HTTP_BAD_REQUEST);  /* SP before : */
    CHECK(parse("GET / HTTP/1.1\r\nA: b\r\n  c\r\n\r\n", &req) == HTTP_BAD_REQUEST); /* obs-fold */
    CHECK(parse("GET / HTTP/1.1\r\n: x\r\n\r\n", &req) == HTTP_BAD_REQUEST);      /* no name */
    CHECK(parse("GET / HTTP/1.1\r\nNoColon\r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("GET / HTTP/1.1\r\nHost: x\r\n", &req) == HTTP_BAD_REQUEST); /* no blank line */
}

static void test_decoding_and_query(void)
{
    HttpRequest req;
    CHECK(parse("GET /a%20b.txt?x=1&y=2 HTTP/1.1\r\n\r\n", &req) == HTTP_OK);
    CHECK(strcmp(req.path, "/a b.txt") == 0);

    CHECK(parse("GET /%2e%2E/secret HTTP/1.1\r\n\r\n", &req) == HTTP_OK);
    CHECK(strcmp(req.path, "/../secret") == 0); /* decoded; static_files rejects it */
}

static void test_bad_requests(void)
{
    HttpRequest req;
    CHECK(parse("GET index.html HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST); /* no '/' */
    CHECK(parse("GET /%zz HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);       /* bad hex */
    CHECK(parse("GET /% HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);         /* truncated */
    CHECK(parse("GET /a%00b HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);     /* NUL byte */
    CHECK(parse("GET /a%0Ab HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);     /* newline */
    CHECK(parse("get / HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);          /* lowercase */
    CHECK(parse("GETTINGS / HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);     /* too long */
    CHECK(parse("GET  / HTTP/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);         /* double SP */
    CHECK(parse("GET /\r\n\r\n", &req) == HTTP_BAD_REQUEST);                   /* no version */
    CHECK(parse("GET / FOO/1.1\r\n\r\n", &req) == HTTP_BAD_REQUEST);
    CHECK(parse("GET / HTTP/1.1", &req) == HTTP_BAD_REQUEST); /* no CRLF */
    CHECK(parse("GET / HTTP/2.0\r\n\r\n", &req) == HTTP_VERSION_NOT_SUPPORTED);
}

static void test_uri_too_long(void)
{
    /* "/" + HTTP_PATH_MAX letters: one byte over the limit. */
    char long_name[HTTP_PATH_MAX + 1];
    memset(long_name, 'a', sizeof long_name - 1);
    long_name[sizeof long_name - 1] = '\0';

    char raw[HTTP_PATH_MAX + 64];
    int n = snprintf(raw, sizeof raw, "GET /%s HTTP/1.1\r\n\r\n", long_name);
    CHECK(n > 0 && (size_t)n < sizeof raw);

    HttpRequest req;
    CHECK(parse(raw, &req) == HTTP_URI_TOO_LONG);
}

int main(void)
{
    test_head_length();
    test_valid_request();
    test_methods();
    test_headers();
    test_bad_headers();
    test_decoding_and_query();
    test_bad_requests();
    test_uri_too_long();
    puts("test_http_request: all passed");
    return 0;
}
```

> **Checkpoint 3:** `cmake --build build && ctest --test-dir build`. Everything passes. The v1 router and server
> still compile, because `HttpRequest` only gained fields.

---

## 6. Step 4: `src/http_response.h` / `src/http_response.c`

- v1 hardcoded `Allow: GET, HEAD` inside `http_send_head`. Now each route has its own methods, so `Allow`
  becomes a parameter of one internal function, **`send_head`**. All four public senders go through it,
  so the head is formatted in exactly one place.
- `content_type == NULL` means **no `Content-Type` and no `Content-Length`**, as a 204 requires.
- New: `http_send_method_not_allowed` (405 + Allow + body) and `http_send_options` (204 + Allow).
- `http_send_head`, `http_send_text` and `http_send_error` keep their v1 signatures, so **`static_files.c` doesn't change**.
- Both `snprintf` calls are still checked for errors **and** truncation.

```c
#ifndef TINYHTTP_HTTP_RESPONSE_H
#define TINYHTTP_HTTP_RESPONSE_H

#include "http_status.h"

#include <stdbool.h>
#include <stddef.h>

/* All functions return 0 on success, -1 on write failure (client gone). */

/* Writes exactly len bytes, retrying partial writes and EINTR. */
int write_all(int fd, const void *buf, size_t len);

/* Sends the status line and headers, ending with the blank line. */
int http_send_head(int fd, HttpStatus status, const char *content_type, long long content_length);

/* Sends a complete text/plain response. With send_body false (HEAD),
 * only the headers go out. */
int http_send_text(int fd, HttpStatus status, const char *body, bool send_body);

/* Sends "<code> <reason>\n" as a text/plain response. */
int http_send_error(int fd, HttpStatus status, bool send_body);

/* Sends 405 with "Allow: <allow>" (RFC 9110 requires the header on a 405). */
int http_send_method_not_allowed(int fd, const char *allow, bool send_body);

/* Answers OPTIONS: 204 No Content with "Allow: <allow>" and no body. */
int http_send_options(int fd, const char *allow);

#endif /* TINYHTTP_HTTP_RESPONSE_H */
```

```c
#include "http_response.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

enum { HEAD_BUFFER_SIZE = 512, ERROR_BODY_SIZE = 64 };

int write_all(int fd, const void *buf, size_t len)
{
    const unsigned char *p = buf;
    while (len > 0) {
        ssize_t n = write(fd, p, len);
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            return -1;
        }
        p += n;
        len -= (size_t)n;
    }
    return 0;
}

/*
 * The one place that formats a response head.
 * content_type NULL: no Content-Type and no Content-Length (a 204 must not
 * carry a Content-Length, RFC 9110 §8.6). allow NULL: no Allow header.
 */
static int send_head(int fd, HttpStatus status, const char *content_type,
                     long long content_length, const char *allow)
{
    char content_headers[HEAD_BUFFER_SIZE / 2] = "";
    if (content_type != NULL) {
        int n = snprintf(content_headers, sizeof content_headers,
                         "Content-Type: %s\r\nContent-Length: %lld\r\n", content_type,
                         content_length);
        if (n < 0 || (size_t)n >= sizeof content_headers) {
            return -1;
        }
    }

    char head[HEAD_BUFFER_SIZE];
    int n = snprintf(head, sizeof head,
                     "HTTP/1.1 %d %s\r\n"
                     "%s"
                     "%s%s%s"
                     "X-Content-Type-Options: nosniff\r\n"
                     "Connection: close\r\n"
                     "\r\n",
                     (int)status, http_status_reason(status), content_headers,
                     allow != NULL ? "Allow: " : "", allow != NULL ? allow : "",
                     allow != NULL ? "\r\n" : "");
    if (n < 0 || (size_t)n >= sizeof head) {
        return -1;
    }
    return write_all(fd, head, (size_t)n);
}

int http_send_head(int fd, HttpStatus status, const char *content_type, long long content_length)
{
    return send_head(fd, status, content_type, content_length, NULL);
}

int http_send_text(int fd, HttpStatus status, const char *body, bool send_body)
{
    size_t len = strlen(body);
    if (http_send_head(fd, status, "text/plain; charset=utf-8", (long long)len) != 0) {
        return -1;
    }
    return send_body ? write_all(fd, body, len) : 0;
}

/* Writes "<code> <reason>\n" into body. Returns its length, or -1. */
static int format_error_body(HttpStatus status, char *body, size_t size)
{
    int n = snprintf(body, size, "%d %s\n", (int)status, http_status_reason(status));
    if (n < 0 || (size_t)n >= size) {
        return -1;
    }
    return n;
}

int http_send_error(int fd, HttpStatus status, bool send_body)
{
    char body[ERROR_BODY_SIZE];
    if (format_error_body(status, body, sizeof body) < 0) {
        return -1;
    }
    return http_send_text(fd, status, body, send_body);
}

int http_send_method_not_allowed(int fd, const char *allow, bool send_body)
{
    char body[ERROR_BODY_SIZE];
    int n = format_error_body(HTTP_METHOD_NOT_ALLOWED, body, sizeof body);
    if (n < 0) {
        return -1;
    }
    if (send_head(fd, HTTP_METHOD_NOT_ALLOWED, "text/plain; charset=utf-8", n, allow) != 0) {
        return -1;
    }
    return send_body ? write_all(fd, body, (size_t)n) : 0;
}

int http_send_options(int fd, const char *allow)
{
    return send_head(fd, HTTP_NO_CONTENT, NULL, 0, allow);
}
```

> **Checkpoint 4:** builds and the tests pass. (Until step 5, the v1 router's 405 has no `Allow` header. That's expected.)

---

## 7. Step 5a: `src/router.h` / `src/router.c`

- Each `Route` now has a **`methods` bitmask**. Static files implicitly allow `GET | HEAD | OPTIONS`.
- `format_allow` turns the bitmask into `"GET, HEAD, OPTIONS"`. There's **one source of truth**: change the mask
  and both the 405 check and the `Allow` header follow.
- Order of decisions in `router_dispatch` (RFC 9110 §9.1, §15.5.6):
  1. Method not implemented at all → **501**.
  2. Find the route (else static files) and compute its `Allow`.
  3. Method not in the route's mask → **405** + `Allow`.
  4. `OPTIONS` → **204** + `Allow`. The router handles it for every route, so handlers never see it.
  5. Call the handler (or `static_files_serve`).
- Handlers now get the whole request and the body: `HttpStatus (*)(int fd, const HttpRequest *req, const char *body)`.
  `handle_health` works out `send_body` from `req->method_id`.
- `handle_echo` replies `application/octet-stream`. It does **not** copy the client's `Content-Type` into the
  response, because reflecting request headers into a response is how header injection starts.

```c
#ifndef TINYHTTP_ROUTER_H
#define TINYHTTP_ROUTER_H

#include "http_request.h"
#include "http_status.h"

/*
 * Sends the response for req to client_fd: a matching route from the route
 * table, otherwise a static file from doc_root. body holds exactly
 * req->content_length bytes (NULL when that is 0). Returns the status sent.
 */
HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *body,
                           const char *doc_root);

#endif /* TINYHTTP_ROUTER_H */
```

```c
#include "router.h"

#include "http_response.h"
#include "static_files.h"

#include <stdbool.h>
#include <stdio.h>
#include <string.h>

enum { ALLOW_BUFFER_SIZE = 64 };

typedef HttpStatus (*RouteHandler)(int client_fd, const HttpRequest *req, const char *body);

typedef struct {
    const char *path;
    unsigned methods; /* bitmask of HttpMethod values this route accepts */
    RouteHandler handler;
} Route;

static HttpStatus handle_health(int client_fd, const HttpRequest *req, const char *body)
{
    (void)body;
    (void)http_send_text(client_fd, HTTP_OK, "ok\n", req->method_id != HTTP_HEAD);
    return HTTP_OK;
}

/* POST /echo: sends the request body straight back. The client's Content-Type
 * is NOT copied into the response: reflecting headers invites header injection. */
static HttpStatus handle_echo(int client_fd, const HttpRequest *req, const char *body)
{
    if (http_send_head(client_fd, HTTP_OK, "application/octet-stream",
                       (long long)req->content_length) == 0 &&
        req->content_length > 0) {
        (void)write_all(client_fd, body, req->content_length);
    }
    return HTTP_OK;
}

/* Add new endpoints here. Anything not listed falls through to static files. */
static const Route ROUTES[] = {
    {"/health", HTTP_GET | HTTP_HEAD | HTTP_OPTIONS, handle_health},
    {"/echo", HTTP_POST | HTTP_OPTIONS, handle_echo},
};

static const unsigned STATIC_FILE_METHODS = HTTP_GET | HTTP_HEAD | HTTP_OPTIONS;

/* Turns a method bitmask into an Allow header value: "GET, HEAD, OPTIONS". */
static void format_allow(unsigned methods, char *buf, size_t size)
{
    size_t used = 0;
    buf[0] = '\0';
    for (unsigned bit = 1; bit <= HTTP_METHOD_LAST; bit <<= 1) {
        if ((methods & bit) == 0) {
            continue;
        }
        int n = snprintf(buf + used, size - used, "%s%s", used > 0 ? ", " : "",
                         http_method_name((HttpMethod)bit));
        if (n < 0 || (size_t)n >= size - used) {
            return; /* cannot happen with ALLOW_BUFFER_SIZE; keep what fits */
        }
        used += (size_t)n;
    }
}

static const Route *find_route(const char *path)
{
    for (size_t i = 0; i < sizeof ROUTES / sizeof ROUTES[0]; i++) {
        if (strcmp(path, ROUTES[i].path) == 0) {
            return &ROUTES[i];
        }
    }
    return NULL;
}

HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *body,
                           const char *doc_root)
{
    bool send_body = req->method_id != HTTP_HEAD;

    /* RFC 9110 §9.1: 501 for a method we don't implement at all,
     * 405 (below) for one we implement but not on this path. */
    if (req->method_id == HTTP_METHOD_UNKNOWN) {
        (void)http_send_error(client_fd, HTTP_NOT_IMPLEMENTED, true);
        return HTTP_NOT_IMPLEMENTED;
    }

    const Route *route = find_route(req->path);
    unsigned allowed = (route != NULL) ? route->methods : STATIC_FILE_METHODS;
    char allow[ALLOW_BUFFER_SIZE];
    format_allow(allowed, allow, sizeof allow);

    if ((allowed & (unsigned)req->method_id) == 0) {
        (void)http_send_method_not_allowed(client_fd, allow, send_body);
        return HTTP_METHOD_NOT_ALLOWED;
    }
    if (req->method_id == HTTP_OPTIONS) {
        (void)http_send_options(client_fd, allow);
        return HTTP_NO_CONTENT;
    }
    if (route != NULL) {
        return route->handler(client_fd, req, body);
    }
    return static_files_serve(client_fd, doc_root, req->path, send_body);
}
```

---

## 8. Step 5b: `src/server.h` / `src/server.c`, the thread pool

`server.h` only changes its comment:

```c
#ifndef TINYHTTP_SERVER_H
#define TINYHTTP_SERVER_H

#include <signal.h>
#include <stdint.h>

typedef struct {
    uint16_t port;
    const char *doc_root; /* absolute, already resolved with realpath() */
} ServerConfig;

/*
 * Accepts clients on 127.0.0.1:port and serves them on a pool of worker
 * threads until *stop_requested becomes non-zero (set from a signal handler).
 * Returns 0 on clean shutdown, -1 if the socket or the workers can't be set up.
 */
int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested);

#endif /* TINYHTTP_SERVER_H */
```

**How the pieces fit**

```
main thread                          worker threads (×8)
───────────                          ───────────────────
accept() ──► fd_queue_push(fd) ──►   fd_queue_pop(&fd)
   ▲             (blocks if full)        set_socket_timeouts(fd)
   │                                     handle_client(fd)   ← v1 code, unchanged in spirit
   └── loop until Ctrl-C                 close(fd)
                                         └── loop until queue closed + empty
```

**Things to understand in this file**

1. **Signals and threads.** A process-directed signal (Ctrl-C) is delivered to **any one thread** that
   doesn't block it. If a worker got it, the main thread's `accept()` would never see `EINTR`, and the server
   wouldn't stop until the next connection. `start_workers` blocks SIGINT/SIGTERM with `pthread_sigmask`,
   creates the workers (**new threads inherit the creator's signal mask**), then restores the mask. Now only
   the main thread can receive them. `main.c` doesn't change: the handler still just sets the flag (CERT SIG30-C/SIG31-C),
   and threads are never stopped with signals or `pthread_cancel` (CERT POS44-C, POS47-C).
2. **Lifetimes.** `queue`, `ctx` and `threads` live on `server_run`'s stack, and the workers hold pointers to them.
   That's safe only because `server_run` **joins every worker before it returns**. If you `pthread_detach`
   instead, those pointers would dangle.
3. **Shutdown order:** stop accepting → `close(listen_fd)` → `fd_queue_close` (wakes every worker) →
   `pthread_join` each worker once (CERT CON39-C) → `fd_queue_destroy` (only now: never destroy a mutex
   a thread might still be using, CERT CON31-C). Workers finish their current client first, and that's bounded by
   the 5 s socket timeouts.
4. **Partial start.** If `pthread_create` fails on worker 5, the 4 already running are stopped and joined
   before returning -1, so no thread is leaked.
5. **Backpressure.** If all 8 workers are busy and 64 fds are queued, `fd_queue_push` blocks the main thread.
   New connections then wait in the kernel's listen backlog (raised to 64) until a worker frees up.
6. **Reading the body.** `recv()` returns whatever has arrived, so the first read often contains the head
   **and the start of the body**. `read_request_head` now also reports `used` (the total bytes read). `read_body`
   copies those extra bytes, then `recv`s the rest. The body goes on the **heap** (up to 1 MiB, far too big
   for a thread's stack), is allocated with exactly `content_length` bytes (the parser has already capped it), and is freed in
   exactly one place, `handle_client` (CERT MEM31-C).
7. **Errors from pthreads.** They return an error number instead of setting `errno`. `strerror()` is **not**
   thread-safe (CERT CON33-C), so the code sets `errno = err` and calls `perror()`, which is.

```c
#include "server.h"

#include "fd_queue.h"
#include "http_request.h"
#include "http_response.h"
#include "router.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

enum {
    LISTEN_BACKLOG = 64,
    REQUEST_HEAD_MAX = 8192,
    SOCKET_TIMEOUT_SECONDS = 5,
    WORKER_COUNT = 8, /* clients served at the same time */
};

typedef enum { READ_OK, READ_CLOSED, READ_TOO_LARGE } ReadResult;

/* Shared, read-only, by every worker. Lives on server_run's stack: that is
 * safe because server_run joins every worker before it returns. */
typedef struct {
    FdQueue *queue;
    const char *doc_root;
} WorkerContext;

static int create_listen_socket(uint16_t port)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) {
        perror("socket");
        return -1;
    }

    int reuse = 1;
    if (setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof reuse) != 0) {
        perror("setsockopt(SO_REUSEADDR)");
        close(fd);
        return -1;
    }

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof addr);
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);
    /* Loopback only: a learning server shouldn't be reachable from the network. */
    if (inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr) != 1) {
        close(fd);
        return -1;
    }

    if (bind(fd, (const struct sockaddr *)&addr, sizeof addr) != 0) {
        perror("bind");
        close(fd);
        return -1;
    }
    if (listen(fd, LISTEN_BACKLOG) != 0) {
        perror("listen");
        close(fd);
        return -1;
    }
    return fd;
}

/* A worker stuck on a client that never sends (or never reads) is a worker
 * nobody else can use. Timeouts bound that. */
static void set_socket_timeouts(int fd)
{
    struct timeval timeout = {.tv_sec = SOCKET_TIMEOUT_SECONDS, .tv_usec = 0};
    if (setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout) != 0 ||
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout) != 0) {
        perror("setsockopt(timeout)");
    }
}

/*
 * Reads until the blank line ending the request head, or buf is full.
 * *used is how many bytes were read in total: recv() may return bytes past
 * the head, and those are the start of the body.
 */
static ReadResult read_request_head(int fd, char *buf, size_t cap, size_t *head_len, size_t *used)
{
    *used = 0;
    while (*used < cap) {
        ssize_t n = recv(fd, buf + *used, cap - *used, 0);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            return READ_CLOSED; /* peer closed, timed out, or error */
        }
        *used += (size_t)n;
        *head_len = http_request_head_length(buf, *used);
        if (*head_len > 0) {
            return READ_OK;
        }
    }
    return READ_TOO_LARGE;
}

/*
 * Returns a heap buffer holding exactly `length` body bytes: first the
 * `extra_len` bytes already read with the head, then the rest from fd.
 * Returns NULL if the client goes away or malloc fails. Caller frees.
 */
static char *read_body(int fd, size_t length, const char *extra, size_t extra_len)
{
    char *body = malloc(length); /* length > 0 and <= HTTP_BODY_MAX: checked by the parser */
    if (body == NULL) {
        return NULL;
    }
    size_t used = (extra_len < length) ? extra_len : length; /* ignore pipelined bytes */
    memcpy(body, extra, used);

    while (used < length) {
        ssize_t n = recv(fd, body + used, length - used, 0);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            free(body);
            return NULL;
        }
        used += (size_t)n;
    }
    return body;
}

static void handle_client(int client_fd, const char *doc_root)
{
    char buf[REQUEST_HEAD_MAX];
    size_t head_len = 0;
    size_t used = 0;

    ReadResult read_result = read_request_head(client_fd, buf, sizeof buf, &head_len, &used);
    if (read_result == READ_CLOSED) {
        return;
    }
    if (read_result == READ_TOO_LARGE) {
        (void)http_send_error(client_fd, HTTP_HEADERS_TOO_LARGE, true);
        printf("- - -> %d\n", HTTP_HEADERS_TOO_LARGE);
        return;
    }

    HttpRequest req;
    HttpStatus status = http_request_parse(buf, head_len, &req);
    if (status != HTTP_OK) {
        (void)http_send_error(client_fd, status, true);
        printf("- - -> %d\n", (int)status);
        return;
    }

    /* Owned here, freed once below, whatever the router does (CERT MEM31-C). */
    char *body = NULL;
    if (req.content_length > 0) {
        body = read_body(client_fd, req.content_length, buf + head_len, used - head_len);
        if (body == NULL) {
            printf("%s %s -> body not received\n", req.method, req.path);
            return;
        }
    }

    status = router_dispatch(client_fd, &req, body, doc_root);
    free(body);
    /* Safe to print: the parser rejects control characters in the path.
     * One printf per line: stdio locks the stream per call, so lines from
     * different workers never interleave mid-line. */
    printf("%s %s -> %d\n", req.method, req.path, (int)status);
}

static void *worker_main(void *arg)
{
    const WorkerContext *ctx = arg;
    int client_fd;
    while (fd_queue_pop(ctx->queue, &client_fd)) {
        set_socket_timeouts(client_fd);
        handle_client(client_fd, ctx->doc_root);
        close(client_fd);
    }
    return NULL; /* queue closed and drained: shutting down */
}

/*
 * Starts the workers with SIGINT/SIGTERM blocked. Threads inherit the signal
 * mask of the thread that creates them, so only the main thread ever runs
 * the handler, and its blocking accept() is the call that gets EINTR.
 * Returns how many workers were started.
 */
static size_t start_workers(pthread_t *threads, size_t count, WorkerContext *ctx)
{
    sigset_t stop_signals;
    sigset_t old_mask;
    sigemptyset(&stop_signals);
    sigaddset(&stop_signals, SIGINT);
    sigaddset(&stop_signals, SIGTERM);
    (void)pthread_sigmask(SIG_BLOCK, &stop_signals, &old_mask);

    size_t started = 0;
    while (started < count) {
        int err = pthread_create(&threads[started], NULL, worker_main, ctx);
        if (err != 0) {
            errno = err; /* pthread functions return the error instead of setting errno */
            perror("pthread_create");
            break;
        }
        started++;
    }

    (void)pthread_sigmask(SIG_SETMASK, &old_mask, NULL);
    return started;
}

/* Closes the queue (workers finish what is queued, then exit) and joins them. */
static void stop_workers(FdQueue *queue, pthread_t *threads, size_t count)
{
    fd_queue_close(queue);
    for (size_t i = 0; i < count; i++) {
        (void)pthread_join(threads[i], NULL); /* each thread joined exactly once (CERT CON39-C) */
    }
}

int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested)
{
    FdQueue queue;
    int err = fd_queue_init(&queue);
    if (err != 0) {
        errno = err;
        perror("fd_queue_init");
        return -1;
    }

    int listen_fd = create_listen_socket(config->port);
    if (listen_fd < 0) {
        fd_queue_destroy(&queue);
        return -1;
    }

    WorkerContext ctx = {.queue = &queue, .doc_root = config->doc_root};
    pthread_t threads[WORKER_COUNT];
    size_t started = start_workers(threads, WORKER_COUNT, &ctx);
    if (started < WORKER_COUNT) {
        stop_workers(&queue, threads, started);
        close(listen_fd);
        fd_queue_destroy(&queue);
        return -1;
    }

    printf("Serving %s on http://127.0.0.1:%u with %d workers (Ctrl-C to stop)\n",
           config->doc_root, (unsigned)config->port, WORKER_COUNT);

    /* ponytail: a signal arriving between this check and accept() is only noticed
     * after the next connection; poll() + a self-pipe closes that gap. */
    while (!*stop_requested) {
        int client_fd = accept(listen_fd, NULL, NULL);
        if (client_fd < 0) {
            if (errno != EINTR) {
                perror("accept");
            }
            continue;
        }
        /* Blocks while all workers are busy and the queue is full. New clients
         * then wait in the kernel's listen backlog: natural backpressure. */
        if (!fd_queue_push(&queue, client_fd)) {
            close(client_fd);
        }
    }

    close(listen_fd);
    stop_workers(&queue, threads, WORKER_COUNT);
    fd_queue_destroy(&queue);
    puts("\nShutting down.");
    return 0;
}
```

### `tests/test_router.c`

This test parses a raw request with the real parser, dispatches it through the real router into a `socketpair()`
(the same trick as `test_static_files`), and checks the bytes that come out.

```c
#include "check.h"
#include "router.h"

#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

/* Parses raw, dispatches it through a socketpair, and stores what the "client"
 * received in out. The body is whatever follows the head in raw. */
static void dispatch(const char *doc_root, const char *raw, char *out, size_t out_size)
{
    size_t head_len = http_request_head_length(raw, strlen(raw));
    CHECK(head_len > 0);
    HttpRequest req;
    CHECK(http_request_parse(raw, head_len, &req) == HTTP_OK);
    CHECK(strlen(raw) - head_len == req.content_length);
    const char *body = req.content_length > 0 ? raw + head_len : NULL;

    int fds[2];
    CHECK(socketpair(AF_UNIX, SOCK_STREAM, 0, fds) == 0);
    (void)router_dispatch(fds[0], &req, body, doc_root);
    close(fds[0]);

    size_t used = 0;
    ssize_t n;
    while ((n = read(fds[1], out + used, out_size - 1 - used)) > 0) {
        used += (size_t)n;
    }
    out[used] = '\0';
    close(fds[1]);
}

static bool starts_with(const char *s, const char *prefix)
{
    return strncmp(s, prefix, strlen(prefix)) == 0;
}

static void test_router(void)
{
    char *doc_root = realpath(TINYHTTP_TEST_ROOT, NULL);
    CHECK(doc_root != NULL);
    char response[8192];

    dispatch(doc_root, "GET /health HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 200 OK\r\n"));
    CHECK(strstr(response, "\r\n\r\nok\n") != NULL);

    /* OPTIONS: 204, the route's methods, no Content-Length, no body. */
    dispatch(doc_root, "OPTIONS /echo HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 204 No Content\r\n"));
    CHECK(strstr(response, "Allow: POST, OPTIONS\r\n") != NULL);
    CHECK(strstr(response, "Content-Length") == NULL);

    dispatch(doc_root, "OPTIONS /index.html HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(strstr(response, "Allow: GET, HEAD, OPTIONS\r\n") != NULL);

    /* POST /echo sends the body back. */
    dispatch(doc_root, "POST /echo HTTP/1.1\r\nContent-Length: 5\r\n\r\nhello", response,
             sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 200 OK\r\n"));
    CHECK(strstr(response, "Content-Length: 5\r\n") != NULL);
    CHECK(strstr(response, "\r\n\r\nhello") != NULL);

    dispatch(doc_root, "POST /echo HTTP/1.1\r\nContent-Length: 0\r\n\r\n", response,
             sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 200 OK\r\n"));
    CHECK(strstr(response, "Content-Length: 0\r\n") != NULL);

    /* Implemented method, wrong path: 405 + Allow. */
    dispatch(doc_root, "POST /health HTTP/1.1\r\nContent-Length: 0\r\n\r\n", response,
             sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 405 Method Not Allowed\r\n"));
    CHECK(strstr(response, "Allow: GET, HEAD, OPTIONS\r\n") != NULL);

    dispatch(doc_root, "HEAD /echo HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 405 Method Not Allowed\r\n"));
    CHECK(strstr(response, "Allow: POST, OPTIONS\r\n") != NULL);
    CHECK(strstr(response, "\r\n\r\n405") == NULL); /* HEAD: no body */

    /* Method we don't implement at all: 501. */
    dispatch(doc_root, "PUT /index.html HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 501 Not Implemented\r\n"));

    /* Static files still work through the router. */
    dispatch(doc_root, "GET / HTTP/1.1\r\n\r\n", response, sizeof response);
    CHECK(starts_with(response, "HTTP/1.1 200 OK\r\n"));
    CHECK(strstr(response, "<h1>") != NULL);

    free(doc_root);
}

int main(void)
{
    test_router();
    puts("test_router: all passed");
    return 0;
}
```

> **Checkpoint 5:** add `test_router` to the `foreach`. All four tests pass in `build` (ASan) **and**
> `build-tsan` (TSan). Then try it with curl (§9).

---

## 9. Build, run, test

### Everyday builds

```sh
# ASan + UBSan: memory errors and undefined behaviour
cmake -S . -B build -DTINYHTTP_SANITIZE=ON -DTINYHTTP_WERROR=ON
cmake --build build && ctest --test-dir build --output-on-failure

# TSan: data races (use this one whenever you touch threading code)
cmake -S . -B build-tsan -DTINYHTTP_TSAN=ON -DTINYHTTP_WERROR=ON
cmake --build build-tsan && ctest --test-dir build-tsan --output-on-failure

./build-tsan/tinyhttp            # port 8080, serves ./public, 8 workers
```

### Try the new methods (second terminal)

```sh
curl -i -X OPTIONS localhost:8080/echo                     # 204, Allow: POST, OPTIONS
curl -i -X OPTIONS localhost:8080/                         # 204, Allow: GET, HEAD, OPTIONS
curl -i --data 'hello' localhost:8080/echo                 # 200, body "hello"
curl -i -X POST --data '' localhost:8080/health            # 405, Allow: GET, HEAD, OPTIONS
curl -I localhost:8080/echo                                # 405 (HEAD), headers only
curl -i -X PUT localhost:8080/                             # 501
printf 'POST /echo HTTP/1.1\r\nHost: x\r\n\r\n' | nc 127.0.0.1 8080   # 411
head -c 1048577 /dev/zero | curl -i --data-binary @- localhost:8080/echo  # 413
curl -i -H 'Transfer-Encoding: chunked' --data x localhost:8080/echo   # 501

# a 1 MiB binary body comes back byte-for-byte identical:
head -c 1048576 /dev/urandom > /tmp/big.bin
curl -s --data-binary @/tmp/big.bin localhost:8080/echo | cmp - /tmp/big.bin && echo identical
```

All the v1 curl commands from `IMPLEMENTATION.md` §12 still work (200/404/403/400).

### See the concurrency

```sh
# Terminal A: a "slow client" connects and sends nothing (it holds one worker for up to 5 s)
nc 127.0.0.1 8080

# Terminal B: in v1 this waited until A timed out; now it answers immediately
time curl -s localhost:8080/health

# Load: 300 requests, 32 at a time. Expect "300 200" and, under TSan, no warnings in the server output.
seq 300 | xargs -P 32 -I{} curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/health | sort | uniq -c
```

Press Ctrl-C while the load test runs. The server finishes the requests it already accepted, prints `Shutting down.`
and exits with 0. If a slow client is connected, shutdown waits for its 5 s timeout.

### Leaks (the macOS replacement for Valgrind)

```sh
cmake -S . -B build-rel -DCMAKE_BUILD_TYPE=Release -DTINYHTTP_WERROR=ON
cmake --build build-rel && ctest --test-dir build-rel
leaks --atExit -- ./build-rel/test_router                  # expect: 0 leaks
leaks --atExit -- ./build-rel/tinyhttp                     # curl --data x .../echo, then Ctrl-C
```

### Debugging threads with LLDB

```sh
lldb ./build/tinyhttp
(lldb) breakpoint set --name handle_echo
(lldb) run
# other terminal: curl --data hi localhost:8080/echo
(lldb) thread list             # main thread in accept(), workers in pthread_cond_wait
(lldb) thread backtrace all    # every thread's stack: where is each one blocked?
(lldb) p *req                  # the parsed HttpRequest
```

If the server hangs, `thread backtrace all` is the first thing to run: a deadlock shows up as threads
waiting on the same mutex.

---

## 10. Thread-safety audit

When you add threads, check every piece of state any thread can reach:

| State | Who touches it | Why it's safe |
|---|---|---|
| `FdQueue` fields | main + all workers | every access holds `q->lock` |
| `WorkerContext`, `doc_root` | all workers | read-only after the workers start; outlives them (joined) |
| `g_stop_requested` | signal handler + main thread | `volatile sig_atomic_t`; workers never read it |
| `ROUTES[]`, `MIME_TYPES[]` | all workers | `const`, never written |
| `buf`, `req`, `body`, `copy_fd`'s buffer | one worker each | locals on each thread's own stack or heap |
| `errno` | everyone | it's thread-local in POSIX |
| `stdout` (`printf`) | all workers | stdio locks the stream for each call; one `printf` per log line |
| `realpath`, `open`, `recv`, `write` | all workers | thread-safe per POSIX (unlike `strerror`, `strtok`, `localtime`) |

Stack budget per worker: 8 KiB request buffer + 16 KiB `copy_fd` buffer + small change. A secondary thread's
default stack is 512 KiB on macOS (8 MiB on Linux), so there's plenty of room. A **1 MiB** body would not fit, which is why it goes on the heap.

---

## 11. C notes for a C++ programmer (threads edition)

| C++14 | C + POSIX (this code) |
|---|---|
| `std::thread t(f, arg);` | `pthread_create(&t, NULL, f, arg)`; `f` is `void *f(void *)` and returns an error number |
| `t.join();` | `pthread_join(t, NULL)`. Forgetting it leaks the thread, like a `std::thread` that is never joined |
| `std::mutex m;` | `pthread_mutex_t m;` + `pthread_mutex_init` / `pthread_mutex_destroy` |
| `std::lock_guard<std::mutex> g(m);` | `pthread_mutex_lock(&m); … pthread_mutex_unlock(&m);` on **every** return path |
| `std::condition_variable cv; cv.wait(lock, pred);` | `while (!pred) pthread_cond_wait(&cv, &m);` (the predicate overload is that same loop) |
| `cv.notify_one()` / `notify_all()` | `pthread_cond_signal` / `pthread_cond_broadcast` |
| exceptions from `std::thread` | return codes. pthreads **return** the error and don't set `errno` |
| `enum class Flags : unsigned` + overloaded `\|` | plain `enum` constants `1 << n`, combined in an `unsigned` |
| `std::vector<char> body(n)` | `char *body = malloc(n); … free(body);` with exactly one owner |

---

## 12. clang-tidy and clang-format

These weren't installed when this guide was checked. Once you install them (see `IMPLEMENTATION.md` §0):

```sh
clang-tidy -p build src/*.c tests/*.c
clang-format --dry-run --Werror src/*.[ch] tests/*.[ch]
```

clang-tidy may flag `(void)pthread_mutex_lock(...)` (CERT POS54-C wants every POSIX error checked). The
comment at the top of `fd_queue.c` gives the reasoning. If you'd rather satisfy the check, wrap each call
in a helper that calls `abort()` when the result isn't 0.

---

## 13. CERT C rules applied (new in v2)

| Area | Rule | Where |
|---|---|---|
| Concurrency | CON36-C (wrap `cond_wait` in a loop) | `fd_queue_push`, `fd_queue_pop` |
| Concurrency | CON38-C (signal vs broadcast) | `signal` for one new item, `broadcast` on close |
| Concurrency | CON31-C (don't destroy a mutex in use) | `fd_queue_destroy` only after every `pthread_join` |
| Concurrency | CON39-C (join a thread once) | `stop_workers` |
| Concurrency | CON33-C (no thread-unsafe library calls) | `perror` instead of `strerror` in `server.c` |
| Concurrency + signals | POS44-C, POS47-C (no signals or cancellation to stop threads) | the queue's `closed` flag stops workers; signals masked in workers |
| Integers | INT30-C (no unsigned wrap), INT31-C | `parse_content_length` caps before it can overflow |
| Memory | MEM31-C (free once), MEM35-C (allocate enough) | `body` in `handle_client`: exactly `content_length` bytes |
| Input validation | trust-boundary header parsing | `parse_header`: token names, no obs-fold, no TE, single CL |

The v1 rules (STR31-C, ARR38-C, FIO45-C, ERR33-C, SIG30-C, …) all still apply.

---

## 14. Deliberate limits (what to build next)

1. **Fixed pool of 8 workers.** 8 slow clients still stall everyone for up to 5 s. Next: a `poll()`/`kqueue`
   event loop, which is what Go's netpoller does internally (this also fixes the shutdown gap marked `ponytail:` in `server.c`).
2. **No load shedding.** When the queue is full, clients wait in the kernel backlog instead of getting a quick `503`.
3. **No keep-alive.** Every response still closes the connection.
4. **No chunked request bodies** (`Transfer-Encoding` → 501) and no streaming: a body is read into memory, 1 MiB max.
5. **`OPTIONS *`** (the server-wide form) is rejected with 400, and `OPTIONS` on a static path that doesn't exist still returns 204.
6. **No `Host` check.** A strict HTTP/1.1 server answers 400 when `Host` is missing. The header loop in
   `parse_header` is now the place to add it.
7. **`/dir` without a trailing slash is still 404** (carried over from v1).
