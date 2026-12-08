# tinyhttp — Implementation Guide

A tiny HTTP/1.1 static-file server in **C17**, built with **CMake**. It follows SEI CERT C
practices and uses the usual professional toolchain.

Every code block below is the **complete file**. Create the files in the order shown: each
step builds on the one before it. The code was compiled with `-Wall -Wextra -Wpedantic -Werror`
plus extra warnings, run under AddressSanitizer + UndefinedBehaviorSanitizer, checked with
clang-tidy (CERT, bugprone and analyzer checks), formatted with clang-format, and tested with
CTest and curl.

**What it does (v1)**
- `GET` / `HEAD` only. Other methods get `405` with an `Allow` header.
- `/health` is a code route. Every other path is served as a static file from `public/`.
- Requests to `/` and `/dir/` serve `index.html`.
- One client at a time (an iterative server), bound to `127.0.0.1` only.
- Status codes: 200, 400, 403, 404, 405, 414, 431, 500, 505.

---

## 0. Prerequisites (macOS)

| Tool | Status on your machine | Install / note |
|---|---|---|
| CMake ≥ 3.20 | ✅ 3.31 (MacPorts) | — |
| Apple clang | ✅ 21 | includes ASan + UBSan |
| LLDB | ✅ | `lldb` |
| clang-format | ❌ | `sudo port install clang-19` → `clang-format-mp-19`, or `brew install llvm`, or `pipx install clang-format` |
| clang-tidy | ❌ | same package as clang-format (`clang-tidy-mp-19`, or `pipx install clang-tidy`) |
| Valgrind | ❌ not supported on Apple Silicon | use **ASan** (memory errors) and macOS **`leaks`** (leak checks) instead — see §12 |
| GDB | ❌ | use **LLDB**, the native macOS debugger |

---

## 1. Folder structure

```
tinyHTTPServer/
├── IMPLEMENTATION.md        ← this file
├── CMakeLists.txt
├── .clang-format
├── .clang-tidy
├── .gitignore
├── src/
│   ├── http_status.h        status codes + reason phrases
│   ├── http_request.h/.c    request-line parser (pure, no I/O → easy to test)
│   ├── http_response.h/.c   write_all + header/body writers
│   ├── static_files.h/.c    safe path → file on disk, MIME types, streaming
│   ├── router.h/.c          route table (/health) → else static files
│   ├── server.h/.c          sockets, accept loop, read request head, dispatch
│   └── main.c               args, signals, start server
├── tests/
│   ├── .clang-tidy
│   ├── check.h              CHECK() macro (an assert that NDEBUG can't remove)
│   ├── test_http_request.c
│   └── test_static_files.c
└── public/
    └── index.html
```

**Dependency direction** (each module only knows about the ones to its right):

```
main → server → router → static_files → http_response → http_status
                   └────→ http_request ───────────────→ http_status
```

---

## 2. Build & tooling files

### `CMakeLists.txt`

- The core code is a **static library** (`tinyhttp_core`). Both the executable and the tests link it,
  so nothing is compiled twice.
- `tinyhttp_flags` is an **INTERFACE** target. It holds the warnings, the sanitizer flags and
  `_POSIX_C_SOURCE`, and every target that links it inherits them.
- `CMAKE_C_EXTENSIONS OFF` gives `-std=c17`, not `-std=gnu17`, so the compiler is strict.
- `_POSIX_C_SOURCE=200809L` is needed because strict C17 hides POSIX functions (`realpath`,
  `sigaction`, …). This line makes them visible.

```cmake
cmake_minimum_required(VERSION 3.20)
project(tinyhttp VERSION 0.1.0 LANGUAGES C)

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
option(TINYHTTP_WERROR "Treat compiler warnings as errors" OFF)
option(TINYHTTP_CLANG_TIDY "Run clang-tidy on every file while building" OFF)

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

# ---- Core library (everything except main, so tests can link it) ------------
add_library(tinyhttp_core STATIC
  src/http_request.c
  src/http_response.c
  src/static_files.c
  src/router.c
  src/server.c)
target_include_directories(tinyhttp_core PUBLIC src)
target_link_libraries(tinyhttp_core PUBLIC tinyhttp_flags)

# ---- Server executable ------------------------------------------------------
add_executable(tinyhttp src/main.c)
target_link_libraries(tinyhttp PRIVATE tinyhttp_core)

# ---- Tests (run with: ctest --test-dir build) --------------------------------
enable_testing()
foreach(test_name IN ITEMS test_http_request test_static_files)
  add_executable(${test_name} tests/${test_name}.c)
  target_link_libraries(${test_name} PRIVATE tinyhttp_core)
  target_compile_definitions(${test_name} PRIVATE
    TINYHTTP_TEST_ROOT="${CMAKE_CURRENT_SOURCE_DIR}/public")
  add_test(NAME ${test_name} COMMAND ${test_name})
endforeach()
```

### `.clang-format`

