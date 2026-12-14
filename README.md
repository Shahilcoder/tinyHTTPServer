# tinyHTTPServer

A small HTTP/1.1 static-file server in C17, built with CMake and written to SEI CERT C practices.

- `GET` and `HEAD` only. Other methods get `405` with an `Allow` header.
- `/health` is a code route. Every other path is a file under `public/`; `/` and `/dir/` serve `index.html`.
- Control characters (incl. `%00`) are rejected; paths are resolved with `realpath` and must stay under the doc root.
- Binds to `127.0.0.1`, one client at a time.
- Status codes: 200, 400, 403, 404, 405, 414, 431, 500, 505.

## Build and run
```sh
make build                          # cmake -S . -B build && cmake --build build
make run                            # ./build/tinyhttp 8080
./build/tinyhttp [port] [doc_root]  # defaults: 8080 public
curl -i 127.0.0.1:8080/health
```
CMake options: `-DTINYHTTP_SANITIZE=ON` (ASan + UBSan), `-DTINYHTTP_WERROR=ON`, `-DTINYHTTP_CLANG_TIDY=ON`.

## Layout
```
src/http_status.h       status codes and reason phrases
src/http_request.c/h    find the end of the head, parse and validate the request line, decode the path
src/http_response.c/h   build and write responses (handles partial writes)
src/static_files.c/h    map a URL path to a safe file under the doc root and open it
src/router.c/h          dispatch: /health or static files
src/server.c/h          socket, accept loop, read a request, timeouts
src/main.c              arguments and signal handling
public/                 the default doc root
tests/                  test sources (not wired into CMake yet)
walkthrough/            narrated video walkthrough of this code (see below)
```
`IMPLEMENTATION.md` is the step-by-step build guide.

## Walkthrough video
`walkthrough/` is a ten-episode narrated code read (Motion Canvas + Kokoro TTS) for engineers who know C
but not POSIX or network programming. Code on screen is read from `src/` at build time, so it stays current.

1. The big picture · 2. Status codes · 3. Finding the request · 4. Validating and decoding ·
5. Writing responses · 6. Safe paths · 7. Opening files safely · 8. The router · 9. Sockets · 10. main and signals

Needs Node 24, [`uv`](https://docs.astral.sh/uv/) and ffmpeg.
```sh
cd walkthrough
npm install
make models               # Kokoro TTS model, ~340 MB, once
make audio EP=01          # narration audio; repeat for 02 … 10
make dev                  # open the printed URL, pick an episode, press play
make render EP=01         # optional: export to walkthrough/output/ep01.mp4 (no EP = all)
```
See `walkthrough/README.md` for editing narration and scenes.
