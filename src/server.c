#include "server.h"

#include "http_request.h"
#include "http_response.h"
#include "router.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

enum { LISTEN_BACKLOG = 16, REQUEST_HEAD_MAX = 8192, SOCKET_TIMEOUT_SECONDS = 5 };

typedef enum { READ_OK, READ_CLOSED, READ_TOO_LARGE } ReadResult;

static int create_listen_socket(uint16_t port)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) {
        perror("socket");
        return -1;
    }

    int reuse = 1;
    if (setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof reuse) != 0) {
        perror("setsockopt(SO_REUSEADDR)");
        close(fd);
        return -1;
    }

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof addr);
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);

    /* Loopback only: a learning server shouldn't be reachable from the network. */
    if (inet_pton(AF_INET, "127.0.0.1", &addr.sin_addr) != 1) {
        close(fd);
        return -1;
    }

    if (bind(fd, (const struct sockaddr *)&addr, sizeof addr) != 0) {
        perror("bind");
        close(fd);
        return -1;
    }

    if (listen(fd, LISTEN_BACKLOG) != 0) {
        perror("listen");
        close(fd);
        return -1;
    }

    return fd;
}

/* With one client at a time, a client that never sends (or never reads)
 * would block everyone else. Timeouts bound that. */
static void set_socket_timeouts(int fd)
{
    struct timeval timeout = {.tv_sec = SOCKET_TIMEOUT_SECONDS, .tv_usec = 0 };
    if (setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout) != 0 ||
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout) != 0) {
        perror("setsockopt(timeout)");
    }
}

/* Reads until the blank line ending the request head, or buf is full. */
static ReadResult read_request_head(int fd, char *buf, size_t cap, size_t *head_len)
{
    size_t used = 0;
    while (used < cap) {
        ssize_t n = recv(fd, buf + used, cap - used, 0);
        if (n < 0 && errno == EINTR) {
            continue;
        }
        if (n <= 0) {
            return READ_CLOSED; /* peer closed, timed out, or error */
        }

        used += (size_t)n;
        *head_len = http_request_head_length(buf, used);
        if (*head_len > 0) {
            return READ_OK;
        }
    }

    return READ_TOO_LARGE;
}

static void handle_client(int client_fd, const char *doc_root)
{
    char buf[REQUEST_HEAD_MAX];
    size_t head_len = 0;

    ReadResult read_result = read_request_head(client_fd, buf, sizeof buf, &head_len);
    if (read_result == READ_CLOSED) {
        return;
    }

    if (read_result == READ_TOO_LARGE) {
        (void)http_send_error(client_fd, HTTP_HEADERS_TOO_LARGE, true);
        printf("- - -> %d\n", HTTP_HEADERS_TOO_LARGE);
        return;
    }

    HttpRequest req;
    HttpStatus status = http_request_parse(buf, head_len, &req);

    if (status != HTTP_OK) {
        (void)http_send_error(client_fd, status, true);
        printf("- - -> %d\n", (int)status);
        return;
    }

    status = router_dispatch(client_fd, &req, doc_root);
    /* Safe to print: the parser rejects control characters in the path. */
    printf("%s %s -> %d\n", req.method, req.path, (int)status);
}

int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested)
{
    int listen_fd = create_listen_socket(config->port);
    if (listen_fd < 0) {
        return -1;
    }

    printf("Serving %s on http://127.0.0.1:%u (Ctrl-C to stop)\n", config->doc_root,
           (unsigned)config->port);

    /* A signal arriving between this check and accept() is only noticed
     * after the next connection; poll() + a self-pipe closes that gap. */
    while (!*stop_requested) {
        int client_fd = accept(listen_fd, NULL, NULL);

        if (client_fd < 0) {
            if (errno != EINTR) {
                perror("accept");
            }

            continue;
        }

        set_socket_timeouts(client_fd);
        handle_client(client_fd, config->doc_root);
        close(client_fd);
    }

    close(listen_fd);
    puts("\nShutting down.");

    return 0;
}
