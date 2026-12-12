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
    if (http_send_head(fd, status, "text/plain; charset=utf-8", (long long) len) != 0) {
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
