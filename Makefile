# Needs the PS5 payload SDK (https://github.com/ps5-payload-dev/sdk) and Python 3.

PS5_PAYLOAD_SDK ?= /opt/ps5-payload-sdk
CC := $(PS5_PAYLOAD_SDK)/bin/prospero-clang
OUT := ps5/leonida-map.elf
SOURCES := src/main.c src/menu_api.c src/progress.c src/progress_api.c src/http_io.c src/page.S
PAGE_INPUTS := $(wildcard web/* data/*) ps5/tiles.bin tools/build_page.py tools/icons.py

$(OUT): $(SOURCES) $(wildcard src/*.h) $(PAGE_INPUTS) tools/allow_new_firmware.py Makefile
	LEONIDA_BUILD=build python3 tools/build_page.py
	$(CC) -std=gnu17 -O2 -Wall -Wextra -Wno-unreachable-code-generic-assoc -Ibuild -o $@ $(SOURCES) \
	    -lkernel_sys -lpthread
	python3 tools/allow_new_firmware.py $@

.PHONY: page check-page test clean
page: $(PAGE_INPUTS)
	python3 -B tools/build_page.py

PAGE_FILE ?= build/page.html
check-page: $(PAGE_INPUTS)
	python3 -B tools/build_page.py --check "$(PAGE_FILE)"

test:
	python3 -B -m unittest discover -s tests
	node --test tests/test_ui_*.mjs

clean:
	rm -f build/page.html build/spots.h build/catalogue.h build/mark_keys.h
