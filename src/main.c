/* leonida-map: a browser map and trainer for GTA VI (01.002.001 and 01.003.001) on the PS5.
 *
 * Serves one page on port 8113. It never attaches to the game. It reads the game's memory through the kernel, and leaves
 * what the player asks for to the menu that runs in the game: OpenLeonidaMenu takes requests from a file, and
 * OpenLeonidaLoader from a few of its variables. For the local network only. */
#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdatomic.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/sysctl.h>
#include <sys/time.h>
#include <sys/types.h>
#include <sys/user.h>
#include <time.h>
#include <unistd.h>

#include <ps5/kernel.h>
#include <ps5/klog.h>
#include <ps5/mdbg.h>

#include "offsets.h"
#include "spots.h"

#define PORT 8113
/* Where things are in the game, for each version of it. Those of 01.003.001 are from OpenLeonidaMenu's files, or as far
 * from them as before. The data itself looks the same in both. */
struct places {
	const char *version;
	uint32_t ped, characters, clock; /* the characters' records have 0x530 bytes each; hour, minute, second */
	uint32_t player, player_room; /* a stride, at +0xc a table and at +0x1c a pool, that lead from a ped's handle to its
	                                 player record; the room is how much further on they may be */
	uint32_t acquire_slot, acquire_fn; /* the slot holds the function, or a menu's hook */
	uint32_t blip_pool, blip_waypoint, blip_objective, text_pool;
	uint32_t text_manager; /* 0 when not known */
};
static const struct places versions[] = {
	{"01.002.001", 0xe0dbcb0, 0xe0dbca8, 0xe0ec6e0, 0xe0ece4c, 0, 0xa6caff0, 0x1b53b30, 0xeb69488, 0xb392958, 0xb393110, 0xeb6b238, 0xc71fce0},
	{"01.003.001", 0xdff8000, 0xdff7ff8, 0xe008a30, 0xe00919c, 0xe0, 0xa626ec0, 0x1d4fbf0, 0xea85b98, 0xb2ec338, 0xb2ecad0, 0xea87968, 0},
};
#define VERSIONS (int)(sizeof versions / sizeof *versions)
static const struct places *_Atomic in_game = versions; /* set by find_world() */
#define AT(place) (in_game->place - 0x400000ul)
#define CTRL 0x9200000000ul
#define CTRL_MAGIC 0x324c4e454d534242ul
#define SCRATCH_ROW 1549
#define ROW 32
/* OpenLeonidaMenu: its loader holds a lock and takes requests from a file */
#define OL_MENU 1ul /* in place of the image of OpenLeonidaLoader's menu */
#define OL_LOCK "/data/openleonida/loader.lock"
#define OL_REQUEST "/data/openleonida/request"
#define OL_REPLY "/data/openleonida/reply"
#define OL_REPLY_MAX 0x8000
#define OL_PORT 8114 /* newer ones take the same lines over HTTP */
#define OL_SLOT "/data/pldmgr/payloads/local/openleonidamenu"
#define TILES "/data/leonida-web/tiles.bin"
#define LEVELS 7
/* the game's own map markers; offsets as in OpenLeonidaLoader's objective_pos() */
#define BLIP_SIZE 0x150
/* the objective line at the bottom of the screen: char[512] at +0x130, on screen at +0x535 */
#define TEXT_AT 0x130
#define TEXT_SHOWN 0x535
#define BLIP_MAX 4096
#define LIVE_MAX 500
/* the game's loaded text files: a pool of files, each a hash table from label to text */
#define FILE_MAX 256
#define NAME_LEN 96
#define NAMES 1024
#define TEXT_LEN 1024
#define MARKS "/data/leonida-web/marks.bin" /* a digit for each place, then each secret: 1 starred, 2 found */
#define PICS "/data/leonida-web/pics" /* pictures of the game that the page asked for, one file each */
#define PIC_MAX 0x100000u /* the largest is 512 x 256: 128 KB */
#define NOTES "/data/leonida-web/notes.json" /* pins and missions seen, written by the page */
#define NOTES_MAX 32768
#define PAGE "/data/leonida-web/page.html" /* a newer page than the built-in one, so a new look needs no restart */
#define PAGE_MAX 2000000
#define MARK_N (1550 + 566)
#define MAX_CONN 24
#define TILE_MAX 400000u

extern const char page_start[], page_end[], font_start[], font_end[];
static pthread_mutex_t game_lock = PTHREAD_MUTEX_INITIALIZER;
static atomic_int conns;
static int tiles_fd = -1, marks_fd = -1;
static pthread_mutex_t marks_lock = PTHREAD_MUTEX_INITIALIZER;
static char marks[MARK_N];
static uint32_t level[LEVELS][5]; /* y0, y1, x0, x1, first slot */

/* The SDK sends all kernel access through one pipe without a lock: two threads at once hang it, or worse.
 * Nothing else in this file may call a kernel_ function. */
static pthread_mutex_t kernel_lock = PTHREAD_MUTEX_INITIALIZER;
/* Reads only through the system's debugger call, which refuses a bad address. kernel_proc_copyout() falls back to raw
 * physical memory when that call fails, and such a read has crashed the console. The call can also say 0 for a short
 * copy: the last byte is set to a mark first, and to its opposite if the mark is still there. */
static int read_locked(int pid, uint64_t at, uint8_t *out, size_t n)
{
	for (int i = 0; i < 2; i++) {
		const uint8_t mark = i ? 0x5a : 0xa5;
		out[n - 1] = mark;
		if (mdbg_copyout(pid, (intptr_t)at, out, n)) return -1;
		if (out[n - 1] != mark) return 0;
	}
	return -1;
}
static int rd(int pid, uint64_t at, void *out, size_t n)
{
	pthread_mutex_lock(&kernel_lock);
	const int e = read_locked(pid, at, out, n);
	pthread_mutex_unlock(&kernel_lock);
	return e;
}
/* The raw way only if the system refuses the write and the same bytes could be read a moment before. */
static int wr(int pid, uint64_t at, const void *in, size_t n)
{
	uint8_t back[64];
	if (n > sizeof back) return -1;
	pthread_mutex_lock(&kernel_lock);
	int e = read_locked(pid, at, back, n);
	if (!e) {
		if (mdbg_copyin(pid, in, (intptr_t)at, n)) e = kernel_proc_copyin(pid, in, (intptr_t)at, n);
	}
	pthread_mutex_unlock(&kernel_lock);
	return e;
}
/* the game's base stays the same while it runs, so the kernel's list is walked once per process */
static intptr_t game_base(int pid)
{
	static int known;
	static intptr_t base;
	static time_t asked;
	const time_t now = time(NULL);
	pthread_mutex_lock(&kernel_lock);
	if (pid != known || (base <= 0 && now - asked >= 3)) {
		known = pid, asked = now;
		base = kernel_dynlib_mapbase_addr(pid, 0);
	}
	const intptr_t b = base;
	pthread_mutex_unlock(&kernel_lock);
	return b;
}

static int find_game(void)
{
	int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PROC, 0}, pid = -1;
	size_t len = 0;
	if (sysctl(mib, 4, NULL, &len, NULL, 0) || !len) return -1;
	len += len / 4;
	uint8_t *buf = malloc(len);
	if (buf && !sysctl(mib, 4, buf, &len, NULL, 0))
		for (size_t o = 0; o + sizeof(struct kinfo_proc) <= len;) {
			struct kinfo_proc *k = (struct kinfo_proc *)(buf + o);
			if (k->ki_structsize < (int)sizeof(*k)) break;
			if (!strcmp(k->ki_comm, "eboot.bin")) pid = k->ki_pid;
			o += k->ki_structsize;
		}
	free(buf);
	return pid;
}

