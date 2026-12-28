# Needs the PS5 payload SDK (https://github.com/ps5-payload-dev/sdk) and Python 3.

PS5_PAYLOAD_SDK ?= /opt/ps5-payload-sdk
CC := $(PS5_PAYLOAD_SDK)/bin/prospero-clang
OUT := ps5/leonida-map.elf

$(OUT): $(wildcard src/* web/* data/*) tools/build_page.py tools/icons.py tools/allow_new_firmware.py
	python3 tools/build_page.py
	$(CC) -std=gnu17 -O2 -Wall -Wextra -Wno-unreachable-code-generic-assoc -Ibuild -o $@ src/main.c src/menu_api.c src/page.S \
	    -lkernel_sys -lpthread
	python3 tools/allow_new_firmware.py $@

.PHONY: clean
clean:
	rm -rf build
