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
