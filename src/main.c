#include "server.h"

#include <errno.h>
#include <signal.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

enum { DEFAULT_PORT = 8080 };
static const char DEFAULT_DOC_ROOT[] = "public";

/* Only touched by the signal handler (write) and the accept loop (read).
 * volatile sig_atomic_t is the one type that is safe for this (CERT SIG31-C). */
static volatile sig_atomic_t g_stop_requested = 0;

static void on_stop_signal(int signum)
{
    (void)signum;
    g_stop_requested = 1; /* async-signal-safe: no printf, no malloc (CERT SIG30-C) */
}

static int install_signal_handlers(void)
{
    struct sigaction stop;
    memset(&stop, 0, sizeof stop);
    stop.sa_handler = on_stop_signal;
    sigemptyset(&stop.sa_mask);
    stop.sa_flags = 0; /* no SA_RESTART: accept() must fail with EINTR so we can exit */

    struct sigaction ignore;
    memset(&ignore, 0, sizeof ignore);
    ignore.sa_handler = SIG_IGN;
    sigemptyset(&ignore.sa_mask);

    /* SIGPIPE ignored: writing to a closed client returns EPIPE instead of killing us. */
    if (sigaction(SIGINT, &stop, NULL) != 0 || sigaction(SIGTERM, &stop, NULL) != 0 ||
        sigaction(SIGPIPE, &ignore, NULL) != 0) {
        return -1;
    }

    return 0;
}

/* strtol with full error checking (CERT ERR34-C, INT31-C). */
static bool parse_port(const char *text, uint16_t *port)
{
    char *end = NULL;
    errno = 0;
    long value = strtol(text, &end, 10);

    if (errno != 0 || end == text || *end != '\0' || value < 1 || value > UINT16_MAX) {
        return false;
    }

    *port = (uint16_t)value;

    return true;
}

static void print_usage(const char *program)
{
    (void)fprintf(stderr, "usage: %s [port] [doc_root]\n  defaults: %d %s\n", program, DEFAULT_PORT,
                  DEFAULT_DOC_ROOT);
}

int main(int argc, char *argv[])
{
    if (argc > 3) {
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    uint16_t port = DEFAULT_PORT;
    if (argc >= 2 && !parse_port(argv[1], &port)) {
        (void)fprintf(stderr, "invalid port: %s\n", argv[1]);
        print_usage(argv[0]);
        return EXIT_FAILURE;
    }

    const char *root_arg = (argc == 3) ? argv[2] : DEFAULT_DOC_ROOT;
    char *doc_root = realpath(root_arg, NULL); /* heap: freed below */
    if (doc_root == NULL) {
        perror(root_arg);
        return EXIT_FAILURE;
    }

    int exit_code = EXIT_FAILURE;
    struct stat st;
    if (stat(doc_root, &st) != 0 || !S_ISDIR(st.st_mode)) {
        (void)fprintf(stderr, "%s is not a directory\n", doc_root);
    } else if (install_signal_handlers() != 0) {
        perror("sigaction");
    } else {
        ServerConfig config = { .port = port, .doc_root = doc_root };
        if (server_run(&config, &g_stop_requested) == 0) {
            exit_code = EXIT_SUCCESS;
        }
    }

    free(doc_root);
    return exit_code;
}
