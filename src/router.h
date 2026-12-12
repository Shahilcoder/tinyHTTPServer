#ifndef TINYHTTP_ROUTER_H
#define TINYHTTP_ROUTER_H

#include "http_request.h"
#include "http_status.h"

/*
 * Sends the response for req to client_fd: a matching route from the route
 * table, otherwise a static file from doc_root. Returns the status sent.
 */
HttpStatus router_dispatch(int client_fd, const HttpRequest *req, const char *doc_root);

#endif /* TINYHTTP_ROUTER_H */
