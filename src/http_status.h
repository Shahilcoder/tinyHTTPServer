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
