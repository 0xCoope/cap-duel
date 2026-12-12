"""Draws the dApp Store Editor's Choice graphic: 1200x1200, the Stat Card Showdown mat.

Two trading cards are dealt face up with their stats still face down, SOL against BONK, with the
yellow VS seal between them: the moment before the tap, under the wordmark. The store prints the
headline over the bottom third and a tag chip in the top-left corner, so both stay clear.
Run from the repo root: python tools/make_editors_choice.py <out.png>
"""
import math, sys
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, 'tools')
from make_og import (MAT, MAT_SHADE, MAT_DEEP, MAT_LINE, PAPER, PAPER_SHADE, INK, INK_SOFT, FOIL, SIGNAL, WHITE,
                     card_face, label_face, paste_tilted)

W = H = 1200
ART = 'android/app/src/main/res/drawable-nodpi/'

def mat():
    """The graphite mat, lit from just above the cards, with the card-back lattice fading in at the edges."""
    small = Image.new('RGB', (W // 4, H // 4))
    px = small.load()
    cx, cy, r = small.width / 2, small.height * .46, small.width * .78
    for y in range(small.height):
        for x in range(small.width):
            t = min(1, math.hypot(x - cx, y - cy) / r) ** 1.3
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(MAT, MAT_SHADE))
    img = small.resize((W, H), Image.BICUBIC).convert('RGBA')
    lattice = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lattice)
    for k in range(-H, W + H, 44):
        d.line([k, 0, k + H, H], fill=MAT_LINE + (255,), width=2)
        d.line([k, H, k + H, 0], fill=MAT_LINE + (255,), width=2)
    fade = Image.new('L', (W // 4, H // 4))
    fp = fade.load()
    for y in range(fade.height):
        for x in range(fade.width):
            t = min(1, math.hypot(x - fade.width / 2, y - fade.height * .46) / (fade.width * .72))
            fp[x, y] = round(40 * max(0, t - .45) / .55)  # only the corners carry a faint lattice
    lattice.putalpha(Image.eval(fade.resize((W, H), Image.BICUBIC), lambda v: v))
    img.alpha_composite(lattice)
    return img

def round_logo(path, size):
    logo = Image.open(path).convert('RGBA').resize((size, size), Image.LANCZOS)
    mask = Image.new('L', (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    logo.putalpha(mask.resize((size, size), Image.LANCZOS))
    return logo

def chip(d, x, y, text, s, filled):
    f = label_face(15 * s, 800)
    w = d.textlength(text, font=f) + 20 * s
    box = [x, y, x + w, y + 30 * s]
    if filled:
        d.rounded_rectangle(box, radius=6 * s, fill=PAPER_SHADE)
    else:
        d.rounded_rectangle(box, radius=6 * s, outline=INK, width=2 * s)
    d.text((x + w / 2, y + 15 * s), text, font=f, fill=INK, anchor='mm')
    return x + w + 8 * s

def trading_card(w, h, symbol, name, logo_file, chips, picked=False):
    """The game's stat card: symbol, an art window with the token logo, name, hint chips, stats face down."""
    s = 2
    card = Image.new('RGBA', (w * s, h * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    edge, edge_w = (SIGNAL, 7) if picked else (FOIL, 4)
    d.rounded_rectangle([0, 0, w * s - 1, h * s - 1], radius=24 * s, fill=PAPER, outline=edge, width=edge_w * s)
    pad = 22 * s
    d.text((pad, 16 * s), symbol, font=card_face(64 * s), fill=INK)
    if picked:
        f = label_face(15 * s, 800)
        tw = d.textlength('YOUR PICK', font=f) + 22 * s
        x1 = w * s - pad
        d.rounded_rectangle([x1 - tw, 30 * s, x1, 62 * s], radius=6 * s, fill=SIGNAL)
        d.text((x1 - tw / 2, 46 * s), 'YOUR PICK', font=f, fill=INK, anchor='mm')
    win = [pad, 100 * s, w * s - pad, 100 * s + (w * s - 2 * pad) * 0.78]
    d.rounded_rectangle(win, radius=18 * s, fill=PAPER_SHADE, outline=FOIL, width=2 * s)
    dots = Image.new('RGBA', card.size, (0, 0, 0, 0))  # the halftone of the art window
    dd = ImageDraw.Draw(dots)
    for yy in range(int(win[1]) + 10 * s, int(win[3]) - 6 * s, 14 * s):
        for xx in range(int(win[0]) + 10 * s, int(win[2]) - 6 * s, 14 * s):
            dd.ellipse([xx, yy, xx + 3 * s, yy + 3 * s], fill=(0xC3, 0xC6, 0xCC, 255))
    clip = Image.new('L', card.size, 0)
    ImageDraw.Draw(clip).rounded_rectangle([win[0] + 4 * s, win[1] + 4 * s, win[2] - 4 * s, win[3] - 4 * s], radius=14 * s, fill=255)
    card.paste(dots, (0, 0), Image.composite(dots.split()[3], Image.new('L', card.size, 0), clip))
    d = ImageDraw.Draw(card)
    ls = int((win[3] - win[1]) * 0.62)
    lx, ly = int((win[0] + win[2]) / 2 - ls / 2), int((win[1] + win[3]) / 2 - ls / 2)
    shadow = Image.new('RGBA', card.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([lx + 4 * s, ly + 14 * s, lx + ls + 4 * s, ly + ls + 14 * s], fill=(20, 22, 26, 70))
    card.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(10 * s)))
    card.alpha_composite(round_logo(ART + logo_file, ls), (lx, ly))
    d = ImageDraw.Draw(card)
    y = int(win[3]) + 16 * s
    d.text((pad, y), name, font=label_face(24 * s, 600, 100), fill=INK)
    y += 40 * s
    x = pad
    for i, c in enumerate(chips):
        x = chip(d, x, y, c, s, filled=i > 0)
    y += 48 * s
    for i, (label, bw) in enumerate([('MARKET CAP', 120), ('PRICE', 92)]):
        row_h = 44 * s if i == 0 else 38 * s
        if i == 0:
            d.rounded_rectangle([pad - 6 * s, y, w * s - pad + 6 * s, y + row_h], radius=9 * s, fill=PAPER_SHADE)
        cy = y + row_h / 2
        d.text((pad + 6 * s, cy), label, font=label_face(16 * s, 800), fill=INK_SOFT, anchor='lm')
        bx = w * s - pad - bw * s
        bh = 24 * s  # a face-down stat: a hatched mat bar, like the card back
        bar = Image.new('RGBA', (bw * s, bh), MAT_DEEP + (255,))
        bd = ImageDraw.Draw(bar)
        for k in range(-bh, bw * s, 10 * s):
            bd.line([k, bh, k + bh, 0], fill=MAT_LINE, width=2 * s)
        mask = Image.new('L', bar.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, bar.width - 1, bh - 1], radius=5 * s, fill=255)
        card.paste(bar, (int(bx), int(cy - bh / 2)), mask)
        y += row_h + 4 * s
    return card.resize((w, h), Image.LANCZOS)

def main(out):
    # The store lays the headline over the bottom third and the tag chip in the top-left corner,
    # so the cards sit high and the bottom of the mat stays clear for the headline.
    img = mat()
    paste_tilted(img, trading_card(370, 570, 'SOL', 'Solana', 'token_solana.webp', ['SOLANA', 'L1']), (412, 592), -7, blur=22)
    paste_tilted(img, trading_card(370, 570, 'BONK', 'Bonk', 'token_bonk.webp', ['SOLANA', 'MEME'], picked=True),
                 (788, 578), 6, blur=22)
    seal = Image.new('RGBA', (400, 400), (0, 0, 0, 0))
    sd = ImageDraw.Draw(seal)
    sd.ellipse([14, 14, 386, 386], fill=SIGNAL, outline=INK, width=18)
    sd.text((200, 206), 'VS', font=card_face(170), fill=INK, anchor='mm')
    paste_tilted(img, seal.resize((176, 176), Image.LANCZOS), (600, 540), -10, blur=8)
    d = ImageDraw.Draw(img)
    d.text((W / 2, 206), 'CAP DUEL', font=card_face(80), fill=WHITE, anchor='mm')
    img.convert('RGB').save(out, 'PNG', optimize=True)

if __name__ == '__main__':
    main(sys.argv[1])
