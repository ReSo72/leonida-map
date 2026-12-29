#include "progress_api.h"
#include "progress.h"

#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void send_notes(int fd, const char *data, size_t n, uint64_t revision)
{
	char tag[17];
	snprintf(tag, sizeof tag, "%016" PRIx64, revision);
	reply_tagged(fd, data, n, tag);
}

static void post_notes(int fd, const struct http_head *head)
{
	const char *match = http_field(head, "If-Match");
	if (!match || *match != '"' || strspn(match + 1, "0123456789abcdef") != 16 ||
	    strncmp(match + 17, "\"\r\n", 3))
		return answer(fd, "428 Precondition Required", 0, "Reload the map before saving.");
	const uint64_t expected = strtoull(match + 1, NULL, 16);
	size_t n;
	char *data = http_body(fd, head, NOTES_MAX, &n);
	if (!data) return answer(fd, "400 Bad Request", 0, "Could not read the notes.");
	uint64_t revision;
	const enum save_result result = notes_put(data, n, expected, &revision);
	free(data);
	if (result == SAVE_CONFLICT) return answer(fd, "412 Precondition Failed", 0, "Notes have changed.");
	if (result == SAVE_ERROR) return answer(fd, "500 Internal Server Error", 0, "Could not save.");
	static const char saved[] = "{\"ok\":true}";
	send_notes(fd, saved, sizeof saved - 1, revision);
}

static void post_mark(int fd, const char *request)
{
	int index, bit, enabled, end = 0;
	if (sscanf(request, "POST /mark?n=%d&bit=%d&v=%d&c=" CATALOGUE_ID "%n", &index, &bit, &enabled, &end) != 3 ||
	    !end || request[end] != ' ' || index < 0 || index >= MARK_N ||
	    (bit != 1 && bit != 2) || (enabled != 0 && enabled != 1))
		return answer(fd, "400 Bad Request", 0, "Reload the map before saving.");
	const int value = marks_set(index, bit, enabled);
	if (value < 0) return answer(fd, "500 Internal Server Error", 0, "Could not save.");
	char b[32];
	const int n = snprintf(b, sizeof b, "{\"ok\":true,\"value\":%d}", value);
	reply(fd, "200 OK", "application/json", b, (size_t)n);
}

int progress_request(int fd, const struct http_head *head)
{
	const char *q = head->text;
	if (!strncmp(q, "GET /marks ", 11)) {
		char values[MARK_N];
		if (marks_get(values)) reply(fd, "200 OK", "text/plain", values, sizeof values);
		else answer(fd, "500 Internal Server Error", 0, "Could not load progress.");
	} else if (!strncmp(q, "GET /notes ", 11)) {
		size_t n;
		uint64_t revision;
		char *data = notes_get(&n, &revision);
		if (data) send_notes(fd, data, n, revision);
		else answer(fd, "500 Internal Server Error", 0, "Could not load progress.");
		free(data);
	} else if (!strncmp(q, "POST /notes ", 12)) {
		post_notes(fd, head);
	} else if (!strncmp(q, "POST /mark?", 11)) {
		post_mark(fd, q);
	} else return 0;
	return 1;
}
