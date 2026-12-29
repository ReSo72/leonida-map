#pragma once

#include <stddef.h>

#define HTTP_HEAD_SIZE 4096

/* A successful read terminates the headers and retains any bytes of the
 * body already received. Header values end at CRLF. The caller frees bodies. */
struct http_head {
	char text[HTTP_HEAD_SIZE];
	size_t body_start, early;
};
int http_read_head(int fd, struct http_head *head);
int http_accept_request(int fd, const struct http_head *head);
const char *http_field(const struct http_head *head, const char *name);
char *http_body(int fd, const struct http_head *head, size_t limit, size_t *size);
int send_all(int fd, const char *data, size_t size);
void reply_as(int fd, const char *code, const char *type, const char *cache, const char *body, size_t n);
void reply(int fd, const char *code, const char *type, const char *body, size_t n);
void reply_tagged(int fd, const char *body, size_t n, const char *tag);
void answer(int fd, const char *code, int ok, const char *message);