/* Its loader keeps the lock for as long as it runs. Asked for at most once a second, and given back at once. */
static int ol_running(void)
{
	static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
	static time_t asked;
	static int held;
	const time_t now = time(NULL);
	pthread_mutex_lock(&lock);
	if (now != asked) {
		const int f = open(OL_LOCK, O_RDONLY);
		asked = now;
		held = f >= 0 && flock(f, LOCK_SH | LOCK_NB) && errno == EWOULDBLOCK;
		if (f >= 0) close(f);
	}
	const int k = held;
	pthread_mutex_unlock(&lock);
	return k;
}

/* GTA VI in the world, in a version that is known: its base, else 0 */
static uint64_t find_world(int pid, float p[4]);

/* The menu's image in the game, or 0 with what is missing. Checked before every write: the game may have restarted. */
static uint64_t find_menu(int *pid, const char **need, float p[4], int *has_pos)
{
	uint64_t magic = 0, image = 0;
	uint8_t sig[ROW];
	*has_pos = 0;
	*need = "game";
	if ((*pid = find_game()) <= 0) return 0;
	*has_pos = find_world(*pid, p) != 0;
	*need = *has_pos ? "menu" : "world";
	if (*has_pos && ol_running()) return *need = "", OL_MENU;
	if (rd(*pid, CTRL, &magic, 8) || magic != CTRL_MAGIC || rd(*pid, CTRL + 0x20, &image, 8) || !image) return 0;
	*need = "version";
	if (rd(*pid, image + SYM_kPlaces, sig, ROW) || memcmp(sig, kPlacesSig, ROW)) return 0;
	*need = *has_pos ? "" : "world";
	return *has_pos ? image : 0;
}

static char *read_file(const char *path, size_t max, size_t *n);
int sceKernelGetAppInfo(pid_t pid, void *info);
/* Asked for in the console's own file about the game that runs. */
static int installed_version(int pid, char out[16])
{
	uint8_t info[0x80] = {0};
	char path[64], *k;
	const char *title = NULL;
	size_t n;
	*out = 0;
	if (sceKernelGetAppInfo(pid, info)) return 0;
	for (int i = 0; i < 2 && !title; i++) {
		static const char titles[2][10] = {"PPSA38500", "PPSA01547"};
		for (size_t o = 0; o + 9 <= sizeof info && !title; o++)
			if (!memcmp(info + o, titles[i], 9)) title = titles[i];
	}
	if (!title) return 0;
	snprintf(path, sizeof path, "/system_data/priv/appmeta/%s/param.json", title);
	char *b = read_file(path, 1 << 20, &n);
	if (b && (k = strstr(b, "\"contentVersion\""))) sscanf(k + 16, " : \"%15[0-9.]\"", out);
	free(b);
	return *out != 0;
}
/* Which version runs. The slot tells, and once a menu has taken it, the version that is installed. */
static int find_version(int pid, uint64_t base)
{
	static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
	static int known_pid;
	static time_t asked;
	const time_t now = time(NULL);
	char name[16];
	pthread_mutex_lock(&lock);
	int ok = pid == known_pid;
	if (!ok && now != asked) {
		asked = now;
		for (int i = 0; i < VERSIONS && !ok; i++) {
			uint64_t fn = 0;
			if (!rd(pid, base + versions[i].acquire_slot - 0x400000ul, &fn, 8) && fn == base + versions[i].acquire_fn - 0x400000ul) in_game = &versions[i], ok = 1;
		}
		if (!ok) { /* some code that is only there in 01.002.001 */
			static const uint8_t known[16] = {0x8b, 0x0d, 0x62, 0x06, 0xbd, 0x09, 0x85, 0xc9, 0x0f, 0x84, 0xe4, 0x00, 0x00, 0x00, 0x55, 0x41};
			uint8_t code[16];
			if (!rd(pid, base + 0x33555f0ul - 0x400000ul, code, 16) && !memcmp(code, known, 16)) in_game = versions, ok = 1;
		}
		if (!ok && installed_version(pid, name))
			for (int i = 0; i < VERSIONS && !ok; i++)
				if (!strcmp(name, versions[i].version)) in_game = &versions[i], ok = 1;
		if (ok) known_pid = pid, klog_printf("[leonida-web] game version %s\n", in_game->version);
	}
	pthread_mutex_unlock(&lock);
	return ok;
}

static uint64_t find_world(int pid, float p[4])
{
	const intptr_t base = game_base(pid);
	uint64_t ped = 0;
	float at[3], fwd[2];
	int16_t cell[2];
	if (base <= 0 || !find_version(pid, (uint64_t)base)) return 0;
	if (rd(pid, (uint64_t)base + AT(ped), &ped, 8) || !ped) return 0;
	if (rd(pid, ped + 0x70, at, 12) || rd(pid, ped + 0x7c, cell, 4) || rd(pid, ped + 0x50, fwd, 8)) return 0;
	p[0] = at[0] + cell[0] * 32.0f;
	p[1] = at[1] + cell[1] * 32.0f;
	p[2] = at[2];
	p[3] = atan2f(fwd[0], fwd[1]);
	for (int i = 0; i < 4; i++)
		if (!isfinite(p[i]) || fabsf(p[i]) > 100000.0f) return 0;
	return p[0] == 0.0f && p[1] == 0.0f ? 0 : (uint64_t)base;
}

/* The record belongs to the ped, or it is not the right one. */
static uint64_t player_at(int pid, uint64_t at, uint64_t ped, uint32_t handle)
{
	uint64_t table = 0, pool = 0, owner = 0, items[2];
	uint32_t stride = 0;
	uint16_t slot = 0xffff;
	if (rd(pid, at, &stride, 4) || !stride || stride > 0x1000 || rd(pid, at + 0xc, &table, 8) || rd(pid, at + 0x1c, &pool, 8) || !table || !pool) return 0;
	if (rd(pid, table + ((handle & 0x1ffff) * (uint64_t)stride + 0x4a) * 2, &slot, 2) || slot == 0xffff || rd(pid, pool + 0x4a0, items, 16) || !items[0]) return 0;
	const uint64_t player = items[0] + slot * items[1];
	return rd(pid, player + 8, &owner, 8) || (owner & ~0xful) != ped ? 0 : player;
}
/* The player's record, found the way the game's own function at 0x1a37050 does, or 0 */
static uint64_t find_player(int pid, uint64_t base)
{
	static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
	static int known_pid;
	static uint32_t further;
	static time_t asked;
	const time_t now = time(NULL);
	uint64_t ped = 0, player = 0;
	uint32_t handle = 0;
	if (rd(pid, base + AT(ped), &ped, 8) || !ped || rd(pid, ped + 0x9c, &handle, 4) || (handle & 0x3e0000) != 0x60000) return 0;
	pthread_mutex_lock(&lock);
	const uint32_t room = in_game->player_room;
	if (pid == known_pid || !room) player = player_at(pid, base + AT(player) + (room ? further : 0), ped, handle);
	else if (now - asked >= 3 || now < asked) {
		asked = now;
		for (uint32_t i = 0; i <= room && !player; i += 8)
			if ((player = player_at(pid, base + AT(player) + i, ped, handle))) known_pid = pid, further = i, klog_printf("[leonida-web] player record found at +0x%x\n", i);
	}
	pthread_mutex_unlock(&lock);
	return player;
}

