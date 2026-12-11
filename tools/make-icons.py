#!/usr/bin/env python3
"""Рисует иконки приложения (П-ниша и два луча лазера) без внешних библиотек: python3 tools/make-icons.py"""
import struct, zlib, sys

def png(path, size, pix):
    raw = b''.join(b'\x00' + bytes(sum((list(pix(x, y)) for x in range(size)), [])) for y in range(size))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

BG = (228, 240, 224); WALL = (158, 123, 86); BLUE = (58, 123, 213); GREEN = (61, 154, 98); BODY = (43, 42, 39)

def shade(u, v):
    """u, v в 0..1. Возвращает цвет точки."""
    def rect(x0, y0, x1, y1): return x0 <= u <= x1 and y0 <= v <= y1
    # лазер в левом верхнем углу ниши и его лучи
    if rect(0.24, 0.24, 0.34, 0.34): return BODY
    if rect(0.34, 0.285, 0.9, 0.295): return BLUE
    if rect(0.285, 0.34, 0.295, 0.9): return GREEN
    # стены буквой «П»
    t = 0.045
    if rect(0.22, 0.22, 0.78, 0.22 + t) or rect(0.22, 0.22, 0.22 + t, 0.78) or rect(0.78 - t, 0.22, 0.78, 0.78): return WALL
    return BG

def make(path, size):
    n = 3
    def pix(x, y):
        acc = [0, 0, 0]
        for i in range(n):
            for j in range(n):
                c = shade((x + (i + .5) / n) / size, (y + (j + .5) / n) / size)
                for k in range(3): acc[k] += c[k]
        return tuple(round(a / (n * n)) for a in acc)
    png(path, size, pix)

for name, size in (('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180)):
    make('public/' + name, size)
    print('ok', name)
