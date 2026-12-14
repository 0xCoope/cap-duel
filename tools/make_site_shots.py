"""Makes the landing page's game strip (hosted/worker/shots.mjs) from three raw 1080x2400 phone captures.

Each capture loses the status and gesture bars and becomes a 480px-wide WebP, kept in the module as base64
so the Worker can serve it without a bucket. Run from the repo root:
  python tools/make_site_shots.py <question.png> <reveal.png> <result.png>
"""
import base64, io, sys
from PIL import Image

NAMES = ('question', 'reveal', 'result')
WIDTH = 480

def shot(path):
    im = Image.open(path).convert('RGB')
    im = im.crop((0, 100, im.width, im.height - 40))  # below the status bar's glyphs, above the gesture bar
    im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
    out = io.BytesIO()
    im.save(out, 'WEBP', quality=78, method=6)
    return im.size, base64.b64encode(out.getvalue()).decode()

if __name__ == '__main__':
    shots = [shot(path) for path in sys.argv[1:4]]
    assert len(shots) == 3 and len({size for size, _ in shots}) == 1, 'three captures of one size'
    (w, h) = shots[0][0]
    with open('hosted/worker/shots.mjs', 'w') as f:
        f.write("// The landing page's three game captures (WebP), made by tools/make_site_shots.py. Regenerate there, not by hand.\n")
        f.write(f'export const SHOT_WIDTH = {w}, SHOT_HEIGHT = {h};\n')
        f.write('export const SHOTS = {\n' + ''.join(f"  {name}:'{data}',\n" for name, (_, data) in zip(NAMES, shots)) + '};\n')
    print([len(data) * 3 // 4 for _, data in shots])