/* One thing in the game's inventory. Its things are a tree: player > character > wallet > slot for cash > cash. */
struct item {
	uint64_t at, kids, count, parent, info;
	uint32_t n, kind;
};
static int get_item(int pid, uint64_t at, struct item *t)
{
	uint8_t b[0x48];
	if (!at || at >= 0x800000000000ul || rd(pid, at, b, sizeof b)) return -1;
	uint16_t n;
	t->at = at;
	memcpy(&t->kids, b + 8, 8), memcpy(&n, b + 0x10, 2), memcpy(&t->count, b + 0x18, 8);
	memcpy(&t->parent, b + 0x30, 8), memcpy(&t->info, b + 0x38, 8), memcpy(&t->kind, b + 0x40, 4);
	t->n = n;
	return 0;
}
/* 1 found, 0 not there, -1 can't be read. The place of a thing in its parent is a name in its info. */
static int get_kid(int pid, const struct item *in, uint32_t kind, uint32_t place, struct item *out)
{
	uint64_t kid[64];
	uint32_t name;
	if (!in->n) return 0;
	if (in->n > 64 || !in->kids || rd(pid, in->kids, kid, in->n * 8ul)) return -1;
	for (uint32_t i = 0; i < in->n; i++) {
		if (get_item(pid, kid[i], out) || out->parent != in->at) return -1;
		if (out->kind != kind) continue;
		if (!place) return 1;
		if (rd(pid, out->info + 8, &name, 4)) return -1;
		if (name == place) return 1;
	}
	return 0;
}
/* the top of the tree, out of the table with all things */
static uint64_t find_top(int pid, uint64_t base)
{
	uint8_t group[0x190];
	uint64_t list = 0, set = 0, inv = 0, things = 0, table = 0;
	uint32_t n = 0, id = 0, cap = 0;
	if (rd(pid, base + AT(characters), &list, 8) || !list || rd(pid, list + 0x14, &n, 4) || n > 24) return 0;
	for (uint32_t i = 0; i < n && !set; i++)
		if (!rd(pid, list + 0x20 + i * 0x530ul + 8, &id, 4) && (id & 0xef000000) == 0xc0000000 && rd(pid, list + 0x20 + i * 0x530ul + 0x518, &set, 8)) return 0;
	if (!set || rd(pid, set + 8, &inv, 8) || !inv || rd(pid, inv + 0x10, &things, 8) || !things) return 0;
	if (rd(pid, things + 0x60, &cap, 4) || !cap || cap > 512 || rd(pid, things + 0x68, &table, 8) || !table) return 0;
	for (uint32_t g = 0; g < cap; g++) {
		if (rd(pid, table + g * 0x190ul, group, sizeof group)) return 0;
		for (int j = 0; j < 16; j++) {
			struct item t;
			uint64_t at;
			memcpy(&at, group + 0x20 + j * 24, 8);
			if (group[j] < 0x80 && !get_item(pid, at, &t) && t.kind == 0xa1212100 && !t.parent) return at;
		}
	}
	return 0;
}
/* Dollars in the pocket of whoever is played now, or -1. The tree is walked down again each time, never remembered:
 * loading a save builds a new one. Only its top is kept, for half a minute at most. */
static int64_t read_cash(int pid, uint64_t base)
{
	static uint64_t top;
	static int top_pid;
	static time_t looked;
	uint64_t ped = 0, model = 0;
	uint32_t who = 0;
	struct item a, b;
	if (rd(pid, base + AT(ped), &ped, 8) || !ped || rd(pid, ped + 0x20, &model, 8) || !model || rd(pid, model + 0x21c, &who, 4)) return -1;
	who = who == 0xae2449ef ? 0xd07c7f8d /* Jason: slotid_character_1 */ : who == 0xe472b687 ? 0xdea71bfa /* Lucia: slotid_character_0 */ : 0;
	if (!who) return -1;
	const time_t now = time(NULL);
	if (pid != top_pid || now - looked >= 30 || now < looked || (!top && now - looked >= 3)) top = find_top(pid, base), top_pid = pid, looked = now;
	if (!top) return -1;
	if (get_item(pid, top, &a) || a.kind != 0xa1212100 || a.parent) return top = 0, -1;
	if (get_kid(pid, &a, who, 0, &b) != 1) return -1;
	if (get_kid(pid, &b, 0xc83ae766, 0x7b78a969 /* currency_container_wallet */, &a) != 1) return -1;
	if (get_kid(pid, &a, 0x58dd14da /* slotid_currency_cash_container */, 0, &b) != 1) return -1;
	const int has = get_kid(pid, &b, 0xf8248dc6, 0x7c407083 /* currency_cash */, &a);
	return has < 0 ? -1 : !has ? 0 : a.count <= 1000000000 ? (int64_t)a.count : -1;
}

/* What the game shows on screen: clock, wanted level and money. Anything that can't be read is left out. */
static size_t put_hud(int pid, uint64_t base, char *b, size_t n)
{
	uint32_t t[3];
	int32_t stars = 0;
	size_t k = 0;
	if (!rd(pid, base + AT(clock), t, 12) && t[0] < 24 && t[1] < 60 && t[2] < 60) k += (size_t)snprintf(b + k, n - k, ",\"time\":[%u,%u]", t[0], t[1]);
	const uint64_t player = find_player(pid, base);
	if (player && !rd(pid, player + 0x5efc, &stars, 4) && stars >= 0 && stars <= 6) k += (size_t)snprintf(b + k, n - k, ",\"stars\":%d", stars);
	static pthread_mutex_t cash_lock = PTHREAD_MUTEX_INITIALIZER;
	static int64_t cash = -1;
	static struct timespec cash_at;
	struct timespec now;
	clock_gettime(CLOCK_MONOTONIC, &now);
	pthread_mutex_lock(&cash_lock); /* several browsers share one read a second */
	if (!cash_at.tv_sec || (now.tv_sec - cash_at.tv_sec) * 1000 + (now.tv_nsec - cash_at.tv_nsec) / 1000000 > 1000) cash = read_cash(pid, base), cash_at = now;
	if (cash >= 0) k += (size_t)snprintf(b + k, n - k, ",\"cash\":%lld", (long long)cash);
	pthread_mutex_unlock(&cash_lock);
	return k;
}

/* Hand the menu one request and wait until it took it; a request nobody took is withdrawn. */
static const char *request(int pid, uint64_t image, int32_t action, int32_t place, const float *row, int *ok)
{
	const uint64_t req = image + SYM_g_tpReq, slot = image + SYM_kPlaces + SCRATCH_ROW * ROW;
	int32_t now = 0, tp = 0;
	uint8_t old[ROW];
	*ok = 0;
	if (rd(pid, req, &now, 4) || rd(pid, image + SYM_g_tp, &tp, 4)) return "Could not read the menu.";
	if (now || tp == 1) return "A teleport is still running. Try again in a moment.";
	if (action == 7) {
		uint8_t has = 0;
		if (rd(pid, image + SYM_g_tpHasSaved, &has, 1) || !has) return "No position saved yet.";
	}
	if (row) {
		if (rd(pid, slot, old, ROW)) return "Could not read the menu.";
		uint8_t tmp[ROW];
		memcpy(tmp, old, ROW);
		memcpy(tmp, row, 16);
		if (wr(pid, slot, tmp, ROW)) { wr(pid, slot, old, ROW); return "Could not write to the menu."; }
	}
	int taken = 0;
	if (!wr(pid, image + SYM_g_tpPlace, &place, 4) && !wr(pid, req, &action, 4)) {
		for (int i = 0; i < 40 && !taken; i++) {
			usleep(50000);
			taken = !rd(pid, req, &now, 4) && now == 0;
		}
		if (!taken) {
			const int32_t zero = 0;
			wr(pid, req, &zero, 4);
		}
	}
	if (row) {
		usleep(150000); /* the menu clears the request before it reads the row */
		wr(pid, slot, old, ROW);
	}
	if (!taken) return "The game did not react. Close the pause menu and try again.";
	*ok = 1;
	return action == 6 ? "Position saved." : "Sent to the game.";
}

static float mark_at[2][2]; /* the objective and the waypoint, as of the last read_live() */
static int mark_set[2];
static pthread_mutex_t live_lock = PTHREAD_MUTEX_INITIALIZER; /* for everything below, up to read_live() */
static struct name { uint32_t key; time_t asked; char text[NAME_LEN]; } names[NAMES];
static struct { uint32_t n; uint64_t at; } files[FILE_MAX];

