#!/usr/bin/env python3
"""アイコン（192・512・apple-touch-icon 180）を標準ライブラリだけで書き出す。

インディゴの地に白い八分音符。角は丸めない（iOS とホーム画面が丸める）。
使い方: python3 scripts/make_icons.py   （DanceSongList のフォルダで）
"""
import os
import struct
import zlib

BG_TOP = (94, 92, 230)     # iOS のインディゴ寄り
BG_BOTTOM = (75, 70, 200)
FG = (255, 255, 255)


def inside_note(x, y):
    """0〜1 の座標で、音符の形の中か。"""
    # 玉（斜めの楕円）
    cx, cy, rx, ry = 0.42, 0.70, 0.13, 0.095
    dx, dy = x - cx, y - cy
    # 少し傾ける
    c, s = 0.94, -0.34
    u, v = dx * c - dy * s, dx * s + dy * c
    if (u / rx) ** 2 + (v / ry) ** 2 <= 1:
        return True
    # 棒
    if 0.515 <= x <= 0.56 and 0.24 <= y <= 0.69:
        return True
    # 旗
    if 0.515 <= x <= 0.70 and 0.24 <= y <= 0.40:
        t = (x - 0.515) / (0.70 - 0.515)
        top = 0.24 + t * 0.10
        bottom = 0.31 + t * 0.12
        if top <= y <= bottom:
            return True
    return False


def make_png(size, path, ss=3):
    rows = []
    for py in range(size):
        g = py / max(1, size - 1)
        bg = tuple(round(BG_TOP[i] * (1 - g) + BG_BOTTOM[i] * g) for i in range(3))
        row = bytearray([0])  # フィルタなし
        for px in range(size):
            hits = 0
            for sy in range(ss):
                for sx in range(ss):
                    x = (px + (sx + 0.5) / ss) / size
                    y = (py + (sy + 0.5) / ss) / size
                    if inside_note(x, y):
                        hits += 1
            a = hits / (ss * ss)
            row += bytes(round(bg[i] * (1 - a) + FG[i] * a) for i in range(3))
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(here, "icons")
    os.makedirs(out, exist_ok=True)
    for size, name in [(192, "icon-192.png"), (512, "icon-512.png"), (180, "apple-touch-icon.png")]:
        make_png(size, os.path.join(out, name))
        print("wrote", os.path.join("icons", name))
