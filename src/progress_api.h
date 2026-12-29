#pragma once

#include "http_io.h"

/* Returns one after answering a progress request, zero for other paths. */
int progress_request(int fd, const struct http_head *head);