/* whole characters only, and no control codes: the text comes from memory the game may be changing */
static int clean(char *t, size_t cap)
{
	size_t i = 0;
	t[cap - 1] = 0;
	while (t[i]) {
		const uint8_t c = (uint8_t)t[i];
		const size_t k = c < 0x80 ? 1 : c >= 0xc2 && c < 0xe0 ? 2 : c >= 0xe0 && c < 0xf0 ? 3 : c >= 0xf0 && c < 0xf5 ? 4 : 0;
		if (!k || c == 0x7f) return t[0] = 0;
		for (size_t j = 1; j < k; j++) {
			if (!t[i + j]) { t[i] = 0; return i > 0; } /* cut in the middle by the size limit */
			if (((uint8_t)t[i + j] & 0xc0) != 0x80) return t[0] = 0;
		}
		if (c < 0x20) t[i] = ' ';
		i += k;
	}
	return i > 0;
}
/* a text can sit at the end of the readable memory: ask for less before giving up */
static int read_text(int pid, uint64_t at, char *out, size_t cap)
{
	for (size_t n = cap; n >= 16; n /= 2)
		if (!rd(pid, at, out, n)) return clean(out, n);
	return out[0] = 0;
}
static int list_files(int pid, uint64_t base)
{
	struct { uint64_t at; uint32_t stride, count; uint64_t skip[2], bits; } pool;
	uint8_t used[0x1000 / 8];
	int n = 0;
	if (rd(pid, base + AT(text_pool), &pool, sizeof pool) || !pool.at || !pool.bits || pool.stride < 8 || pool.stride > 0x100 ||
	    !pool.count || pool.count > 0x1000 || rd(pid, pool.bits, used, (pool.count + 7) / 8)) return 0;
	for (uint32_t i = 0; i < pool.count && n < FILE_MAX; i++) {
		uint64_t a = 0, b = 0;
		struct { uint32_t n, pad; uint64_t at; } map;
		if (!(used[i / 8] >> (i % 8) & 1) || rd(pid, pool.at + (uint64_t)i * pool.stride, &a, 8) || !a || rd(pid, a, &b, 8) || !b ||
		    rd(pid, b, &map, sizeof map) || !map.at || !map.n || map.n > 0x10000 || (map.n & (map.n - 1))) continue;
		files[n].n = map.n, files[n++].at = map.at;
	}
	return n;
}
/* the list is kept for ten seconds: the game loads and drops files while it runs */
static int read_files(int pid, uint64_t base)
{
	static int known, n;
	static time_t listed;
	const time_t now = time(NULL);
	if (pid != known || now - listed >= 10 || !n) known = pid, listed = now, n = list_files(pid, base);
	return n;
}
static int read_name(int pid, int n, uint32_t key, char *out, size_t cap)
{
	static int last; /* nearly every text is in the same file */
	uint8_t b[0x110];
	for (int i = -1; i < n; i++) {
		const int f = i < 0 ? last : i;
		if (f >= n || (i >= 0 && f == last)) continue;
		uint32_t at = key >> 7;
		for (int tries = 0; tries < 4; tries++, at++) {
			int room = 0;
			if (rd(pid, files[f].at + (uint64_t)(at & (files[f].n - 1)) * sizeof b, b, sizeof b)) break;
			for (int j = 0; j < 16; j++) {
				uint32_t k;
				uint64_t entry, text = 0;
				room |= b[j] & 0x80;
				memcpy(&k, b + 16 + j * 16, 4), memcpy(&entry, b + 24 + j * 16, 8);
				if (b[j] != (key & 0x7f) || k != key) continue;
				last = f;
				return entry && !rd(pid, entry + 8, &text, 8) && text && read_text(pid, text, out, cap);
			}
			if (room) break;
		}
	}
	return 0;
}
/* The game's own name for a label, "" if unknown. Kept for as long as this game runs; an unknown one is tried again after
 * 15 seconds. *n is the number of text files, -1 before they were listed for this answer. */
static const char *name_of(int pid, uint64_t base, uint32_t key, int *n)
{
	static int known;
	if (pid != known) memset(names, 0, sizeof names), known = pid;
	if (!key) return "";
	const time_t now = time(NULL);
	struct name *e = NULL;
	for (uint32_t i = 0; i < NAMES; i++) {
		e = &names[(key + i) % NAMES];
		if (e->key == key || !e->key) break;
		e = NULL;
	}
	if (!e) return "";
	if (e->key == key && (e->text[0] || now - e->asked < 15)) return e->text;
	if (*n < 0) *n = read_files(pid, base);
	e->key = key, e->asked = now;
	if (!read_name(pid, *n, key, e->text, NAME_LEN)) e->text[0] = 0;
	return e->text;
}
/* The game's label codes are a running hash of the label's name, and a description's name is the title's plus "_desc":
 * undo the last steps of the title's code, add the five letters, finish again. */
static uint32_t desc_key(uint32_t h)
{
	h *= 1073709057u, h ^= h >> 11 ^ h >> 22, h *= 954437177u;
	for (const char *c = "_desc"; *c; c++) h += (uint8_t)*c, h += h << 10, h ^= h >> 6;
	h += h << 3, h ^= h >> 11;
	return h + (h << 15);
}
static size_t put_text(char *out, const char *t)
{
	size_t n = 0;
	for (; *t; t++) {
		if (*t == '"' || *t == '\\') out[n++] = '\\';
		out[n++] = (unsigned char)*t < 0x20 ? ' ' : *t;
	}
	return n;
}

/* The objective text, and every marker on the game's map now as [handle,icon,flags,x,y,name,label]; flags: 1 current objective, 2 your waypoint, 4 a place in the mission colour. */
/* A step can point at a place that is already on the map: the game then only gives that place's marker the mission colour.
 * Outside a mission some shops have that colour too, so it counts only with an objective text and no marker of its own. */
static int is_objective(const uint8_t *b, uint32_t obj)
{
	uint32_t type, handle;
	memcpy(&type, b + 0x88, 4), memcpy(&handle, b + 0x140, 4);
	return type == 0x1857a152u || (b[0x114] & 8) || (obj && handle == obj);
}
static int is_marked_place(const uint8_t *b)
{
	static const uint8_t colour[4] = {0xff, 0x74, 0xa6, 0xff};
	uint32_t type;
	memcpy(&type, b + 0x88, 4);
	return type != 0x63b83205u && !memcmp(b + 0xf4, colour, 4);
}
static size_t read_live(char *out, size_t cap)
{
	char text[0x200] = {0};
	uint64_t manager = 0;
	uint8_t shown = 0;
	static uint8_t all[BLIP_MAX * BLIP_SIZE];
	struct { uint64_t base; uint32_t stride, count; } h;
	uint64_t pool = 0, way = 0;
	uint32_t obj = 0;
	float p[4];
	size_t n = 0;
	int rows = 0, listed = -1;
	mark_set[0] = mark_set[1] = 0;
	const int pid = find_game();
	const uint64_t base = pid > 0 ? find_world(pid, p) : 0;
	if (base && in_game->text_manager && !rd(pid, base + AT(text_manager), &manager, 8) && manager) {
		if (rd(pid, manager + TEXT_AT, text, sizeof text) || rd(pid, manager + TEXT_SHOWN, &shown, 1)) text[0] = 0;
		text[sizeof text - 1] = 0;
	}
	n += (size_t)snprintf(out, cap, "{\"shown\":%d,\"text\":\"", shown == 1);
	n += put_text(out + n, text);
	n += (size_t)snprintf(out + n, cap - n, "\",\"marks\":[");
	if (base && !rd(pid, base + AT(blip_pool), &pool, 8) && pool && !rd(pid, pool, &h, 16) && h.base && h.stride == BLIP_SIZE &&
	    h.count && h.count <= BLIP_MAX && !rd(pid, base + AT(blip_waypoint), &way, 8) && !rd(pid, base + AT(blip_objective), &obj, 4)) {
		const size_t total = (size_t)h.count * BLIP_SIZE;
		for (size_t o = 0; o < total; o += 0x4000) {
			const size_t k = total - o < 0x4000 ? total - o : 0x4000;
			if (rd(pid, h.base + o, all + o, k)) memset(all + o, 0, k);
		}
		int own = 0; /* the step has a marker of its own */
		for (uint32_t i = 0; i < h.count; i++) {
			const uint8_t *b = all + (size_t)i * BLIP_SIZE;
			uint32_t icon;
			memcpy(&icon, b + 0x100, 4);
			own |= icon && !b[0x14a] && h.base + (uint64_t)i * BLIP_SIZE != way && is_objective(b, obj);
		}
		for (uint32_t i = 0; i < h.count && rows < LIVE_MAX && cap - n > 128 + 2 * NAME_LEN; i++) {
			const uint8_t *b = all + (size_t)i * BLIP_SIZE;
			uint32_t icon, handle, label;
			float at[2];
			memcpy(&icon, b + 0x100, 4), memcpy(&handle, b + 0x140, 4), memcpy(at, b + 0xd0, 8), memcpy(&label, b + 0xc8, 4);
			if (b[0x14a] || !icon || !isfinite(at[0]) || !isfinite(at[1]) || fabsf(at[0]) > 12000.0f || fabsf(at[1]) > 12000.0f) continue;
			if (at[0] == 0.0f && at[1] == 0.0f) continue;
			const int mine = h.base + (uint64_t)i * BLIP_SIZE == way;
			const int now = !mine && (is_objective(b, obj) || (!own && text[0] && is_marked_place(b)));
			if ((now || mine) && !mark_set[mine]) memcpy(mark_at[mine], at, 8), mark_set[mine] = 1;
			n += (size_t)snprintf(out + n, cap - n, "%s[%u,%u,%d,%.1f,%.1f,\"", rows++ ? "," : "", handle, icon, now | mine << 1 | (!now && !mine && is_marked_place(b)) << 2, at[0], at[1]);
			n += put_text(out + n, name_of(pid, base, label, &listed));
			n += (size_t)snprintf(out + n, cap - n, "\",%u]", label);
		}
	}
	out[n++] = ']', out[n++] = '}';
	return n;
}

/* Leave a request for the loader of OpenLeonidaMenu. It removes the file when it takes it; one that nobody takes is withdrawn. */
static const char *ol_send(const char *line, int *ok)
{
	const size_t k = strlen(line);
	const int f = open(OL_REQUEST ".new", O_WRONLY | O_CREAT | O_TRUNC, 0666);
	const int done = f >= 0 && write(f, line, k) == (ssize_t)k;
	if (f >= 0) close(f);
	*ok = 0;
	if (!done || rename(OL_REQUEST ".new", OL_REQUEST)) return unlink(OL_REQUEST ".new"), "Could not write the request.";
	for (int i = 0; i < 200; i++) {
		usleep(10000);
		if (access(OL_REQUEST, F_OK)) return *ok = 1, "Sent to the game.";
	}
	return unlink(OL_REQUEST), "The menu did not take the request. It may still be starting, or too old for this page.";
}

static void send_all(int fd, const char *p, size_t n);

/* The same over HTTP: the JSON answer to free, or NULL when the menu does not listen, which only older ones do not. When
 * it listens but the answer does not come, *why says so. */
static char *ol_http(const char *line, size_t *n, const char **why)
{
	char q[320], *b = NULL;
	struct sockaddr_in a = {0};
	struct timeval t = {4, 0}; /* the menu itself gives up after less than 3 s */
	const int len = snprintf(q, sizeof q, "POST /request HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nContent-Length: %zu\r\n\r\n%s", OL_PORT, strlen(line), line);
	const int s = socket(AF_INET, SOCK_STREAM, 0);
	*why = NULL;
	if (s < 0) return NULL;
	a.sin_len = sizeof a, a.sin_family = AF_INET, a.sin_port = htons(OL_PORT), a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
	if (!connect(s, (struct sockaddr *)&a, sizeof a)) {
		size_t k = 0;
		ssize_t got;
		*why = "The menu did not answer.";
		send_all(s, q, (size_t)len);
		if ((b = malloc(OL_REPLY_MAX + 1)))
			while (k < OL_REPLY_MAX && (got = recv(s, b + k, OL_REPLY_MAX - k, 0)) > 0) k += (size_t)got;
		if (b) b[k] = 0;
		const char *body = b ? strstr(b, "\r\n\r\n") : NULL;
		const char *size = b ? strcasestr(b, "\r\nContent-Length: ") : NULL;
		*n = body ? k - (size_t)(body + 4 - b) : 0;
		if (*n && size && size < body && strtoul(size + 18, NULL, 10) == *n) memmove(b, body + 4, *n + 1);
		else free(b), b = NULL;
	}
	close(s);
	return b;
}

static const char *ol_teleport(float x, float y, float z, int *ok)
{
	static char said[128];
	char b[96], *json;
	const char *why;
	size_t n;
	if (z > -9000.0f) snprintf(b, sizeof b, "teleport %.2f %.2f %.2f\n", x, y, z);
	else snprintf(b, sizeof b, "teleport %.2f %.2f\n", x, y);
	*ok = 0;
	if ((json = ol_http(b, &n, &why))) {
		const char *problem = strstr(json, "\"problem\":\"");
		snprintf(said, sizeof said, "%.*s", problem ? (int)strcspn(problem + 11, "\"") : 0, problem ? problem + 11 : "");
		*ok = problem && !*said;
		free(json);
		return *ok ? "Sent to the game." : said;
	}
	return why ? why : ol_send(b, ok);
}


/* Ask the menu for one of its pages, or to use a row first: `what` is page, use or set, `rest` all that comes after the
 * id. Returns the JSON answer to free, or NULL with the reason. Call it with game_lock held. */
static char *ol_ask(const char *what, const char *rest, size_t *n, const char **why)
{
	static unsigned id;
	char line[160], start[32];
	int ok;
	if (!id) id = (unsigned)time(NULL);
	id++;
	snprintf(line, sizeof line, "%s %u %s\n", what, id, rest);
	const int k = snprintf(start, sizeof start, "{\"id\":%u,", id);
	char *http = ol_http(line, n, why);
	if (http || *why) return http;
	unlink(OL_REPLY);
	*why = ol_send(line, &ok);
	if (!ok) return NULL;
	for (int i = 0; i < 150; i++) {
		usleep(10000);
		char *b = read_file(OL_REPLY, OL_REPLY_MAX, n);
		if (b && *n > (size_t)k && !memcmp(b, start, (size_t)k)) return b;
		free(b);
	}
	*why = "The menu did not answer. Close the pause menu, or update the menu if it is an old one.";
	return NULL;
}

/* The same actions as the numbers of OpenLeonidaLoader's menu; p is where the player is */
static const char *ol_request(int action, int place, const float *row, const float p[4], int *ok)
{
	static float saved[3];
	static int has_saved;
	*ok = 0;
	if (action == 6) return memcpy(saved, p, sizeof saved), has_saved = 1, *ok = 1, "Position saved.";
	if (action == 7) return has_saved ? ol_teleport(saved[0], saved[1], saved[2], ok) : "No position saved yet.";
	if (row) return ol_teleport(row[0], row[1], row[2], ok);
	if (action == 13 || action == 14) {
		const float *s = spots[place + (action == 14 ? 1550 : 0)];
		return ol_teleport(s[0], s[1], s[2], ok);
	}
	const size_t cap = LIVE_MAX * (80 + NAME_LEN) + 4096;
	char *b = malloc(cap);
	if (!b) return "Out of memory.";
	const int way = action == 11;
	float at[2];
	pthread_mutex_lock(&live_lock);
	(void)read_live(b, cap);
	const int has = mark_set[way];
	memcpy(at, mark_at[way], sizeof at);
	pthread_mutex_unlock(&live_lock);
	free(b);
	return has ? ol_teleport(at[0], at[1], -100000.0f, ok) : way ? "Set a waypoint in the game first." : "There is no objective on the map now.";
}

static void send_all(int fd, const char *p, size_t n)
{
	while (n) {
		ssize_t k = send(fd, p, n, 0);
		if (k <= 0) return;
		p += k, n -= (size_t)k;
	}
}

static void reply_as(int fd, const char *code, const char *type, const char *cache, const char *body, size_t n)
{
	char h[320];
	int k = snprintf(h, sizeof h, "HTTP/1.1 %s\r\nContent-Type: %s\r\nContent-Length: %zu\r\nCache-Control: %s\r\n"
	                 "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nConnection: close\r\n\r\n", code, type, n, cache);
	send_all(fd, h, (size_t)k);
	send_all(fd, body, n);
}

static void reply(int fd, const char *code, const char *type, const char *body, size_t n)
{
	reply_as(fd, code, type, "no-store", body, n);
}

static int open_tiles(void)
{
	char m[8];
	int fd = open(TILES, O_RDONLY);
	if (fd >= 0 && pread(fd, m, 8, 0) == 8 && !memcmp(m, "LMAP1", 5) && pread(fd, level, sizeof level, 8) == (ssize_t)sizeof level) return fd;
	if (fd >= 0) close(fd);
	return -1;
}

static void open_marks(void)
{
	memset(marks, '0', sizeof marks);
	mkdir("/data/leonida-web", 0777);
	marks_fd = open(MARKS, O_RDWR | O_CREAT, 0666);
	if (marks_fd < 0) return;
	char old[MARK_N];
	if (pread(marks_fd, old, sizeof old, 0) == (ssize_t)sizeof old) {
		for (int i = 0; i < MARK_N; i++)
			if (old[i] >= '0' && old[i] <= '3') marks[i] = old[i];
	} else if (pwrite(marks_fd, marks, sizeof marks, 0) != (ssize_t)sizeof marks) {
		close(marks_fd);
		marks_fd = -1;
	}
}

static void send_tile(int fd, unsigned z, unsigned y, unsigned x)
{
	uint32_t at[2] = {0};
	if (tiles_fd >= 0 && z < LEVELS && y >= level[z][0] && y <= level[z][1] && x >= level[z][2] && x <= level[z][3]) {
		const uint32_t slot = level[z][4] + (y - level[z][0]) * (level[z][3] - level[z][2] + 1) + x - level[z][2];
		if (pread(tiles_fd, at, 8, 8 + (off_t)sizeof level + 8 * (off_t)slot) == 8 && at[1] && at[1] <= TILE_MAX) {
			char *b = malloc(at[1]);
			if (b && pread(tiles_fd, b, at[1], at[0]) == (ssize_t)at[1]) {
				reply_as(fd, "200 OK", "image/jpeg", "public, max-age=31536000, immutable", b, at[1]);
				free(b);
				return;
			}
			free(b);
		}
	}
	reply(fd, "404 Not Found", "text/plain", "", 0);
}

/* Ask the payload manager on this console to start the menu's loader */
static int load_menu(void)
{
	char q[256];
	const int len = snprintf(q, sizeof q, "POST /loadpayload:local/%s HTTP/1.1\r\nHost: 127.0.0.1:8084\r\nOrigin: http://127.0.0.1:8084\r\n"
	                         "X-PLDMGR-Request: 1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n", access(OL_SLOT, F_OK) ? "openleonidaloader" : "openleonidamenu");
	char b[64] = {0};
	struct sockaddr_in a = {0};
	struct timeval t = {12, 0};
	int s = socket(AF_INET, SOCK_STREAM, 0);
	a.sin_len = sizeof a, a.sin_family = AF_INET, a.sin_port = htons(8084), a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
	if (s < 0) return 0;
	setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
	int ok = 0;
	if (!connect(s, (struct sockaddr *)&a, sizeof a)) {
		send_all(s, q, (size_t)len);
		ok = recv(s, b, sizeof b - 1, 0) > 12 && !strncmp(b + 8, " 200", 4);
	}
	close(s);
	return ok;
}

static char *read_file(const char *path, size_t max, size_t *n)
{
	struct stat st;
	const int f = open(path, O_RDONLY);
	char *b = NULL;
	if (f < 0) return NULL;
	if (!fstat(f, &st) && S_ISREG(st.st_mode) && st.st_size > 0 && (size_t)st.st_size <= max && (b = malloc((size_t)st.st_size + 1))) {
		*n = (size_t)st.st_size;
		if (read(f, b, *n) != (ssize_t)*n) free(b), b = NULL;
		else b[*n] = 0;
	}
	close(f);
	return b;
}
static const char *find(const char *b, size_t n, const char *t, size_t k)
{
	for (size_t i = 0; i + k <= n; i++)
		if (!memcmp(b + i, t, k)) return b + i;
	return NULL;
}
static long page_version(const char *p, size_t n)
{
	static const char tag[] = "<!--leonida-page ";
	const char *at = find(p, n < 200 ? n : 200, tag, sizeof tag - 1);
	long v = 0;
	if (at) for (at += sizeof tag - 1; at < p + n && isdigit((unsigned char)*at) && v < 100000000000l; at++) v = v * 10 + *at - '0';
	return v;
}
static void send_page(int fd)
{
	size_t n = 0;
	const size_t own = (size_t)(page_end - page_start);
	char *b = read_file(PAGE, PAGE_MAX, &n);
	/* only a complete and newer page: an old file must not hide an update of this program */
	const int use = b && page_version(b, n) > page_version(page_start, own) && n > 20 && find(b + n - 20, 20, "</html>", 7);
	reply(fd, "200 OK", "text/html; charset=utf-8", use ? b : page_start, use ? n : own);
	free(b);
}
static int save_notes(const char *b, size_t n)
{
	static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
	pthread_mutex_lock(&lock);
	const int f = open(NOTES ".new", O_WRONLY | O_CREAT | O_TRUNC, 0666);
	int ok = f >= 0 && write(f, b, n) == (ssize_t)n;
	if (f >= 0 && close(f)) ok = 0;
	ok = ok && !rename(NOTES ".new", NOTES);
	pthread_mutex_unlock(&lock);
	return ok;
}

/* A texture that the game has loaded, as "LPIC", width, height and its blocks from left to right. The game keeps them as the
 * graphics chip wants them: in tiles, and in those along a curve. Only the kinds that its pictures have: BC7 or BC1 (half
 * the size), one level, in standard tiles of 64 KB or 4 KB. */