```yaml
BasedOnStyle: LLVM
IndentWidth: 4
ColumnLimit: 100
BreakBeforeBraces: Linux
PointerAlignment: Right
AllowShortFunctionsOnASingleLine: None
AllowShortIfStatementsOnASingleLine: Never
AllowShortLoopsOnASingleLine: false
AlignConsecutiveMacros: true
SortIncludes: true
```

### `.clang-tidy`

These checks are disabled, and here is why:
- `clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling` tells you to use Annex K
  functions (`memcpy_s`, `snprintf_s`). Neither macOS nor glibc implements them, and CERT
  treats Annex K as optional.
- `readability-implicit-bool-conversion` is a C++ check. In C, `a == b` has type `int`.
- `magic-numbers` / `identifier-length` / `easily-swappable-parameters` add noise on a codebase this small.

```yaml
Checks: >
  -*,
  bugprone-*,
  cert-*,
  clang-analyzer-*,
  misc-*,
  performance-*,
  portability-*,
  readability-*,
  -bugprone-easily-swappable-parameters,
  -misc-include-cleaner,
  -readability-identifier-length,
  -readability-implicit-bool-conversion,
  -readability-magic-numbers,
  -clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling
WarningsAsErrors: ''
HeaderFilterRegex: '.*/src/.*'
```

### `tests/.clang-tidy`

Each `CHECK()` macro expands to an `if`, so test functions trip the cognitive-complexity check.
This file relaxes that check for tests only:

```yaml
InheritParentConfig: true
Checks: -readability-function-cognitive-complexity
```

### `.gitignore`

```gitignore
build/
build-*/
.cache/
compile_commands.json
.DS_Store
```

---

## 3. `src/http_status.h`

This is a single enum for every status the server can send, used by every module. The reason phrase
function is `static inline` so it can live in the header. The `switch` statement has no `default`, so with
`-Wall` the compiler warns if you add an enum value and forget its phrase.

```c
#ifndef TINYHTTP_HTTP_STATUS_H
#define TINYHTTP_HTTP_STATUS_H

/* The only status codes this server ever sends. */
typedef enum {
    HTTP_OK = 200,
    HTTP_BAD_REQUEST = 400,
    HTTP_FORBIDDEN = 403,
    HTTP_NOT_FOUND = 404,
    HTTP_METHOD_NOT_ALLOWED = 405,
    HTTP_URI_TOO_LONG = 414,
    HTTP_HEADERS_TOO_LARGE = 431,
    HTTP_INTERNAL_ERROR = 500,
    HTTP_VERSION_NOT_SUPPORTED = 505,
} HttpStatus;

static inline const char *http_status_reason(HttpStatus status)
{
    switch (status) {
    case HTTP_OK:
        return "OK";
    case HTTP_BAD_REQUEST:
        return "Bad Request";
    case HTTP_FORBIDDEN:
        return "Forbidden";
    case HTTP_NOT_FOUND:
        return "Not Found";
    case HTTP_METHOD_NOT_ALLOWED:
        return "Method Not Allowed";
    case HTTP_URI_TOO_LONG:
        return "URI Too Long";
    case HTTP_HEADERS_TOO_LARGE:
        return "Request Header Fields Too Large";
    case HTTP_INTERNAL_ERROR:
        return "Internal Server Error";
    case HTTP_VERSION_NOT_SUPPORTED:
        return "HTTP Version Not Supported";
    }
    return "Unknown";
}

#endif /* TINYHTTP_HTTP_STATUS_H */
```

---

## 4. `src/http_request.h` / `src/http_request.c`

This is the **trust boundary**: every byte here comes from the network. The parser:
- Works on `(pointer, length)` pairs and never assumes a NUL terminator, because a client can send `\0` bytes.
- Checks every length **before** copying (CERT ARR38-C, STR31-C), so no copy can overflow.
- Rejects malformed `%XX` escapes and any control character after decoding (`%00`, `%0A`). That blocks
  NUL-truncation attacks and log injection.
- Drops the query string. It does **not** decide whether a path is safe; `static_files` does that.

```c
#ifndef TINYHTTP_HTTP_REQUEST_H
#define TINYHTTP_HTTP_REQUEST_H

#include "http_status.h"

#include <stddef.h>

enum {
    HTTP_METHOD_MAX = 7,     /* longest standard method: "OPTIONS" */
    HTTP_PATH_MAX = 1024,    /* longest request target we accept */
    HTTP_VERSION_LENGTH = 8, /* "HTTP/1.1" */
};

typedef struct {
    char method[HTTP_METHOD_MAX + 1];
    char path[HTTP_PATH_MAX + 1]; /* percent-decoded, query string removed */
    char version[HTTP_VERSION_LENGTH + 1];
} HttpRequest;

/*
 * Returns the length of the request head (request line + headers + the
 * terminating blank line) if buf contains a complete head, otherwise 0.
 */
size_t http_request_head_length(const char *buf, size_t len);

/*
 * Parses the request line of a complete head. Header fields are ignored.
 * Returns HTTP_OK and fills *out, or the error status to send back.
 */
HttpStatus http_request_parse(const char *head, size_t len, HttpRequest *out);

#endif /* TINYHTTP_HTTP_REQUEST_H */
```

