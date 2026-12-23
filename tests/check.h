#ifndef TINYHTTP_TESTS_CHECK_H
#define TINYHTTP_TESTS_CHECK_H

#include <stdio.h>
#include <stdlib.h>

/* Like assert(), but never compiled out by NDEBUG in Release builds. */
#define CHECK(cond)                                                                                \
    do {                                                                                           \
        if (!(cond)) {                                                                             \
            (void)fprintf(stderr, "%s:%d: CHECK failed: %s\n", __FILE__, __LINE__, #cond);         \
            abort();                                                                               \
        }                                                                                          \
    } while (0)

#endif /* TINYHTTP_TESTS_CHECK_H */