static char *read_picture(int pid, uint64_t at, size_t *n, const char **why)
{
	/* which bit of x (0 to 7) or y (8 and up) each bit of a block's place in its tile is, from the lowest */
	static const uint8_t wide[] = {8, 9, 0, 1, 10, 2, 11, 3, 12, 4, 13, 5}, half[] = {0, 8, 9, 1, 2, 10, 3, 11, 4};
	uint8_t t[0x80], again[0x80];
	uint32_t chip[4];
	uint64_t data, chip_at;
	uint16_t size[2];
	uint32_t bytes;
	*why = "The picture could not be read.";
	if (rd(pid, at, t, sizeof t)) return NULL;
	memcpy(&data, t + 0x18, 8), memcpy(&size, t + 0x38, 4), memcpy(&bytes, t + 0x54, 4), memcpy(&chip_at, t + 0x78, 8);
	if (rd(pid, chip_at, chip, sizeof chip)) return NULL;
	const uint32_t levels = chip[3] >> 16 & 15, order = chip[3] >> 20 & 31;
	const int is_bc7 = t[0x3f] == 98 || t[0x3f] == 99, is_bc1 = t[0x3f] == 71 || t[0x3f] == 72;
	const uint8_t *way = is_bc1 ? half : wide;
	const uint32_t unit = is_bc1 ? 8 : 16, bits = is_bc1 ? 9 : order == 5 ? 8 : 12;
	const uint32_t tw = 1u << (bits + 1) / 2, th = 1u << bits / 2, tile = 1u << bits;
	const uint32_t w = (size[0] + 3u) / 4, h = (size[1] + 3u) / 4, across = (w + tw - 1) / tw, down = (h + th - 1) / th;
	if (!w || !h || (!is_bc7 && !is_bc1) || levels || (order != 5 && (order != 9 || is_bc1)) || bytes > PIC_MAX ||
	    bytes != (uint64_t)across * down * tile * unit) {
		klog_printf("[leonida-web] picture of another kind: %ux%u, format %u, %u levels, order %u, %u bytes\n", size[0], size[1], t[0x3f], levels, order, bytes);
		return *why = "This kind of picture is not supported.", NULL;
	}
	uint8_t *raw = malloc(bytes);
	char *out = malloc(8 + (size_t)w * h * unit);
	int ok = raw && out;
	for (uint32_t o = 0; ok && o < bytes; o += 0x1000) ok = !rd(pid, data + o, raw + o, 0x1000);
	/* still the same one, so the game did not put something else there meanwhile */
	ok = ok && !rd(pid, at, again, sizeof again) && !memcmp(t, again, sizeof t);
	if (ok) {
		memcpy(out, "LPIC", 4), memcpy(out + 4, size, 4);
		for (uint32_t y = 0; y < h; y++)
			for (uint32_t x = 0; x < w; x++) {
				uint32_t i = 0;
				for (uint32_t b = 0; b < bits; b++) i |= ((way[b] & 8 ? y : x) >> (way[b] & 7) & 1) << b;
				memcpy(out + 8 + (size_t)(y * w + x) * unit, raw + ((size_t)(y / th * across + x / tw) * tile + i) * unit, unit);
			}
		*n = 8 + (size_t)w * h * unit;
	} else free(out), out = NULL;
	free(raw);
	return out;
}
/* From the console's own copies, or else from the game: the menu has it loaded, which takes a few frames. */
static char *get_picture(uint64_t name, size_t *n, const char **why)
{
	char file[96], what[32];
	snprintf(file, sizeof file, PICS "/%016lx", (unsigned long)name);
	char *b = read_file(file, 8 + PIC_MAX, n);
	if (b && *n > 8 && !memcmp(b, "LPIC", 4)) return b;
	free(b), b = NULL;
	snprintf(what, sizeof what, "0x%lx", (unsigned long)name);
	for (int i = 0; i < 40 && !b; i++) {
		int pid, has_pos;
		float p[4];
		const char *need;
		size_t k = 0;
		char *json = NULL;
		uint64_t at = 0;
		pthread_mutex_lock(&game_lock);
		*why = "The game or its menu is not ready.";
		if (find_menu(&pid, &need, p, &has_pos) == OL_MENU && (json = ol_ask("picture", what, &k, why))) {
			const char *t = strstr(json, "\"texture\":\"0x");
			at = t ? strtoul(t + 13, NULL, 16) : 0;
			*why = t ? "The game has no such picture." : "The menu did not give a picture.";
			if (!t) i = 40;
			if (at) b = read_picture(pid, at, n, why), i = 40;
		} else i = 40;
		pthread_mutex_unlock(&game_lock);
		free(json);
		if (!b && i < 40) usleep(50000);
	}
	if (!b) return NULL;
	char part[104];
	snprintf(part, sizeof part, "%s.new", file);
	mkdir(PICS, 0777);
	const int f = open(part, O_WRONLY | O_CREAT | O_TRUNC, 0666);
	if (f >= 0) {
		const int ok = write(f, b, *n) == (ssize_t)*n;
		if (close(f) || !ok || rename(part, file)) unlink(part);
	}
	return b;
}

static void answer(int fd, const char *code, int ok, const char *msg)
{
	char b[256];
	int n = snprintf(b, sizeof b, "{\"ok\":%s,\"msg\":\"%s\"}", ok ? "true" : "false", msg);
	reply(fd, code, "application/json", b, (size_t)n);
}

static void serve(int fd)
{
	char q[4096];
	size_t n = 0;
	while (n < sizeof q - 1) {
		ssize_t k = recv(fd, q + n, sizeof q - 1 - n, 0);
		if (k <= 0) return;
		n += (size_t)k, q[n] = 0;
		if (strstr(q, "\r\n\r\n")) break;
	}
	if (!strstr(q, "\r\n\r\n")) return;
	/* reached by its address only: a web site's name pointed at the console is refused */
	const char *host = strcasestr(q, "\r\nHost:");
	if (!host) return answer(fd, "400 Bad Request", 0, "No host.");
	for (host += 7; *host == ' '; host++) {}
	for (; *host && *host != '\r'; host++)
		if (!isdigit((unsigned char)*host) && *host != '.' && *host != ':') return answer(fd, "403 Forbidden", 0, "Use the PS5's IP address.");

	int pid, ok = 0, has_pos = 0;
	unsigned z, y, x;
	const char *need;
	float p[4];
	if (!strncmp(q, "GET / ", 6)) return send_page(fd);
	if (!strncmp(q, "GET /font.woff2 ", 16)) return reply_as(fd, "200 OK", "font/woff2", "public, max-age=604800", font_start, (size_t)(font_end - font_start));
	if (sscanf(q, "GET /t/%u/%u/%u ", &z, &y, &x) == 3) return send_tile(fd, z, y, x);
	if (!strncmp(q, "GET /state ", 11)) {
		char b[384];
		const uint64_t image = find_menu(&pid, &need, p, &has_pos);
		int k = snprintf(b, sizeof b, "{\"need\":\"%s\",\"trainer\":%s,\"tiles\":%s,\"pos\":", need, image == OL_MENU ? "true" : "false",
		                 tiles_fd >= 0 ? "true" : "false");
		k += has_pos ? snprintf(b + k, sizeof b - (size_t)k, "[%.2f,%.2f,%.2f,%.3f]", p[0], p[1], p[2], p[3]) : snprintf(b + k, sizeof b - (size_t)k, "null");
		if (has_pos) k += (int)put_hud(pid, (uint64_t)game_base(pid), b + k, sizeof b - (size_t)k - 2);
		b[k++] = '}';
		return reply(fd, "200 OK", "application/json", b, (size_t)k);
	}
	if (!strncmp(q, "GET /live ", 10)) {
		static char live[LIVE_MAX * (80 + NAME_LEN) + 4096];
		static size_t live_n;
		static struct timespec read_at;
		struct timespec t;
		clock_gettime(CLOCK_MONOTONIC, &t);
		pthread_mutex_lock(&live_lock); /* several browsers share one read a second */
		if (!live_n || (t.tv_sec - read_at.tv_sec) * 1000 + (t.tv_nsec - read_at.tv_nsec) / 1000000 > 900) live_n = read_live(live, sizeof live), read_at = t;
		const size_t k = live_n;
		char *b = malloc(k);
		if (b) memcpy(b, live, k);
		pthread_mutex_unlock(&live_lock);
		if (!b) return answer(fd, "500 Internal Server Error", 0, "Out of memory.");
		reply(fd, "200 OK", "application/json", b, k);
		free(b);
		return;
	}
	unsigned key;
	if (sscanf(q, "GET /text?k=%u ", &key) == 1) { /* the game's description of a marker or place, null if it can't be read now */
		char text[TEXT_LEN] = {0}, b[2 * TEXT_LEN + 32];
		pthread_mutex_lock(&live_lock);
		pid = find_game();
		const uint64_t base = pid > 0 ? find_world(pid, p) : 0;
		const int files_n = base ? read_files(pid, base) : 0;
		if (files_n && !read_name(pid, files_n, desc_key(key), text, sizeof text)) text[0] = 0;
		pthread_mutex_unlock(&live_lock);
		if (!files_n) return reply(fd, "200 OK", "application/json", "{\"text\":null}", 13);
		size_t k = (size_t)snprintf(b, sizeof b, "{\"text\":\"");
		k += put_text(b + k, text);
		b[k++] = '"', b[k++] = '}';
		return reply(fd, "200 OK", "application/json", b, k);
	}
	char rows[48], what[80], set_to[24] = "";
	int at_row = 0;
	const int is_page = sscanf(q, "GET /menu?p=%47[-.0-9]&f=%d ", rows, &at_row) == 2;
	if (is_page || sscanf(q, "POST /row?p=%47[-.0-9]&r=%d&k=%u&v=%23[-.0-9] ", rows, &at_row, &key, set_to) >= 3) {
		size_t k = 0;
		const char *why = "The trainer needs OpenLeonidaMenu in the game.";
		char *b = NULL;
		if (!is_page && !strcasestr(q, "\r\nX-Leonida: 1\r\n")) return answer(fd, "403 Forbidden", 0, "Refused.");
		if (is_page) snprintf(what, sizeof what, "%s %d", rows, at_row);
		else snprintf(what, sizeof what, "%s %d %u %s", rows, at_row, key, set_to);
		pthread_mutex_lock(&game_lock);
		if (find_menu(&pid, &need, p, &has_pos) == OL_MENU) b = ol_ask(is_page ? "page" : *set_to ? "set" : "use", what, &k, &why);
		pthread_mutex_unlock(&game_lock);
		if (b) reply(fd, "200 OK", "application/json", b, k);
		else {
			char e[256];
			k = (size_t)snprintf(e, sizeof e, "{\"problem\":\"%s\"}", why);
			reply(fd, "200 OK", "application/json", e, k);
		}
		free(b);
		return;
	}
	unsigned long picture;
	if (sscanf(q, "GET /pic?n=0x%16lx ", &picture) == 1 && picture) {
		static pthread_mutex_t one = PTHREAD_MUTEX_INITIALIZER; /* the page may ask from several tabs */
		size_t k = 0;
		const char *why = "";
		pthread_mutex_lock(&one);
		char *b = get_picture(picture, &k, &why);
		pthread_mutex_unlock(&one);
		if (b) reply_as(fd, "200 OK", "application/octet-stream", "private, max-age=31536000, immutable", b, k);
		else answer(fd, "404 Not Found", 0, why);
		free(b);
		return;
	}
	if (!strncmp(q, "GET /marks ", 11)) {
		char b[MARK_N];
		pthread_mutex_lock(&marks_lock);
		memcpy(b, marks, sizeof b);
		pthread_mutex_unlock(&marks_lock);
		return reply(fd, "200 OK", "text/plain", b, sizeof b);
	}
	if (!strncmp(q, "GET /notes ", 11)) {
		size_t k = 0;
		char *b = read_file(NOTES, NOTES_MAX, &k);
		reply(fd, "200 OK", "application/json", b ? b : "{}", b ? k : 2);
		free(b);
		return;
	}
	if (strncmp(q, "POST /", 6)) return answer(fd, "404 Not Found", 0, "Not found.");
	if (!strcasestr(q, "\r\nX-Leonida: 1\r\n")) return answer(fd, "403 Forbidden", 0, "Refused.");

	if (!strncmp(q, "POST /notes ", 12)) {
		const char *len = strcasestr(q, "\r\nContent-Length:"), *body = strstr(q, "\r\n\r\n") + 4;
		const long want = len && len < body ? strtol(len + 17, NULL, 10) : 0;
		size_t have = n - (size_t)(body - q);
		if (want < 2 || want > NOTES_MAX || have > (size_t)want) return answer(fd, "400 Bad Request", 0, "Too much to save.");
		char *b = malloc((size_t)want);
		if (!b) return answer(fd, "500 Internal Server Error", 0, "Out of memory.");
		memcpy(b, body, have);
		while (have < (size_t)want) {
			const ssize_t k = recv(fd, b + have, (size_t)want - have, 0);
			if (k <= 0) break;
			have += (size_t)k;
		}
		ok = have == (size_t)want && b[0] == '{' && b[want - 1] == '}' && save_notes(b, have);
		free(b);
		return answer(fd, "200 OK", ok, ok ? "Saved." : "Could not save.");
	}
	int at, value;
	if (sscanf(q, "POST /mark?n=%d&v=%d ", &at, &value) == 2) {
		if (at < 0 || at >= MARK_N || value < 0 || value > 3) return answer(fd, "400 Bad Request", 0, "Unknown place.");
		const char c = (char)('0' + value);
		pthread_mutex_lock(&marks_lock);
		ok = marks_fd >= 0 && pwrite(marks_fd, &c, 1, at) == 1;
		if (ok) marks[at] = c;
		pthread_mutex_unlock(&marks_lock);
		return answer(fd, "200 OK", ok, ok ? "Saved." : "Could not save.");
	}
	if (!strncmp(q, "POST /menu ", 11)) {
		pthread_mutex_lock(&game_lock);
		(void)find_menu(&pid, &need, p, &has_pos);
		ok = !strcmp(need, "menu") && load_menu();
		pthread_mutex_unlock(&game_lock);
		klog_printf("[leonida-map] load menu: need=%s ok=%d\n", need, ok);
		return answer(fd, "200 OK", ok, ok ? "Menu sent to the game." : !strcmp(need, "menu") ? "The payload manager did not start the menu." :
		                                !*need ? "The menu is already loaded." : "Get into the game world first.");
	}

	int32_t action = 0, place = 0;
	float row[4], *use = NULL;
	if (sscanf(q, "POST /act?n=%d ", &action) == 1) {
		if (action != 6 && action != 7 && action != 11 && action != 12) return answer(fd, "400 Bad Request", 0, "Unknown action.");
	} else if (sscanf(q, "POST /tp?k=%d&i=%d ", &action, &place) == 2) {
		if (!((action == 13 && place >= 0 && place < 1550) || (action == 14 && place >= 0 && place < 566)))
			return answer(fd, "400 Bad Request", 0, "Unknown place.");
	} else if (sscanf(q, "POST /go?x=%f&y=%f ", &row[0], &row[1]) == 2) {
		if (!isfinite(row[0]) || !isfinite(row[1]) || fabsf(row[0]) > 12000.0f || fabsf(row[1]) > 12000.0f)
			return answer(fd, "400 Bad Request", 0, "That point is off the map.");
		row[2] = -100000.0f; /* the menu's own mark for "find the ground" */
		row[3] = 1.0e9f;
		action = 13, place = SCRATCH_ROW, use = row;
	} else return answer(fd, "404 Not Found", 0, "Not found.");

	pthread_mutex_lock(&game_lock);
	const uint64_t image = find_menu(&pid, &need, p, &has_pos);
	const char *msg = image == OL_MENU ? ol_request(action, place, use, p, &ok) : image ? request(pid, image, action, place, use, &ok) : "The game or its menu is not ready.";
	pthread_mutex_unlock(&game_lock);
	klog_printf("[leonida-map] action %d place %d: %s\n", action, place, msg);
	answer(fd, "200 OK", ok, msg);
}

static void *client(void *arg)
{
	const int c = (int)(intptr_t)arg;
	serve(c);
	close(c);
	atomic_fetch_sub(&conns, 1);
	return NULL;
}

int main(void)
{
	signal(SIGPIPE, SIG_IGN);
	syscall(SYS_thr_set_name, -1, "leonida-map.elf");
	int s = socket(AF_INET, SOCK_STREAM, 0), one = 1;
	struct sockaddr_in a = {0};
	a.sin_len = sizeof a, a.sin_family = AF_INET, a.sin_port = htons(PORT), a.sin_addr.s_addr = htonl(INADDR_ANY);
	setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
	if (s < 0 || bind(s, (struct sockaddr *)&a, sizeof a) || listen(s, 32)) {
		klog_printf("[leonida-map] port %d: %s (already running?)\n", PORT, strerror(errno));
		return 1;
	}
	tiles_fd = open_tiles();
	open_marks();
	klog_printf("[leonida-map] ready on port %d, map pictures %s\n", PORT, tiles_fd >= 0 ? "found" : "missing");
	for (;;) {
		int c = accept(s, NULL, NULL);
		if (c < 0) { usleep(200000); continue; }
		struct timeval t = {3, 0};
		setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &t, sizeof t);
		setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, &t, sizeof t);
		pthread_t th;
		if (atomic_fetch_add(&conns, 1) >= MAX_CONN || pthread_create(&th, NULL, client, (void *)(intptr_t)c)) {
			atomic_fetch_sub(&conns, 1);
			close(c);
			continue;
		}
		pthread_detach(th);
	}
}
