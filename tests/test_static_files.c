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
