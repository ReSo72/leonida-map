/* Test the production request path with local sockets and an isolated directory. */
#include "http_io.h"
#include "page_check.h"
#include "progress_api.h"
#include <stdlib.h>
#include <string.h>

long check_page(const char *p, size_t size)
{
	return page_version(p, size);
}

/* Only the page, font and synthetic game endpoints are fixture-specific. */
void handle_test_page(int fd, const char *page, size_t n, const char *font, size_t font_size)
{
	static const char state[] = "{\"need\":\"\",\"pos\":[-1900,600,20,0.2],\"tiles\":false,\"trainer\":false}";
	static const char live[] = "{\"shown\":0,\"text\":\"\",\"marks\":[]}";
	struct http_head head;
	if (!http_read_head(fd, &head) || !http_accept_request(fd, &head)) return;
	if (progress_request(fd, &head)) return;
	if (page && !strncmp(head.text, "GET / ", 6))
		return reply(fd, "200 OK", "text/html; charset=utf-8", page, n);
	if (font && !strncmp(head.text, "GET /font.woff2 ", 16))
		return reply(fd, "200 OK", "font/woff2", font, font_size);
	if (!strncmp(head.text, "GET /state ", 11))
		return reply(fd, "200 OK", "application/json", state, sizeof state - 1);
	if (!strncmp(head.text, "GET /live ", 10))
		return reply(fd, "200 OK", "application/json", live, sizeof live - 1);
	answer(fd, "404 Not Found", 0, "Not found.");
}

void handle_progress(int fd)
{
	handle_test_page(fd, NULL, 0, NULL, 0);
}

size_t read_message(int fd)
{
	struct http_head head;
	if (!http_read_head(fd, &head)) return 0;
	size_t size = 0;
	char *body = http_body(fd, &head, 32768, &size);
	free(body);
	return size;
}
