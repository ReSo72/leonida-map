#pragma once

#include <stddef.h>
#include <stdint.h>

#include "catalogue.h"

#ifndef MAP_DIRECTORY
#define MAP_DIRECTORY "/data/leonida-web"
#endif

/* Called once before serving requests. An unreadable file disables mark writes. */
int progress_open(void);
int marks_get(char out[MARK_N]);
/* Returns both flags after applying one change, or -1 on failure. */
int marks_set(int index, int bit, int enabled);

/* The caller owns the returned snapshot. A missing file is an empty object. */
char *notes_get(size_t *size, uint64_t *revision);
enum save_result { SAVE_ERROR, SAVE_CONFLICT, SAVE_OK };
enum save_result notes_put(const char *data, size_t size, uint64_t expected, uint64_t *revision);
