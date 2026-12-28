#include "menu_api.h"

#include <arpa/inet.h>
#include <netinet/in.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <unistd.h>

#define HEAD_MAX 2048
#define BODY_MAX 0x400000u /* a page has up to 512 KB, a picture a little more */

static int send_text(int s, const char *p, size_t n)
{
	while (n) {
		const ssize_t k = send(s, p, n, 0);
		if (k <= 0) return 0;
		p += k, n -= (size_t)k;
	}
	return 1;
}

static int read_answer(int s, struct menu_answer *a)
{
	char head[HEAD_MAX + 1], *end = NULL, *at;
	size_t have = 0;
	ssize_t k;
	while (!end) {
		if (have == HEAD_MAX || (k = recv(s, head + have, HEAD_MAX - have, 0)) <= 0) return 0;
		have += (size_t)k, head[have] = 0;
		end = strstr(head, "\r\n\r\n");
	}
	*end = 0;
	const size_t early = have - (size_t)(end + 4 - head); /* the start of the body */
	if (sscanf(head, "HTTP/1.%*d %d", &a->status) != 1 || !(at = strcasestr(head, "\r\nContent-Length:"))) return 0;
	a->n = strtoul(at + 17, NULL, 10);
	if (a->n > BODY_MAX || early > a->n) return 0;
	if (!(at = strcasestr(head, "\r\nContent-Type:")) || sscanf(at + 15, " %31[a-z/.+-]", a->type) != 1) strcpy(a->type, "application/json");
	if (!(a->body = malloc(a->n + 1))) return 0;
	memcpy(a->body, end + 4, early);
	for (have = early; have < a->n; have += (size_t)k)
		if ((k = recv(s, a->body + have, a->n - have, 0)) <= 0) return free(a->body), a->body = NULL, 0;
	a->body[a->n] = 0;
	return 1;
}

enum menu_reach menu_api(const char *method, const char *target, const char *json, int seconds, struct menu_answer *a)
{
	char head[640];
	struct sockaddr_in to = {0};
	struct timeval t = {seconds, 0};
	const size_t size = json ? strlen(json) : 0;
	const int k = snprintf(head, sizeof head, "%s %s HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nContent-Type: application/json\r\nContent-Length: %zu\r\n\r\n",
	                       method, target, MENU_API_PORT, size);
	memset(a, 0, sizeof *a);
	if (k <= 0 || (size_t)k >= sizeof head) return MENU_SILENT;
	const int s = socket(AF_INET, SOCK_STREAM, 0);
	if (s < 0) return MENU_SILENT;
	to.sin_family = AF_INET, to.sin_port = htons(MENU_API_PORT), to.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
	setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
	enum menu_reach reach = MENU_CLOSED;
	if (!connect(s, (struct sockaddr *)&to, sizeof to))
		reach = send_text(s, head, (size_t)k) && send_text(s, json ? json : "", size) && read_answer(s, a) ? MENU_ANSWERED : MENU_SILENT;
	close(s);
	return reach;
}

int menu_text(const char *json, const char *name, char *out, size_t cap)
{
	char field[48];
	size_t n = 0;
	*out = 0;
	snprintf(field, sizeof field, "\"%s\":\"", name);
	const char *p = strstr(json, field);
	if (!p) return 0;
	for (p += strlen(field); *p && *p != '"' && n + 1 < cap; p++) {
		if (*p == '\\' && !*++p) break;
		out[n++] = *p;
	}
	out[n] = 0;
	return 1;
}