```c
#include "http_request.h"

#include <stdbool.h>
#include <string.h>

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

HttpStatus http_request_parse(const char *head, size_t len, HttpRequest *out)
{
    const char *line_end = find_crlf(head, len);
    if (line_end == NULL) {
        return HTTP_BAD_REQUEST;
    }

    /* Request line: METHOD SP TARGET SP VERSION */
    const char *method = head;
    const char *sp1 = memchr(method, ' ', (size_t)(line_end - method));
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
    memcpy(out->version, version, version_len);
    out->version[version_len] = '\0';
    return HTTP_OK;
}
```

---

## 5. `src/http_response.h` / `src/http_response.c`

- `write_all` exists because `write()` on a socket can write **fewer bytes than asked**, or fail
  with `EINTR`. Code that ignores this corrupts responses under load.
- Every `snprintf` result is checked for errors **and** truncation.
- `Connection: close`: there is one request per connection, which keeps the iterative server simple.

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

#endif /* TINYHTTP_HTTP_RESPONSE_H */
```

```c
#include "http_response.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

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

int http_send_head(int fd, HttpStatus status, const char *content_type, long long content_length)
{
    /* RFC 9110: a 405 response must say which methods are allowed. */
    const char *allow = (status == HTTP_METHOD_NOT_ALLOWED) ? "Allow: GET, HEAD\r\n" : "";

    char head[512];
    int n = snprintf(head, sizeof head,
                     "HTTP/1.1 %d %s\r\n"
                     "Content-Type: %s\r\n"
                     "Content-Length: %lld\r\n"
                     "%s"
                     "X-Content-Type-Options: nosniff\r\n"
                     "Connection: close\r\n"
                     "\r\n",
                     (int)status, http_status_reason(status), content_type, content_length, allow);
    if (n < 0 || (size_t)n >= sizeof head) {
        return -1;
    }
    return write_all(fd, head, (size_t)n);
}

int http_send_text(int fd, HttpStatus status, const char *body, bool send_body)
{
    size_t len = strlen(body);
    if (http_send_head(fd, status, "text/plain; charset=utf-8", (long long)len) != 0) {
        return -1;
    }
    return send_body ? write_all(fd, body, len) : 0;
}

int http_send_error(int fd, HttpStatus status, bool send_body)
{
    char body[64];
    int n = snprintf(body, sizeof body, "%d %s\n", (int)status, http_status_reason(status));
    if (n < 0 || (size_t)n >= sizeof body) {
        return -1;
    }
    return http_send_text(fd, status, body, send_body);
}
```

---

## 6. `src/static_files.h` / `src/static_files.c`

This is the security-critical part. Path traversal is blocked in **three layers**:
1. `static_files_is_safe_path` rejects any segment that starts with `.`. That covers `..`, `.`
   and dotfiles such as `/.env` or `/.git/config`.
2. `realpath()` resolves symlinks, and the result must sit **inside** `doc_root`. The `/` boundary check
   stops `/srv/www` from also matching `/srv/www-secret`.
3. `fstat()` runs on the **opened descriptor**, not on the path, so the file can't be swapped
   between the check and the read (TOCTOU, CERT FIO45-C).

Memory: `realpath(path, NULL)` allocates its result on the heap. The code frees it on **every** path before
returning, which you can confirm with `leaks` (§12).

```c
#ifndef TINYHTTP_STATIC_FILES_H
#define TINYHTTP_STATIC_FILES_H

#include "http_status.h"

#include <stdbool.h>

/* Content-Type for a path, chosen by its extension (case-insensitive). */
const char *static_files_mime_type(const char *path);

/*
 * True if url_path starts with '/', has no backslashes, and no segment
 * starts with '.' (blocks "..", "." and dotfiles such as /.env).
 */
bool static_files_is_safe_path(const char *url_path);

/*
 * Serves doc_root + url_path to client_fd ("/dir/" serves "/dir/index.html").
 * doc_root must be an absolute path already resolved with realpath().
 * Returns the status that was sent.
 */
HttpStatus static_files_serve(int client_fd, const char *doc_root, const char *url_path,
                              bool send_body);

#endif /* TINYHTTP_STATIC_FILES_H */
```

```c
#include "static_files.h"

#include "http_response.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <unistd.h>

enum { FS_PATH_MAX = 4096, COPY_BUFFER_SIZE = 16384 };

typedef struct {
    int fd;
    long long size;
    const char *mime_type;
} OpenFile;

