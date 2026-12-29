/* Single request per client. A peer may keep its end open after a complete reply. */
#include "http_io.h"

#include <ctype.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>

static ssize_t receive(int fd, char *out, size_t n)
{
	ssize_t got;
	do got = recv(fd, out, n, 0); while (got < 0 && errno == EINTR);
	return got;
}

int http_read_head(int fd, struct http_head *head)
{
	char *s = head->text;
	size_t count = 0;
	while (count < sizeof head->text - 1) {
		ssize_t got = receive(fd, s + count, sizeof head->text - 1 - count);
		if (got <= 0) return 0;
		count += (size_t)got;
		s[count] = 0;
		char *end = strstr(s, "\r\n\r\n");
		if (!end) continue;
		end[2] = 0;
		head->body_start = (size_t)(end + 4 - s);
		head->early = count - head->body_start;
		return 1;
	}
	return 0;
}

const char *http_field(const struct http_head *head, const char *name)
{
	const size_t length = strlen(name);
	const char *line = head->text;
	while ((line = strstr(line, "\r\n"))) {
		line += 2;
		if (strncasecmp(line, name, length) || line[length] != ':') continue;
		line += length + 1;
		while (*line == ' ' || *line == '\t') line++;
		return line;
	}
	return NULL;
}

int http_accept_request(int fd, const struct http_head *head)
{
	const char *host = http_field(head, "Host");
	if (!host || !*host || *host == '\r') {
		answer(fd, "400 Bad Request", 0, "No host.");
		return 0;
	}
	for (; *host && *host != '\r'; host++) {
		if (isdigit((unsigned char)*host) || *host == '.' || *host == ':') continue;
		answer(fd, "403 Forbidden", 0, "Use the PS5's IP address.");
		return 0;
	}
	if (!strncmp(head->text, "POST /", 6)) {
		const char *client = http_field(head, "X-Leonida");
		if (!client || strncmp(client, "1\r\n", 3)) {
			answer(fd, "403 Forbidden", 0, "Refused.");
			return 0;
		}
	}
	return 1;
}

char *http_body(int fd, const struct http_head *head, size_t limit, size_t *size)
{
	const char *length = http_field(head, "Content-Length");
	if (!length || *length < '0' || *length > '9') return NULL;
	char *end;
	const unsigned long n = strtoul(length, &end, 10);
	while (*end == ' ' || *end == '\t') end++;
	if (strncmp(end, "\r\n", 2) || n > limit || head->early > n) return NULL;
	char *body = malloc(n + 1);
	if (!body) return NULL;
	size_t used = head->early;
	memcpy(body, head->text + head->body_start, used);
	while (used < n) {
		ssize_t k = receive(fd, body + used, n - used);
		if (k <= 0) {
			free(body);
			return NULL;
		}
		used += (size_t)k;
	}
	body[n] = 0;
	*size = n;
	return body;
}

int send_all(int fd, const char *data, size_t n)
{
	while (n) {
		const ssize_t k = send(fd, data, n, 0);
		if (k < 0 && errno == EINTR) continue;
		if (k <= 0) return 0;
		data += k;
		n -= (size_t)k;
	}
	return 1;
}

static void respond(int fd, const char *code, const char *type, const char *cache,
                    const char *extra, const char *body, size_t n)
{
	char h[384];
	int k = snprintf(h, sizeof h, "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nCache-Control: %s\r\n"
	                 "%sX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n",
	                 code, type, n, cache, extra);
	if (k > 0 && (size_t)k < sizeof h && send_all(fd, h, (size_t)k)) send_all(fd, body, n);
}

void reply_as(int fd, const char *code, const char *type, const char *cache, const char *body, size_t n)
{
	respond(fd, code, type, cache, "", body, n);
}

void reply(int fd, const char *code, const char *type, const char *body, size_t n)
{
	reply_as(fd, code, type, "no-store", body, n);
}

void reply_tagged(int fd, const char *body, size_t n, const char *tag)
{
	char field[48];
	snprintf(field, sizeof field, "ETag: \"%s\"\r\n", tag);
	respond(fd, "200 OK", "application/json", "no-store", field, body, n);
}

void answer(int fd, const char *code, int ok, const char *message)
{
	char b[512];
	size_t n = (size_t)snprintf(b, sizeof b, "{\"ok\":%s,\"msg\":\"", ok ? "true" : "false");
	for (const char *p = message; *p; p++) {
		if (n + 4 > sizeof b) {
			static const char error[] = "{\"ok\":false,\"msg\":\"Message too long.\"}";
			return reply(fd, "500 Internal Server Error", "application/json", error, sizeof error - 1);
		}
		if (*p == '"' || *p == '\\') b[n++] = '\\';
		b[n++] = (unsigned char)*p < 0x20 ? ' ' : *p;
	}
	b[n++] = '"';
	b[n++] = '}';
	reply(fd, code, "application/json", b, n);
}
