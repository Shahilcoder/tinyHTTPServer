#include "http_request.h"

#include <stdbool.h>
#include <string.h>

size_t http_request_head_length(const char *buf, size_t len)
{
    for (size_t i=0; i+3 < len; i++) {
        if (buf[i] == '\r' && buf[i+1] == '\n' && buf[i+2] == '\r' && buf[i+3] == '\n') {
            return i+4;
        }
    }
    return 0;
}

static const char *find_crlf(const char *buf, size_t len)
{
    for (size_t i=0; i+1 < len; i++) {
        if (buf[i] == '\r' && buf[i+1] == '\n') {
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
    for (size_t i=0; i<len; i++) {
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
    for (size_t i=0; i<len && target[i] != '?'; i++) {
        int c = (unsigned char)target[i];

        if (c == '%') {
            if (i+2 >= len) {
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
