"""Draws the site's link preview (hosted/worker/og.mjs): 1200x630, the Stat Card Showdown mat.

Two face-down paper cards are dealt on the graphite mat with the yellow VS seal between them;
the question sits on the mat in white. Run: python tools/make_og.py <out.jpg>
"""
import base64, math, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1200, 630
MAT, MAT_SHADE, MAT_DEEP, MAT_LINE = (0x2C, 0x2D, 0x30), (0x1B, 0x1C, 0x1E), (0x22, 0x23, 0x26), (0x44, 0x46, 0x4B)
PAPER, PAPER_SHADE, INK, INK_SOFT = (0xF2, 0xF2, 0xF0), (0xE2, 0xE4, 0xE8), (0x14, 0x16, 0x1A), (0x4A, 0x50, 0x5C)
FOIL, SIGNAL, WHITE, ON_MAT_SOFT = (0xC9, 0xCE, 0xD6), (0xFF, 0xD4, 0x00), (0xFF, 0xFF, 0xFF), (0xC9, 0xCB, 0xCF)
FONT = 'android/app/src/main/res/font/'

def card_face(size):
    f = ImageFont.truetype(FONT + 'archivo_italic.ttf', size); f.set_variation_by_axes([900, 62]); return f
def label_face(size, weight=700, width=75):
    f = ImageFont.truetype(FONT + 'archivo.ttf', size); f.set_variation_by_axes([weight, width]); return f

def mat():
    img = Image.new('RGB', (W, H), MAT_SHADE)
    px = img.load()
    cx, cy, r = W / 2, H * .38, max(W, H) * .8
    for y in range(H):
        for x in range(W):
            t = min(1, math.hypot(x - cx, y - cy) / r)
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(MAT, MAT_SHADE))
    return img

def trading_card(w, h, symbol):
    """A paper card with its stats face down: symbol, an art window with a ?, hatched stat bars."""
    s = 2
    card = Image.new('RGBA', (w * s, h * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle([0, 0, w * s - 1, h * s - 1], radius=18 * s, fill=PAPER, outline=FOIL, width=3 * s)
    d.text((14 * s, 10 * s), symbol, font=card_face(34 * s), fill=INK)
    win = [14 * s, 58 * s, (w - 14) * s, 58 * s + (w - 28) * s]
    d.rounded_rectangle(win, radius=12 * s, fill=PAPER_SHADE, outline=FOIL, width=2 * s)
    qx, qy = (win[0] + win[2]) / 2, (win[1] + win[3]) / 2
    d.text((qx, qy), '?', font=card_face(88 * s), fill=INK_SOFT, anchor='mm')
    y = win[3] + 18 * s
    for i, (lw, bw) in enumerate([(84, 70), (52, 50), (40, 44)]):
        if i == 0:
            d.rounded_rectangle([10 * s, y - 6 * s, (w - 10) * s, y + 26 * s], radius=6 * s, fill=PAPER_SHADE)
        d.text((16 * s, y + 10 * s), ['MARKET CAP', 'PRICE', '24H', 'RANK'][i], font=label_face(11 * s, 800), fill=INK_SOFT, anchor='lm')
        bx = (w - 16 - bw) * s
        d.rounded_rectangle([bx, y + 2 * s, bx + bw * s, y + 18 * s], radius=3 * s, fill=MAT_DEEP)
        for k in range(0, (bw - 10) * s, 7 * s):
            d.line([bx + k, y + 18 * s, bx + k + 10 * s, y + 2 * s], fill=MAT_LINE, width=s)
        y += 38 * s
    return card.resize((w, h), Image.LANCZOS)

def paste_tilted(base, piece, center, angle, blur=14):
    rotated = piece.rotate(angle, resample=Image.BICUBIC, expand=True)
    pad = blur * 3  # room for the blur, so the shadow never ends in a straight edge
    shadow = Image.new('RGBA', (rotated.width + 2 * pad, rotated.height + 2 * pad), (10, 10, 11, 0))
    solid = Image.new('RGBA', rotated.size, (10, 10, 11, 150))
    shadow.paste(solid, (pad, pad), mask=rotated.split()[3])
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur))
    x, y = int(center[0] - rotated.width / 2), int(center[1] - rotated.height / 2)
    base.alpha_composite(shadow, (x + 6 - pad, y + 18 - pad))
    base.alpha_composite(rotated, (x, y))

def main(out):
    img = mat().convert('RGBA')
    paste_tilted(img, trading_card(220, 380, 'SOL'), (190, 330), -6)
    paste_tilted(img, trading_card(220, 380, 'BONK'), (420, 318), 5)
    seal = Image.new('RGBA', (180, 180), (0, 0, 0, 0))
    sd = ImageDraw.Draw(seal)
    sd.ellipse([8, 8, 172, 172], fill=SIGNAL, outline=INK, width=8)
    sd.text((90, 92), 'VS', font=card_face(76), fill=INK, anchor='mm')
    paste_tilted(img, seal.resize((96, 96), Image.LANCZOS), (305, 300), 10, blur=6)

    d = ImageDraw.Draw(img)
    x = 600
    d.text((x, 92), 'CAP DUEL', font=card_face(52), fill=WHITE)
    d.text((x, 168), 'Which cap', font=card_face(118), fill=WHITE)
    d.text((x, 278), 'is bigger?', font=card_face(118), fill=SIGNAL)
    d.text((x, 430), 'Two real tokens, ten seconds, one tap.', font=label_face(28, 500, 100), fill=WHITE)
    d.text((x, 472), 'Daily Duel · Free play · Meme only · Endless', font=label_face(24, 600, 100), fill=ON_MAT_SOFT)
    d.text((x, 540), 'ON SOLANA SEEKER', font=label_face(22, 800), fill=ON_MAT_SOFT)
    d.text((W - 60, 540), 'x.com/0xC00per', font=label_face(22, 700, 100), fill=SIGNAL, anchor='ra')
    img.convert('RGB').save(out, 'JPEG', quality=86, optimize=True, progressive=True)

if __name__ == '__main__':
    main(sys.argv[1])
