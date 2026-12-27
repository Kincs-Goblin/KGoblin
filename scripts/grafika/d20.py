"""A correct d20 in the KincsGoblin drawing style, seen with the 1 or the 20 upright.

  python scripts/grafika/d20.py KI.png --lap 20 [--meret 900] [--szin 31,110,74]   one die, transparent
  python scripts/grafika/d20.py --referencia KI.png                               the reference sheet of the skill
  python scripts/grafika/d20.py --teszt                                           self test only

The numbering is the table in rpg-lexikon.md, section 2. The self test runs before every drawing.
"""

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = Path(__file__).parent / "font" / "Caprasimo-Regular.ttf"
INK, GOLD, EDGE, NUMBER = (3, 2, 2), (226, 170, 44), (150, 104, 36), (251, 244, 226)

# neighbours of every face clockwise, seen from outside
RING = {
    20: (2, 14, 8), 19: (3, 9, 1), 18: (4, 2, 5), 17: (3, 7, 10), 16: (3, 8, 6), 15: (5, 12, 7), 14: (6, 20, 4),
    13: (11, 5, 1), 12: (15, 2, 10), 11: (9, 4, 13), 10: (12, 8, 17), 9: (11, 19, 6), 8: (20, 16, 10), 7: (15, 17, 1),
    6: (16, 14, 9), 5: (15, 13, 18), 4: (11, 14, 18), 3: (16, 19, 17), 2: (18, 20, 12), 1: (13, 7, 19),
}  # fmt: skip
VIEW = {
    1: dict(mid=1, ul=7, ur=19, low=13, tl=17, tr=3, l=15, r=9, bl=5, br=11),
    20: dict(mid=20, ul=2, ur=14, low=8, tl=18, tr=4, l=12, r=6, bl=10, br=16),
}
# face: left base, right base, apex, as the reader of the numeral sees it; every numeral stands towards the centre
FACES = {
    "mid": "Q R P", "ul": "Q P UL", "ur": "P R UR", "low": "R Q B", "tl": "UL P T",
    "tr": "P UR T", "l": "Q UL LL", "r": "UR R LR", "bl": "B Q LL", "br": "R B LR",
}  # fmt: skip
POINTS = dict(T=(0, -1), UR=(0.866, -0.5), LR=(0.866, 0.5), B=(0, 1), LL=(-0.866, 0.5), UL=(-0.866, -0.5), P=(0, -0.62), Q=(-0.537, 0.31), R=(0.537, 0.31))
TONE = dict(mid=1.0, ul=0.92, ur=0.84, tl=0.80, tr=0.72, l=0.66, r=0.56, low=0.62, bl=0.50, br=0.42)
SIZE = dict(mid=0.42, ul=0.34, ur=0.32, low=0.34, l=0.30, r=0.32, tl=0.30, tr=0.32, bl=0.30, br=0.30)


def same_turn(a, b):
    return any(tuple(a[(i + k) % 3] for i in range(3)) == tuple(b) for k in range(3))


def self_test():
    assert sorted(RING) == list(range(1, 21))
    for face, around in RING.items():
        assert len(set(around)) == 3
        for other in around:
            assert face in RING[other], (face, other)
    dist = {face: {face: 0} for face in RING}
    for face, seen in dist.items():
        queue = [face]
        for at in queue:
            for nxt in RING[at]:
                if nxt not in seen:
                    seen[nxt] = seen[at] + 1
                    queue.append(nxt)
        assert max(seen, key=seen.get) == 21 - face and seen[21 - face] == 5, face
    for view in VIEW.values():
        turns = {"mid": "ul ur low", "ul": "tl mid l", "ur": "tr r mid", "low": "mid br bl"}
        for pos, around in turns.items():
            assert same_turn(RING[view[pos]], [view[k] for k in around.split()]), view[pos]


def triangle(points, face):
    t = [np.array(points[k], float) for k in FACES[face].split()]
    a, b = t[1] - t[0], t[2] - t[0]
    assert a[0] * b[1] - a[1] * b[0] < 0, ("tükrözött lap", face)
    return t


def numeral(im, tri, text, size, colour):
    side = 900
    height = side * 3**0.5 / 2
    glyph = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    font = ImageFont.truetype(str(FONT), int(side * size))
    ImageDraw.Draw(glyph).text((side / 2, height * 0.68), text, font=font, anchor="mm", fill=colour, stroke_width=int(side * 0.028), stroke_fill=INK)
    template = np.array([[0, height, 1], [side, height, 1], [side / 2, 0, 1]], float)
    to_image = np.vstack([np.linalg.solve(template, np.array(tri)).T, [0, 0, 1]])
    coeff = np.linalg.inv(to_image)[:2].ravel()
    layer = glyph.transform(im.size, Image.AFFINE, tuple(coeff), Image.BICUBIC)
    im.alpha_composite(layer)


def die(view, size=900, base=(31, 110, 74)):
    self_test()
    scale = 2
    radius, pad = size * scale / 2, int(size * scale * 0.05)
    width = int(2 * radius + 2 * pad)
    points = {k: (width / 2 + x * radius, width / 2 + y * radius) for k, (x, y) in POINTS.items()}
    im = Image.new("RGBA", (width, width), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    hexagon = [points[k] for k in "T UR LR B LL UL".split()]
    draw.polygon(hexagon, fill=INK)
    draw.line(hexagon + hexagon[:2], fill=INK, width=int(radius * 0.11), joint="curve")
    for face, tone in TONE.items():
        t = triangle(points, face)
        colour = tuple(int(v * tone) for v in base)
        draw.polygon([tuple(p) for p in t], fill=colour)
        shade = [t[0], t[1], t[0] + (t[1] - t[0]) * 0.62 + (t[2] - t[0]) * 0.10]
        draw.polygon([tuple(p) for p in shade], fill=tuple(int(v * 0.72) for v in colour))
    for line, colour in ((0.066, INK), (0.044, EDGE), (0.032, GOLD)):
        for face in FACES:
            t = [tuple(p) for p in triangle(points, face)]
            draw.line(t + t[:2], fill=colour, width=int(radius * line), joint="curve")
    for face, number in VIEW[view].items():
        text = f"{number}." if number in (6, 9) else str(number)
        numeral(im, triangle(points, face), text, SIZE[face], NUMBER)
    return im.resize((width // scale, width // scale), Image.LANCZOS)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument("ki", nargs="?")
    cli.add_argument("--lap", type=int, choices=(1, 20), default=20)
    cli.add_argument("--meret", type=int, default=900)
    cli.add_argument("--szin", default="31,110,74")
    cli.add_argument("--referencia")
    cli.add_argument("--teszt", action="store_true")
    a = cli.parse_args()
    self_test()
    if a.referencia:
        page = Image.new("RGB", (1500, 780), (255, 255, 255))
        for i, view in enumerate((1, 20)):
            d = die(view, 680)
            page.paste(d, (i * 750 + 5, 15), d)
        page.quantize(64).save(a.referencia, optimize=True)
    elif a.ki:
        die(a.lap, a.meret, tuple(int(v) for v in a.szin.split(","))).save(a.ki, optimize=True)
    elif not a.teszt:
        cli.error("adj meg kimeneti fájlt, vagy használd a --teszt kapcsolót")
    print("d20: a számozás rendben")


if __name__ == "__main__":
    main()
