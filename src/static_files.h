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
