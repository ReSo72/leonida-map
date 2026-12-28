/* The HTTP API of OpenLeonidaMenu, which its player switches on: base/docs/HTTP_API.md in its repository. */
#pragma once

#include <stddef.h>

#define MENU_API_PORT 8114

struct menu_answer {
	int status; /* as in HTTP */
	char type[32];
	char *body; /* to free, with a 0 after its n bytes */
	size_t n;
};
enum menu_reach { MENU_CLOSED, MENU_SILENT, MENU_ANSWERED };

/* `json` is what to send, or NULL. Only MENU_ANSWERED fills *a. */
enum menu_reach menu_api(const char *method, const char *target, const char *json, int seconds, struct menu_answer *a);

/* A text field of a JSON object, cut to `cap`. Returns 0 when it is not there. */
int menu_text(const char *json, const char *name, char *out, size_t cap);
