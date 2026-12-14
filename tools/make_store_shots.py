"""Frames raw 1080x2400 phone captures as 1080x1920 dApp Store screenshots on the graphite mat.

A CardFace title and a yellow subtitle sit above the screen, which is cropped of the status and
gesture bars, rounded and lifted on a soft shadow with a mat-line edge.
Run from the repo root:
  python tools/make_store_shots.py <out_dir> "<n>|<capture.png>|<title>|<subtitle>" ...
"""
import math, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = 'android/app/src/main/res/font/'
W, H = 1080, 1920

def font(size, weight=900, italic=True):
    f = ImageFont.truetype(FONT + ('archivo_italic.ttf' if italic else 'archivo.ttf'), size)
    f.set_variation_by_axes([weight if 'eight' in (a['name'] if isinstance(a['name'], str) else a['name'].decode()) else a['default']
                             for a in f.get_variation_axes()])
    return f

def background():
    small = Image.new('RGB', (W // 4, H // 4))
    px = small.load()
    c0, c1 = (0x3D, 0x3F, 0x45), (0x1B, 0x1C, 0x1E)
    for y in range(small.height):
        for x in range(small.width):
            t = min(1, math.hypot(x * 4 - W / 2, (y * 4 - H * .2) * 0.8) / 1200)
            px[x, y] = tuple(round(c0[i] + (c1[i] - c0[i]) * t) for i in range(3))
    return small.resize((W, H), Image.BICUBIC)

def frame(capture, title, subtitle, bg):
    im = bg.copy().convert('RGBA')
    d = ImageDraw.Draw(im)
    d.text((W / 2, 150), title, font=font(78), fill=(242, 242, 240), anchor='ms')
    d.text((W / 2, 222), subtitle, font=font(38, 600, False), fill=(255, 212, 0), anchor='ms')
    sc = Image.open(capture).convert('RGB')
    sc = sc.crop((0, 100, 1080, sc.size[1] - 40))  # 100, not 80: the status bar's glyphs reach below 80px
    h = H - 300 - 40
    w = round(sc.size[0] * h / sc.size[1])
    sc = sc.resize((w, h), Image.LANCZOS).convert('RGBA')
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), radius=44, fill=255)
    sc.putalpha(m)
    x, y = (W - w) // 2, 300
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    s = Image.new('RGBA', (w, h), (0, 0, 0, 255))
    s.putalpha(m.point(lambda v: int(v * .6)))
    sh.alpha_composite(s, (x, y + 24))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(28)))
    fr = Image.new('RGBA', (w + 12, h + 12), (0, 0, 0, 0))
    ImageDraw.Draw(fr).rounded_rectangle((0, 0, w + 11, h + 11), radius=50, fill=(0x44, 0x46, 0x4B, 255))
    im.alpha_composite(fr, (x - 6, y - 6))
    im.alpha_composite(sc, (x, y))
    return im.convert('RGB')

if __name__ == '__main__':
    out, bg = sys.argv[1], background()
    for item in sys.argv[2:]:
        n, capture, title, subtitle = item.split('|')
        frame(capture, title, subtitle, bg).save(f'{out}/{n}.png', optimize=True)
