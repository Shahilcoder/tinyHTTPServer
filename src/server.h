#ifndef TINYHTTP_SERVER_H
#define TINYHTTP_SERVER_H

#include <signal.h>
#include <stdint.h>

typedef struct {
    uint16_t port;
    const char *doc_root; /* absolute, already resolved with realpath() */
} ServerConfig;

/*
 * Accepts and serves clients one at a time on 127.0.0.1:port until
 * *stop_requested becomes non-zero (set from a signal handler).
 * Returns 0 on clean shutdown, -1 if the listening socket can't be set up.
 */
int server_run(const ServerConfig *config, const volatile sig_atomic_t *stop_requested);

#endif /* TINYHTTP_SERVER_H */
