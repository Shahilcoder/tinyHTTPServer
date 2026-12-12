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
        for (size_t i=0; i < sizeof MIME_TYPES / sizeof MIME_TYPES[0]; i++) {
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
