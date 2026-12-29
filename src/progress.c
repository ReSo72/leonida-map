/* User progress is independent of the game and the HTTP transport. */
#include "progress.h"
#include "mark_keys.h"

#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define LEGACY_FILE MAP_DIRECTORY "/marks.bin"
#define MARK_FILE MAP_DIRECTORY "/marks-v2.txt"
#define NOTE_FILE MAP_DIRECTORY "/notes.json"

/* Return 0 only for a missing file. A short read must never look like first use. */
static int read_data(const char *path, size_t limit, char **out, size_t *size)
{
	int fd = open(path, O_RDONLY);
	*out = NULL;
	*size = 0;
	if (fd < 0) return errno == ENOENT ? 0 : -1;
	struct stat st;
	if (fstat(fd, &st) || !S_ISREG(st.st_mode) || st.st_size < 0 || (uint64_t)st.st_size > limit) {
		close(fd);
		return -1;
	}
	const size_t n = (size_t)st.st_size;
	char *data = malloc(n + 1);
	if (!data) {
		close(fd);
		return -1;
	}
	size_t got = 0;
	while (got < n) {
		ssize_t k = read(fd, data + got, n - got);
		if (k < 0 && errno == EINTR) continue;
		if (k <= 0) break;
		got += (size_t)k;
	}
	close(fd);
	if (got != n) {
		free(data);
		return -1;
	}
	data[n] = 0;
	*out = data;
	*size = n;
	return 1;
}

/* Serialize writes to a given path before calling this. */
static int replace_file(const char *path, const char *tmp, const char *data, size_t n)
{
	const int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0666);
	if (fd < 0) return 0;
	size_t pos = 0;
	while (pos < n) {
		ssize_t k = write(fd, data + pos, n - pos);
		if (k < 0 && errno == EINTR) continue;
		if (k <= 0) break;
		pos += (size_t)k;
	}
	if (close(fd) || pos != n || rename(tmp, path)) {
		unlink(tmp);
		return 0;
	}
	return 1;
}

/* On disk each row is a 16-character key, space, one digit and LF. The wire
 * format stays one digit per current catalogue entry. Removed keys are kept. */
static const char magic[] = "LMARK2\n";
static const char trailer[] = "END\n";
enum { HEADER = sizeof magic - 1, FOOTER = sizeof trailer - 1, ROW_BYTES = 19,
       VALUE_AT = 17, FILE_LIMIT = 1024 * 1024 };
static int marks_fd = -1;
static char flags[MARK_N];
static off_t offsets[MARK_N];
static pthread_mutex_t marks_lock = PTHREAD_MUTEX_INITIALIZER;

static int index_marks(const char *data, size_t n)
{
	/* A torn file can end exactly on a row boundary. Require its end marker. */
	if (n < HEADER + ROW_BYTES + FOOTER || memcmp(data, magic, HEADER) ||
	    memcmp(data + n - FOOTER, trailer, FOOTER) || (n - HEADER - FOOTER) % ROW_BYTES) return 0;
	for (size_t pos = HEADER; pos < n - FOOTER; pos += ROW_BYTES) {
		const char *row = data + pos;
		const char digit = row[VALUE_AT];
		if (row[16] != ' ' || digit < '0' || digit > '3' || row[18] != '\n' ||
		    strspn(row, "0123456789abcdef") != 16) return 0;
		/* Normally the catalogue and the file have the very same order. */
		size_t i = (pos - HEADER) / ROW_BYTES;
		if (i >= MARK_N || memcmp(mark_keys[i], row, 16))
			for (i = 0; i < MARK_N && memcmp(mark_keys[i], row, 16); i++) {}
		if (i == MARK_N) continue;
		if (offsets[i]) return 0;
		flags[i] = digit;
		offsets[i] = (off_t)(pos + VALUE_AT);
	}
	return 1;
}

static int load_legacy(void)
{
	char *old;
	size_t n;
	const int status = read_data(LEGACY_FILE, MARK_N, &old, &n);
	if (status <= 0) return status == 0;
	/* A truncated file still has a known prefix. Keep the original untouched. */
	const int ok = !n || (LEGACY_ORDER && strspn(old, "0123") == n);
	if (ok) memcpy(flags, old, n);
	free(old);
	return ok;
}

