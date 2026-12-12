"""Android launcher icons and splash screens for the OCCPL Courier app.

    python3 mobile/icon/make-icons.py

With mobile/icon/logo.png (square, at least 512 px, transparent or white background) the logo goes on a white tile,
and the splash shows mobile/icon/logo-full.png (the logo with its name, any shape) when there is one;
without it, an "OCCPL" lettermark on the brand gradient (the web app's --occpl-gradient-brand). Writes every density of
ic_launcher, ic_launcher_round, the adaptive-icon foreground and background colour, and the splash images. Needs Pillow.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
RES = HERE.parent / 'android' / 'app' / 'src' / 'main' / 'res'
LOGO = HERE / 'logo.png'
LOGO_FULL = HERE / 'logo-full.png'
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
GRADIENT = [(0.0, (0xE0, 0x25, 0x50)), (0.55, (0xB3, 0x12, 0x3A)), (1.0, (0x7A, 0x0E, 0x33))]
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
BIG = 1024


def gradient(w, h):
    img = Image.new('RGB', (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = min(1.0, max(0.0, (0.25 * x / w + 0.75 * y / h)))
            for (t0, c0), (t1, c1) in zip(GRADIENT, GRADIENT[1:]):
                if t0 <= t <= t1:
                    f = (t - t0) / (t1 - t0)
                    px[x, y] = tuple(round(a + (b - a) * f) for a, b in zip(c0, c1))
                    break
    return img


def art(size, fill=0.6):
    """The artwork alone (no tile), transparent. 60% of the canvas keeps it in the adaptive icon's safe zone; the plain
    square and round icons are not cropped, so they draw the logo larger."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    if LOGO.exists():
        logo = Image.open(LOGO).convert('RGBA')
        logo.thumbnail((int(size * fill), int(size * fill)), Image.LANCZOS)
        img.alpha_composite(logo, ((size - logo.width) // 2, (size - logo.height) // 2))
        return img
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, int(size * 0.17))
    text = 'OCCPL'
    box = d.textbbox((0, 0), text, font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    d.text(((size - w) / 2 - box[0], size * 0.43 - h / 2 - box[1]), text, font=font, fill='white')
    bar = int(size * 0.035)
    d.rounded_rectangle([size * 0.3, size * 0.58, size * 0.7, size * 0.58 + bar], radius=bar // 2, fill=(255, 255, 255, 220))
    return img


def background(size):
    return Image.new('RGB', (size, size), 'white') if LOGO.exists() else gradient(size, size)


def tile(size, round_=False):
    full = background(BIG).convert('RGBA')
    full.alpha_composite(art(BIG, 0.78 if LOGO.exists() else 0.6))
    mask = Image.new('L', (BIG, BIG), 0)
    md = ImageDraw.Draw(mask)
    if round_:
        md.ellipse([0, 0, BIG - 1, BIG - 1], fill=255)
    else:
        md.rounded_rectangle([0, 0, BIG - 1, BIG - 1], radius=int(BIG * 0.18), fill=255)
    out = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0))
    out.paste(full, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)


def splash(w, h):
    img = background(max(w, h)).crop((0, 0, w, h)).convert('RGBA') if LOGO.exists() else gradient(w, h).convert('RGBA')
    if LOGO_FULL.exists():
        full = Image.open(LOGO_FULL).convert('RGBA')
        full.thumbnail((int(w * 0.7), int(h * 0.45)), Image.LANCZOS)
        img.alpha_composite(full, ((w - full.width) // 2, (h - full.height) // 2))
        return img.convert('RGB')
    side = int(min(w, h) * 0.6)
    a = art(BIG).resize((side, side), Image.LANCZOS)
    img.alpha_composite(a, ((w - side) // 2, (h - side) // 2))
    return img.convert('RGB')


def main():
    big_art = art(BIG)
    for name, k in DENSITIES.items():
        d = RES / f'mipmap-{name}'
        d.mkdir(parents=True, exist_ok=True)
        tile(round(48 * k)).save(d / 'ic_launcher.png')
        tile(round(48 * k), round_=True).save(d / 'ic_launcher_round.png')
        big_art.resize((round(108 * k), round(108 * k)), Image.LANCZOS).save(d / 'ic_launcher_foreground.png')
    colour = '#FFFFFF' if LOGO.exists() else '#B3123A'
    (RES / 'values' / 'ic_launcher_background.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="ic_launcher_background">{colour}</color>\n</resources>\n')
    # Adaptive icons draw on a flat colour; the lettermark wants its gradient, so it gets a bitmap background.
    for name, k in DENSITIES.items():
        background(round(108 * k)).save(RES / f'mipmap-{name}' / 'ic_launcher_background.png')
    for f in sorted(RES.glob('drawable*/splash.png')):
        w, h = Image.open(f).size
        splash(w, h).save(f)
    print(f'Icons and splash written ({"logo.png" if LOGO.exists() else "OCCPL lettermark"}).')


if __name__ == '__main__':
    main()
