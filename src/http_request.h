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
size_t http_request_head_length(const char *buf, size_t len); // function prototype

/*
 * Parses the request line of a complete head. Header fields are ignored.
 * Returns HTTP_OK and fills *out, or the error status to send back.
 */
HttpStatus http_request_parse(const char *head, size_t len, HttpRequest *out);

#endif /* TINYHTTP_HTTP_REQUEST_H */