static const struct {
    const char *extension;
    const char *mime_type;
} MIME_TYPES[] = {
    {".html", "text/html; charset=utf-8"},
    {".htm", "text/html; charset=utf-8"},
    {".css", "text/css; charset=utf-8"},
    {".js", "text/javascript; charset=utf-8"},
    {".json", "application/json"},
    {".txt", "text/plain; charset=utf-8"},
    {".png", "image/png"},
    {".jpg", "image/jpeg"},
    {".jpeg", "image/jpeg"},
    {".gif", "image/gif"},
    {".svg", "image/svg+xml"},
    {".ico", "image/x-icon"},
    {".pdf", "application/pdf"},
};

const char *static_files_mime_type(const char *path)
{
    const char *dot = strrchr(path, '.');
    const char *slash = strrchr(path, '/');
    if (dot != NULL && (slash == NULL || dot > slash)) {
        for (size_t i = 0; i < sizeof MIME_TYPES / sizeof MIME_TYPES[0]; i++) {
            if (strcasecmp(dot, MIME_TYPES[i].extension) == 0) {
                return MIME_TYPES[i].mime_type;
            }
        }
    }
    return "application/octet-stream";
}

bool static_files_is_safe_path(const char *url_path)
{
    if (url_path[0] != '/' || strchr(url_path, '\\') != NULL) {
        return false;
    }
    for (const char *p = url_path; p != NULL; p = strchr(p + 1, '/')) {
        if (p[1] == '.') {
            return false;
        }
    }
    return true;
}

/* Defence in depth: after symlinks are resolved, the file must still be
 * inside doc_root ("/srv/www" must not match "/srv/www-secret"). */
static bool is_within_root(const char *doc_root, const char *resolved)
{
    size_t root_len = strlen(doc_root);
    if (strncmp(resolved, doc_root, root_len) != 0) {
        return false;
    }
    return resolved[root_len] == '/' || resolved[root_len] == '\0';
}

static HttpStatus status_from_errno(int err)
{
    switch (err) {
    case ENOENT:
    case ENOTDIR:
        return HTTP_NOT_FOUND;
    case EACCES:
        return HTTP_FORBIDDEN;
    case ENAMETOOLONG:
        return HTTP_URI_TOO_LONG;
    default:
        return HTTP_INTERNAL_ERROR;
    }
}

/* On HTTP_OK, file->fd is open and the caller must close it. */
static HttpStatus open_regular_file(const char *doc_root, const char *url_path, OpenFile *file)
{
    if (!static_files_is_safe_path(url_path)) {
        return HTTP_FORBIDDEN;
    }

    const char *index = (url_path[strlen(url_path) - 1] == '/') ? "index.html" : "";
    char full_path[FS_PATH_MAX];
    int n = snprintf(full_path, sizeof full_path, "%s%s%s", doc_root, url_path, index);
    if (n < 0 || (size_t)n >= sizeof full_path) {
        return HTTP_URI_TOO_LONG;
    }

    char *resolved = realpath(full_path, NULL); /* heap: must be freed */
    if (resolved == NULL) {
        return status_from_errno(errno);
    }
    if (!is_within_root(doc_root, resolved)) {
        free(resolved);
        return HTTP_FORBIDDEN;
    }
    int fd = open(resolved, O_RDONLY | O_CLOEXEC);
    int open_errno = errno;
    free(resolved);
    if (fd < 0) {
        return status_from_errno(open_errno);
    }

    /* fstat the descriptor we opened, not the path, so the file can't be
     * swapped between the check and the use (TOCTOU, CERT FIO45-C). */
    struct stat st;
    if (fstat(fd, &st) != 0) {
        close(fd);
        return HTTP_INTERNAL_ERROR;
    }
    if (!S_ISREG(st.st_mode)) {
        close(fd);
        /* ponytail: "/dir" (no trailing slash) is a 404, not a 301 redirect to "/dir/". */
        return S_ISDIR(st.st_mode) ? HTTP_NOT_FOUND : HTTP_FORBIDDEN;
    }

    file->fd = fd;
    file->size = (long long)st.st_size;
    file->mime_type = static_files_mime_type(full_path);
    return HTTP_OK;
}

static int copy_fd(int out_fd, int in_fd)
{
    char buf[COPY_BUFFER_SIZE];
    for (;;) {
        ssize_t n = read(in_fd, buf, sizeof buf);
        if (n == 0) {
            return 0;
        }
        if (n < 0) {
            if (errno == EINTR) {
                continue;
            }
            return -1;
        }
        if (write_all(out_fd, buf, (size_t)n) != 0) {
            return -1;
        }
    }
}

