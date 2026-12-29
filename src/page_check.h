#pragma once

#include "catalogue.h"
#include <stddef.h>
#include <string.h>

/* An override must match the storage protocol and the compiled spot order.
 * Neither the embedded page nor the bytes read from disk need a trailing NUL. */
static inline long page_version(const char *p, size_t n)
{
	static const char prefix[] = "<!doctype html><!--leonida-page ";
	static const char suffix[] = "--><!--leonida-progress 2 " CATALOGUE_ID "-->";
	size_t at = sizeof prefix - 1;
	if (n <= at || memcmp(p, prefix, at)) return 0;
	long version = 0;
	while (at < n && p[at] >= '0' && p[at] <= '9' && version < 100000000000L)
		version = version * 10 + p[at++] - '0';
	if (n - at < sizeof suffix - 1 || memcmp(p + at, suffix, sizeof suffix - 1)) return 0;
	while (n && (p[n - 1] == '\n' || p[n - 1] == '\r' || p[n - 1] == ' ')) n--;
	return n >= 7 && !memcmp(p + n - 7, "</html>", 7) ? version : 0;
}
