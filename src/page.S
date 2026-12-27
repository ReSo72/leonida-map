.section .rodata
.global page_start
.global page_end
.global font_start
.global font_end
page_start:
.incbin "build/page.html"
page_end:
font_start:
.incbin "web/archivo-latin.woff2"
font_end:
