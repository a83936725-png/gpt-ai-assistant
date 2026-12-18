"""產生「放入示範資料」用的貨物照片插圖（左上角標「示範照片」）。
用法：python3 scripts/gen-demo-photos.py 輸出資料夾（需要 Pillow 與文泉驛正黑字型），
再把 jpg 轉成 base64 放進 src/lib/demo-photos.ts。
"""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
OUT = sys.argv[1]
FONT = '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'
def font(s): return ImageFont.truetype(FONT, s)
W, H = 960, 720

def scene():
    im = Image.new('RGB', (W, H), '#dfe4ea')
    d = ImageDraw.Draw(im)
    # wall
    for y in range(0, 430):
        c = int(222 - y * 0.05)
        d.line([(0, y), (W, y)], fill=(c, c + 4, c + 9))
    # wall panels
    for x in range(0, W, 160):
        d.line([(x, 0), (x, 430)], fill='#cdd3da', width=3)
    # floor
    for y in range(430, H):
        c = int(190 - (y - 430) * 0.12)
        d.line([(0, y), (W, y)], fill=(c, c - 4, c - 10))
    d.line([(0, 430), (W, 430)], fill='#a9b0b8', width=4)
    # floor safety line
    d.polygon([(0, 640), (W, 600), (W, 618), (0, 660)], fill='#e9c46a')
    return im, d

def box(d, x, y, w, h, depth=40, color=(200, 160, 106), label=None):
    top = [(x, y), (x + w, y), (x + w + depth, y - depth * 0.6), (x + depth, y - depth * 0.6)]
    side = [(x + w, y), (x + w + depth, y - depth * 0.6), (x + w + depth, y + h - depth * 0.6), (x + w, y + h)]
    dark = tuple(int(c * 0.78) for c in color)
    light = tuple(min(255, int(c * 1.1)) for c in color)
    d.polygon(top, fill=light, outline=(120, 90, 55))
    d.polygon(side, fill=dark, outline=(120, 90, 55))
    d.rectangle([x, y, x + w, y + h], fill=color, outline=(120, 90, 55), width=2)
    # tape
    tw = max(10, w // 9)
    d.rectangle([x + w // 2 - tw // 2, y, x + w // 2 + tw // 2, y + h // 3], fill=(225, 205, 160))
    d.polygon([(x + w // 2 - tw // 2, y), (x + w // 2 + tw // 2, y), (x + w // 2 + tw // 2 + depth, y - depth * 0.6), (x + w // 2 - tw // 2 + depth, y - depth * 0.6)], fill=(235, 218, 175))
    if label:
        lx, ly = x + 14, y + h - 64
        d.rectangle([lx, ly, lx + 120, ly + 46], fill='white', outline='#555', width=1)
        d.text((lx + 8, ly + 5), label, fill='#222', font=font(15))
        for i in range(6):
            d.rectangle([lx + 8 + i * 9, ly + 28, lx + 12 + i * 9 + (i % 2) * 2, ly + 40], fill='#222')

def pallet(d, x, y, w):
    d.rectangle([x, y, x + w, y + 14], fill=(176, 131, 79), outline=(110, 75, 40))
    for i in range(4):
        bx = x + 10 + i * (w - 50) // 3
        d.rectangle([bx, y + 14, bx + 30, y + 34], fill=(150, 108, 62), outline=(110, 75, 40))
    d.rectangle([x, y + 34, x + w, y + 46], fill=(176, 131, 79), outline=(110, 75, 40))

def badge(im, title, sub):
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([24, 24, 300, 92], radius=12, fill=(220, 38, 38))
    d.text((44, 32), '示範照片', fill='white', font=font(36))
    d.text((24, H - 70), title, fill='#1f2937', font=font(34))
    d.text((24, H - 30), sub, fill='#374151', font=font(20))

def roll(d, x, y, length, r, color):
    dark = tuple(int(c * 0.7) for c in color)
    d.rectangle([x, y - r, x + length, y + r], fill=color, outline=dark, width=2)
    for k in range(1, 4):
        xx = x + k * length // 4
        d.line([(xx, y - r), (xx, y + r)], fill=dark, width=1)
    d.ellipse([x + length - r * 0.45, y - r, x + length + r * 0.45, y + r], fill=tuple(min(255, int(c * 1.15)) for c in color), outline=dark, width=2)
    d.ellipse([x + length - r * 0.12, y - r * 0.25, x + length + r * 0.12, y + r * 0.25], fill=(90, 70, 50))

def save(im, name):
    im = im.filter(ImageFilter.SMOOTH)
    im.save(f'{OUT}/{name}.jpg', quality=78, optimize=True, progressive=True)
    t = im.copy(); t.thumbnail((320, 320)); t.save(f'{OUT}/{name}.thumb.jpg', quality=72, optimize=True)

# 1. 五金零件：棧板上的紙箱
im, d = scene()
pallet(d, 250, 560, 470)
for row, (y, n) in enumerate([(430, 3), (300, 3), (170, 2)]):
    for i in range(n):
        x = 262 + i * 148 + (row == 2) * 74
        box(d, x, y, 140, 128, label=('五金零件' if (row, i) in [(0, 0), (1, 2)] else None))
d.rectangle([760, 520, 905, 600], fill='white', outline='#333', width=2)
d.text((772, 530), '350 KG', fill='#111', font=font(26)); d.text((772, 564), '2.3 CBM', fill='#111', font=font(26))
badge(im, '五金零件・12 件', '大成五金｜進口｜示範資料，可一鍵清除')
save(im, 'hardware')

# 2. 布料：一捆一捆的布
im, d = scene()
pallet(d, 200, 560, 560)
colors = [(64, 112, 180), (200, 80, 90), (90, 150, 110), (230, 190, 90), (140, 100, 170)]
for layer in range(5):
    roll(d, 236 + (layer % 2) * 26, 522 - layer * 68, 430, 34, colors[layer])
d.rectangle([790, 500, 930, 590], fill='white', outline='#333', width=2)
d.text((802, 510), '520 KG', fill='#111', font=font(26)); d.text((802, 548), '3.1 CBM', fill='#111', font=font(26))
badge(im, '布料・出口', '新光貿易｜示範資料，可一鍵清除')
save(im, 'fabric')

# 3. 電子零件：小盒子＋易碎標示
im, d = scene()
pallet(d, 300, 560, 380)
for row, y in enumerate([450, 350, 250]):
    for i in range(3):
        box(d, 312 + i * 118, y, 110, 92, depth=30, color=(214, 214, 214) if (row + i) % 2 else (200, 160, 106), label=None)
d.rounded_rectangle([700, 260, 900, 380], radius=8, fill='white', outline='#b91c1c', width=4)
d.text((722, 274), '小心輕放', fill='#b91c1c', font=font(34)); d.text((722, 326), '電子零件', fill='#111', font=font(28))
badge(im, '電子零件・120 KG', '大成五金｜進口｜示範資料，可一鍵清除')
save(im, 'electronics')