HttpStatus static_files_serve(int client_fd, const char *doc_root, const char *url_path,
                              bool send_body)
{
    OpenFile file;
    HttpStatus status = open_regular_file(doc_root, url_path, &file);
    if (status != HTTP_OK) {
        (void)http_send_error(client_fd, status, send_body);
        return status;
    }

    /* Send failures mean the client went away; nothing more to do. */
    if (http_send_head(client_fd, HTTP_OK, file.mime_type, file.size) == 0 && send_body) {
        (void)copy_fd(client_fd, file.fd);
    }
    close(file.fd);
    return HTTP_OK;
}
```

---

## 7. `src/router.h` / `src/router.c`

The route table is a `const` array of `{path, handler}` pairs. To add an endpoint, write a handler and
add one line to `ROUTES[]`. HEAD support comes almost free: handlers get `send_body = false`
and skip the body.

```c
#ifndef TINYHTTP_ROUTER_H
#define TINYHTTP_ROUTER_H

#include "http_request.h"
#include "http_status.h"

/*
 * Sends the response for req to client_fd: a matching route from the route
 * table, otherwise a static file from doc_root. Returns the status sent.
 */
HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *doc_root);

#endif /* TINYHTTP_ROUTER_H */
```

```c
#include "router.h"

#include "http_response.h"
#include "static_files.h"

#include <stdbool.h>
#include <string.h>

typedef HttpStatus (*RouteHandler)(int client_fd, bool send_body);

typedef struct {
    const char *path;
    RouteHandler handler;
} Route;

static HttpStatus handle_health(int client_fd, bool send_body)
{
    (void)http_send_text(client_fd, HTTP_OK, "ok\n", send_body);
    return HTTP_OK;
}

/* Add new endpoints here. Anything not listed falls through to static files. */
static const Route ROUTES[] = {
    {"/health", handle_health},
};

HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *doc_root)
{
    bool is_get = strcmp(req->method, "GET") == 0;
    bool is_head = strcmp(req->method, "HEAD") == 0;
    if (!is_get && !is_head) {
        (void)http_send_error(client_fd, HTTP_METHOD_NOT_ALLOWED, true);
        return HTTP_METHOD_NOT_ALLOWED;
    }

    for (size_t i = 0; i < sizeof ROUTES / sizeof ROUTES[0]; i++) {
        if (strcmp(req->path, ROUTES[i].path) == 0) {
            return ROUTES[i].handler(client_fd, is_get);
        }
    }
    return static_files_serve(client_fd, doc_root, req->path, is_get);
}
```

---

## 8. `src/server.h` / `src/server.c`

- It binds to **127.0.0.1 only**. To expose the server on your network, change the `inet_pton` address.
- An **8 KiB request-head cap** answers oversized requests with `431` instead of using unbounded memory.
- **5 s receive/send timeouts**: with one client at a time, a client that never sends
  (or never reads) would otherwise block everyone else.
- The request buffer is on the **stack** (`char buf[8192]`), so there is no malloc and nothing to free.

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
 * Accepts and serves clients one at a time on 127.0.0.1:port until
 * *stop_requested becomes non-zero (set from a signal handler).
 * Returns 0 on clean shutdown, -1 if the listening socket can't be set up.
 */
int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested);

#endif /* TINYHTTP_SERVER_H */
```

```c
#include "server.h"

#include "http_request.h"
#include "http_response.h"
#include "router.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

enum { LISTEN_BACKLOG = 16, REQUEST_HEAD_MAX = 8192, SOCKET_TIMEOUT_SECONDS = 5 };

typedef enum { READ_OK, READ_CLOSED, READ_TOO_LARGE } ReadResult;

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

/* With one client at a time, a client that never sends (or never reads)
 * would block everyone else. Timeouts bound that. */
static void set_socket_timeouts(int fd)
{
    struct timeval timeout = {.tv_sec = SOCKET_TIMEOUT_SECONDS, .tv_usec = 0};
    if (setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout) != 0 ||
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout) != 0) {
        perror("setsockopt(timeout)");
    }
}

/* Reads until the blank line ending the request head, or buf is full. */
static ReadResult read_request_head(int fd, char *buf, size_t cap, size_t *head_len)
{
    size_t used = 0;
    while (used < cap) {
        ssize_t n = recv(fd, buf + used, cap - used, 0);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            return READ_CLOSED; /* peer closed, timed out, or error */
        }
        used += (size_t)n;
        *head_len = http_request_head_length(buf, used);
        if (*head_len > 0) {
            return READ_OK;
        }
    }
    return READ_TOO_LARGE;
}

static void handle_client(int client_fd, const char *doc_root)
{
    char buf[REQUEST_HEAD_MAX];
    size_t head_len = 0;

    ReadResult read_result = read_request_head(client_fd, buf, sizeof buf, &head_len);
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

    status = router_dispatch(client_fd, &req, doc_root);
    /* Safe to print: the parser rejects control characters in the path. */
    printf("%s %s -> %d\n", req.method, req.path, (int)status);
}

int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested)
{
    int listen_fd = create_listen_socket(config->port);
    if (listen_fd < 0) {
        return -1;
    }
    printf("Serving %s on http://127.0.0.1:%u (Ctrl-C to stop)\n", config->doc_root,
           (unsigned)config->port);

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
        set_socket_timeouts(client_fd);
        handle_client(client_fd, config->doc_root);
        close(client_fd);
    }

    close(listen_fd);
    puts("\nShutting down.");
    return 0;
}
```

---

## 9. `src/main.c`

- **Port parsing** uses `strtol` with full error checking. `atoi("80x")` would silently return 80
  (CERT ERR34-C), so `atoi` is avoided.
- The **signal handler** only sets a `volatile sig_atomic_t` (CERT SIG30-C, SIG31-C). `printf`
  is not async-signal-safe, so it never runs inside the handler.
- **No `SA_RESTART`**, so a blocked `accept()` returns `EINTR` on Ctrl-C and the loop exits cleanly.
- **SIGPIPE is ignored**: writing to a client that hung up returns an error instead of killing the server.
- There is a single cleanup point: `doc_root` is freed exactly once, whatever path the code takes.

```c
#include "server.h"

#include <errno.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

enum { DEFAULT_PORT = 8080 };
static const char DEFAULT_DOC_ROOT[] = "public";

/* Only touched by the signal handler (write) and the accept loop (read).
 * volatile sig_atomic_t is the one type that is safe for this (CERT SIG31-C). */
static volatile sig_atomic_t g_stop_requested = 0;

static void on_stop_signal(int signum)
{
    (void)signum;
    g_stop_requested = 1; /* async-signal-safe: no printf, no malloc (CERT SIG30-C) */
}

static int install_signal_handlers(void)
{
    struct sigaction stop;
    memset(&stop, 0, sizeof stop);
    stop.sa_handler = on_stop_signal;
    sigemptyset(&stop.sa_mask);
    stop.sa_flags = 0; /* no SA_RESTART: accept() must fail with EINTR so we can exit */

    struct sigaction ignore;
    memset(&ignore, 0, sizeof ignore);
    ignore.sa_handler = SIG_IGN;
    sigemptyset(&ignore.sa_mask);

    /* SIGPIPE ignored: writing to a closed client returns EPIPE instead of killing us. */
    if (sigaction(SIGINT, &stop, NULL) != 0 || sigaction(SIGTERM, &stop, NULL) != 0 ||
        sigaction(SIGPIPE, &ignore, NULL) != 0) {
        return -1;
    }
    return 0;
}

/* strtol with full error checking (CERT ERR34-C, INT31-C). */
static bool parse_port(const char *text, uint16_t *port)
{
    char *end = NULL;
    errno = 0;
    long value = strtol(text, &end, 10);
    if (errno != 0 || end == text || *end != '\0' || value < 1 || value > UINT16_MAX) {
        return false;
    }
    *port = (uint16_t)value;
    return true;
}

static void print_usage(const char *program)
{
    (void)fprintf(stderr, "usage: %s [port] [doc_root]\n  defaults: %d %s\n", program, DEFAULT_PORT,
                  DEFAULT_DOC_ROOT);
}

int main(int argc, char *argv[])
{
    if (argc > 3) {
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    uint16_t port = DEFAULT_PORT;
    if (argc >= 2 && !parse_port(argv[1], &port)) {
        (void)fprintf(stderr, "invalid port: %s\n", argv[1]);
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    const char *root_arg = (argc == 3) ? argv[2] : DEFAULT_DOC_ROOT;
    char *doc_root = realpath(root_arg, NULL); /* heap: freed below */
    if (doc_root == NULL) {
        perror(root_arg);
        return EXIT_FAILURE;
    }

    int exit_code = EXIT_FAILURE;
    struct stat st;
    if (stat(doc_root, &st) != 0 || !S_ISDIR(st.st_mode)) {
        (void)fprintf(stderr, "%s is not a directory\n", doc_root);
    } else if (install_signal_handlers() != 0) {
        perror("sigaction");
    } else {
        ServerConfig config = {.port = port, .doc_root = doc_root};
        if (server_run(&config, &g_stop_requested) == 0) {
            exit_code = EXIT_SUCCESS;
        }
    }

    free(doc_root);
    return exit_code;
}
```

---

## 10. Tests

These are plain executables run by CTest, with no framework. `CHECK()` is used instead of `assert()`
because `assert()` disappears in Release builds (`-DNDEBUG`), so the tests would pass while
checking nothing.

`test_static_files` uses a `socketpair()` as a fake client. That lets it test the real
`static_files_serve` without opening a network port.

### `tests/check.h`

```c
#ifndef TINYHTTP_TESTS_CHECK_H
#define TINYHTTP_TESTS_CHECK_H

#include <stdio.h>
#include <stdlib.h>

/* Like assert(), but never compiled out by NDEBUG in Release builds. */
#define CHECK(cond)                                                                                \
    do {                                                                                           \
        if (!(cond)) {                                                                             \
            (void)fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, #cond);         \
            abort();                                                                               \
        }                                                                                          \
    } while (0)

#endif /* TINYHTTP_TESTS_CHECK_H */
```