int progress_open(void)
{
	if (mkdir(MAP_DIRECTORY, 0777) && errno != EEXIST) return 0;
	memset(flags, '0', sizeof flags);
	memset(offsets, 0, sizeof offsets);
	char *data;
	size_t n;
	const int status = read_data(MARK_FILE, FILE_LIMIT, &data, &n);
	if (status < 0 || !(status ? index_marks(data, n) : load_legacy())) {
		free(data);
		return 0;
	}
	size_t total = n ? n : HEADER + FOOTER;
	for (int i = 0; i < MARK_N; i++) if (!offsets[i]) total += ROW_BYTES;
	if (total > n) {
		char *buf = total <= FILE_LIMIT ? realloc(data, total) : NULL;
		if (!buf) {
			free(data);
			return 0;
		}
		data = buf;
		if (n) n -= FOOTER;
		else {
			memcpy(data, magic, HEADER);
			n = HEADER;
		}
		for (int i = 0; i < MARK_N; i++) {
			if (offsets[i]) continue;
			memcpy(data + n, mark_keys[i], 16);
			data[n + 16] = ' ';
			data[n + VALUE_AT] = flags[i];
			data[n + 18] = '\n';
			offsets[i] = (off_t)(n + VALUE_AT);
			n += ROW_BYTES;
		}
		memcpy(data + n, trailer, FOOTER);
		if (!replace_file(MARK_FILE, MARK_FILE ".new", data, n + FOOTER)) {
			free(data);
			return 0;
		}
	}
	free(data);
	marks_fd = open(MARK_FILE, O_RDWR);
	return marks_fd >= 0;
}

int marks_get(char out[MARK_N])
{
	if (marks_fd < 0) return 0;
	pthread_mutex_lock(&marks_lock);
	memcpy(out, flags, MARK_N);
	pthread_mutex_unlock(&marks_lock);
	return 1;
}

int marks_set(int index, int bit, int enabled)
{
	if (marks_fd < 0 || index < 0 || index >= MARK_N || (bit != 1 && bit != 2) ||
	    (enabled != 0 && enabled != 1)) return -1;
	pthread_mutex_lock(&marks_lock);
	const int previous = flags[index] - '0';
	const int next = enabled ? previous | bit : previous & ~bit;
	const char digit = (char)('0' + next);
	const int ok = next == previous || pwrite(marks_fd, &digit, 1, offsets[index]) == 1;
	if (ok) flags[index] = digit;
	pthread_mutex_unlock(&marks_lock);
	return ok ? next : -1;
}

static pthread_mutex_t notes_lock = PTHREAD_MUTEX_INITIALIZER;

/* Content fingerprint for optimistic concurrency, also valid across restarts. */
static uint64_t revision_of(const char *data, size_t n)
{
	uint64_t hash = UINT64_C(14695981039346656037);
	for (size_t i = 0; i < n; i++)
		hash = (hash ^ (unsigned char)data[i]) * UINT64_C(1099511628211);
	return hash;
}

/* Preserve the exact bytes of existing files, including a final newline.
 * The browser parses JSON and validates every row before submitting edits. */
static int object_envelope(const char *data, size_t n)
{
	if (n > NOTES_MAX || memchr(data, 0, n)) return 0;
	size_t begin = 0;
	while (begin < n && strchr(" \t\r\n", data[begin])) begin++;
	while (n > begin && strchr(" \t\r\n", data[n - 1])) n--;
	return n - begin >= 2 && data[begin] == '{' && data[n - 1] == '}';
}

char *notes_get(size_t *size, uint64_t *revision)
{
	char *data;
	int status = read_data(NOTE_FILE, NOTES_MAX, &data, size);
	if (status < 0) return NULL;
	if (!status) {
		data = strdup("{}");
		if (!data) return NULL;
		*size = 2;
	}
	if (!object_envelope(data, *size)) {
		free(data);
		return NULL;
	}
	*revision = revision_of(data, *size);
	return data;
}

enum save_result notes_put(const char *data, size_t size, uint64_t expected, uint64_t *revision)
{
	if (!object_envelope(data, size)) return SAVE_ERROR;
	enum save_result result = SAVE_ERROR;
	pthread_mutex_lock(&notes_lock);
	size_t n;
	char *current = notes_get(&n, revision);
	if (current) {
		if (*revision != expected) result = SAVE_CONFLICT;
		else if (replace_file(NOTE_FILE, NOTE_FILE ".new", data, size)) {
			*revision = revision_of(data, size);
			result = SAVE_OK;
		}
		free(current);
	}
	pthread_mutex_unlock(&notes_lock);
	return result;
}
