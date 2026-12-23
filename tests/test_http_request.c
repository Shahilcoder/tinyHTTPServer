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