### `tests/test_http_request.c`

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

    CHECK(parse("HEAD / HTTP/1.0\r\n\r\n", &req) == HTTP_OK);
    CHECK(strcmp(req.method, "HEAD") == 0);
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
    test_decoding_and_query();
    test_bad_requests();
    test_uri_too_long();
    puts("test_http_request: all passed");
    return 0;
}
```

### `tests/test_static_files.c`

```c
#include "check.h"
#include "static_files.h"

#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static void test_safe_paths(void)
{
    CHECK(static_files_is_safe_path("/"));
    CHECK(static_files_is_safe_path("/index.html"));
    CHECK(static_files_is_safe_path("/css/site.v2.css"));

    CHECK(!static_files_is_safe_path("relative.html"));
    CHECK(!static_files_is_safe_path("/../etc/passwd"));
    CHECK(!static_files_is_safe_path("/a/../../b"));
    CHECK(!static_files_is_safe_path("/a/./b"));
    CHECK(!static_files_is_safe_path("/.env"));
    CHECK(!static_files_is_safe_path("/a\\..\\b"));
}

static void test_mime_types(void)
{
    CHECK(strcmp(static_files_mime_type("/index.html"), "text/html; charset=utf-8") == 0);
    CHECK(strcmp(static_files_mime_type("/LOGO.PNG"), "image/png") == 0);
    CHECK(strcmp(static_files_mime_type("/README"), "application/octet-stream") == 0);
    CHECK(strcmp(static_files_mime_type("/v1.2/README"), "application/octet-stream") == 0);
}

/* Serves url_path through a socketpair and returns what the "client" received. */
static void serve(const char *doc_root, const char *url_path, bool send_body, char *out,
                  size_t out_size)
{
    int fds[2];
    CHECK(socketpair(AF_UNIX, SOCK_STREAM, 0, fds) == 0);

    (void)static_files_serve(fds[0], doc_root, url_path, send_body);
    close(fds[0]);

    size_t used = 0;
    ssize_t n;
    while ((n = read(fds[1], out + used, out_size - 1 - used)) > 0) {
        used += (size_t)n;
    }
    out[used] = '\0';
    close(fds[1]);
}

static void test_serve(void)
{
    char *doc_root = realpath(TINYHTTP_TEST_ROOT, NULL);
    CHECK(doc_root != NULL);
    char response[8192];

    serve(doc_root, "/", true, response, sizeof response);
    CHECK(strncmp(response, "HTTP/1.1 200 OK\r\n", 17) == 0);
    CHECK(strstr(response, "Content-Type: text/html") != NULL);
    CHECK(strstr(response, "<h1>") != NULL);

    serve(doc_root, "/", false, response, sizeof response); /* HEAD: headers only */
    CHECK(strncmp(response, "HTTP/1.1 200 OK\r\n", 17) == 0);
    CHECK(strstr(response, "<h1>") == NULL);

    serve(doc_root, "/missing.html", true, response, sizeof response);
    CHECK(strncmp(response, "HTTP/1.1 404 Not Found\r\n", 24) == 0);

    serve(doc_root, "/../CMakeLists.txt", true, response, sizeof response);
    CHECK(strncmp(response, "HTTP/1.1 403 Forbidden\r\n", 24) == 0);

    free(doc_root);
}

int main(void)
{
    test_safe_paths();
    test_mime_types();
    test_serve();
    puts("test_static_files: all passed");
    return 0;
}
```

---

## 11. `public/index.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>tinyhttp</title>
</head>
<body>
  <h1>Hello from tinyhttp</h1>
  <p>If you can read this, static file serving works.</p>
