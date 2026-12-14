#include "router.h"

#include "http_response.h"
#include "static_files.h"

#include <stdbool.h>
#include <string.h>

typedef HttpStatus (*RouteHandler)(int client_fd, bool send_body);

typedef struct {
    const char *path;
    RouteHandler handler;
} Route;

static HttpStatus handle_health(int client_fd, bool send_body)
{
    (void)http_send_text(client_fd, HTTP_OK, "ok\n", send_body);
    return HTTP_OK;
}

/* Add new endpoints here. Anything not listed falls through to static files. */
static const Route ROUTES[] = {
    {"/health", handle_health},
};

HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *doc_root)
{
    bool is_get = strcmp(req->method, "GET") == 0;
    bool is_head = strcmp(req->method, "HEAD") == 0;

    if (!is_get && !is_head) {
        (void)http_send_error(client_fd, HTTP_METHOD_NOT_ALLOWED, true);
        return HTTP_METHOD_NOT_ALLOWED;
    }

    for (size_t i = 0; i < sizeof ROUTES / sizeof ROUTES[0]; i++) {
        if (strcmp(req->path, ROUTES[i].path) == 0) {
            return ROUTES[i].handler(client_fd, is_get);
        }
    }

    return static_files_serve(client_fd, doc_root, req->path, is_get);
}