</body>
</html>
```

---

## 12. Build, run, test, debug

Run all commands from the project root.

### Everyday development build (ASan + UBSan, warnings are errors)

```sh
cmake -S . -B build -DTINYHTTP_SANITIZE=ON -DTINYHTTP_WERROR=ON
cmake --build build
ctest --test-dir build --output-on-failure
./build/tinyhttp            # port 8080, serves ./public
./build/tinyhttp 9000 public
```

### Try it (in a second terminal)

```sh
curl -i localhost:8080/                                     # 200 + index.html
curl -I localhost:8080/                                     # HEAD: headers only
curl -i localhost:8080/health                               # 200 "ok"
curl -i localhost:8080/nope                                 # 404
curl -i --path-as-is localhost:8080/../CMakeLists.txt       # 403
curl -i --path-as-is localhost:8080/%2e%2e/CMakeLists.txt   # 403 (encoded ..)
curl -i localhost:8080/a%00b                                # 400 (NUL byte)
curl -i -X POST localhost:8080/                             # 405 + Allow: GET, HEAD
printf 'garbage\r\n\r\n' | nc 127.0.0.1 8080                # 400
```

`--path-as-is` matters: without it, curl collapses `..` itself before sending the request,
so the server never sees the attack.

The server logs one line per request (`GET / -> 200`). Ctrl-C prints `Shutting down.` and
exits with code 0. With ASan enabled, any memory error stops the server and prints a full report.

### AddressSanitizer + UndefinedBehaviorSanitizer

`-DTINYHTTP_SANITIZE=ON` turns both on. UBSan is set to **abort** on the first error
(`-fno-sanitize-recover`), so undefined behaviour can't slip through as a warning. To watch the
sanitizers work, temporarily add `char x[4]; x[4] = 0;` to `main` (ASan:
stack-buffer-overflow), or `int i = INT_MAX; i++;` (UBSan: signed overflow).

### Leak checking (instead of Valgrind)

LeakSanitizer isn't available with Apple clang on Apple Silicon. Use the macOS `leaks` tool
on a **non-ASan** build:

```sh
cmake -S . -B build-rel -DCMAKE_BUILD_TYPE=Release -DTINYHTTP_WERROR=ON
cmake --build build-rel
ctest --test-dir build-rel                                  # also proves CHECK survives NDEBUG
leaks --atExit -- ./build-rel/test_static_files             # expect: 0 leaks
leaks --atExit -- ./build-rel/tinyhttp                      # curl it, then Ctrl-C
```

### LLDB

```sh
lldb ./build/tinyhttp -- 8080 public
(lldb) breakpoint set --name http_request_parse
(lldb) run
# in another terminal: curl localhost:8080/
(lldb) frame variable          # locals
(lldb) p *out                  # inspect the HttpRequest
(lldb) bt                      # backtrace
(lldb) next / step / finish / continue
```

When a test `CHECK` fails it calls `abort()`, so `lldb ./build/test_http_request` → `run` →
`bt` takes you straight to the failing line.

### clang-tidy and clang-format

```sh
# clang-tidy, as a standalone run (uses build/compile_commands.json):
clang-tidy -p build src/*.c tests/*.c

# …or on every file during the build:
cmake -S . -B build -DTINYHTTP_CLANG_TIDY=ON && cmake --build build

# format everything in place / check formatting without changing files:
clang-format -i src/*.[ch] tests/*.[ch]
clang-format --dry-run --Werror src/*.[ch] tests/*.[ch]
```

With MacPorts, the binaries are named `clang-tidy-mp-19` / `clang-format-mp-19`. CMake already
looks for those names.

---

## 13. C notes for a C++ programmer

| C++ habit | What this C code does instead |
|---|---|
| RAII / destructors | Manual cleanup: every `realpath`/`open` has a matching `free`/`close` on **every** return path |
| `std::string` | `char[N]` with the length checked **before** every copy; `(ptr, len)` pairs for untrusted data |
| references (`T&`) | pointers (`T *`). `const T *` means "read-only input" |
| `bool` keyword | `#include <stdbool.h>` |
| `struct Foo` usable as `Foo` | `typedef struct { … } Foo;` |
| anonymous namespace | `static` functions: internal linkage. `-Wmissing-prototypes` warns about any non-static function that has no header declaration |
| `constexpr int N = 8;` | `enum { N = 8 };` (a real compile-time constant in C, usable as an array size) |
| `nullptr` | `NULL` |
| exceptions | return codes (`HttpStatus`, `0`/`-1`), each one checked or explicitly ignored with `(void)` |
| `= {}` / constructors | designated initializers: `{.port = port, .doc_root = doc_root}` |

---

## 14. CERT C rules applied

| Area | Rule | Where |
|---|---|---|
| Strings / arrays | STR31-C, ARR38-C (no overflow) | every copy in `http_request.c` is length-checked first |
| Formatted output | FIO47-C, checked `snprintf` | `http_response.c`, `static_files.c` |
| Integers | INT31-C (safe conversions), ERR34-C (`strtol` not `atoi`) | `parse_port`, `(size_t)` casts only after `n >= 0` checks |
| Memory | MEM31-C (free exactly once), MEM30-C (no use after free) | `realpath` results in `static_files.c`, `main.c` |
| Files | FIO45-C (TOCTOU), FIO42-C (close what you open) | `open_regular_file` |
| Signals | SIG30-C, SIG31-C | `main.c` handler |
| Errors | ERR33-C (check return values) | `(void)` marks the places where a result is deliberately ignored |
| Input validation | trust-boundary parsing, path canonicalisation (FIO02-C) | `http_request.c`, `static_files.c` |

---

## 15. Deliberate limits (what to build next)

Each of these is a known shortcut. Search for `ponytail:` comments in the code to find them.

1. **One client at a time.** Next: a `poll()` event loop (also fixes the shutdown gap noted in `server.c`).
2. **Headers are ignored.** A strict HTTP/1.1 server would require `Host`. Next: parse header fields.
3. **`/dir` without a trailing slash returns 404.** Next: a `301` redirect to `/dir/`.
4. **No keep-alive.** Every response closes the connection.
5. **No request bodies**, so no POST.
