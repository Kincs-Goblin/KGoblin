"""KincsGoblin print artwork: from a flat-background picture without text to a checked DTG file.

  python scripts/grafika/grafika.py nyomda KEP.png KI.png [--sor "SZOVEG;szin;szelesseg;kozep;teteje" ...] [--ratet 0.03]
  python scripts/grafika/grafika.py ellenoriz FAJL.png [...]
  python scripts/grafika/grafika.py lap KI.png KEP.png [...]

Values come from docs/brand/style-bible.md, sections 4 and 6. Needs scripts/grafika/requirements.txt.
"""

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFont

W, H, DPI, MARGIN = 4500, 5100, 300, 60
CONTOUR = 54  # cream outline, 4.6 mm
CREAM, INK = (251, 244, 226), (3, 2, 2)
COLOURS = {"krem": CREAM, "arany": (226, 170, 44), "voros": (196, 34, 62)}
FONT = Path(__file__).parent / "font" / "Caprasimo-Regular.ttf"


def ellipse(n):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))


def smooth(mask, sigma):
    return cv2.GaussianBlur(mask.astype("float32"), (0, 0), sigma) > 0.5


def fill_holes(mask):
    n, lab = cv2.connectedComponents((~np.pad(mask, 1)).astype("uint8"), connectivity=4)
    return (lab != lab[0, 0])[1:-1, 1:-1]


def drop_small(mask, area):
    n, lab, stats, _ = cv2.connectedComponentsWithStats(mask.astype("uint8"), connectivity=8)
    return np.isin(lab, [i for i in range(1, n) if stats[i, 4] >= area])


def cut_figure(rgb):
    """Mask of the inked figure: without the flat background and without the cream outline the model drew."""
    h, w = rgb.shape[:2]
    k = w / 1817
    border = np.concatenate([rgb[:20].reshape(-1, 3), rgb[-20:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    if bg.min() > 232 or bg.max() < 60:
        sys.exit(f"A háttér ({bg.astype(int).tolist()}) túl közel van a krémhez vagy a feketéhez, világosszürke kell.")
    near = np.abs(cv2.GaussianBlur(rgb, (0, 0), 1.2 * k).astype(int) - bg).max(-1) < 22
    v = rgb.astype(int)
    cream = (v.min(-1) > 196) & (v[..., 0] - v[..., 2] >= 5) & (v[..., 0] - v[..., 2] < 62)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(near.astype("uint8"), connectivity=4)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    out = np.zeros((h, w), bool)
    p = int(9 * k)
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if i not in edge and area < 1500 * k * k:
            continue
        box = (slice(max(y - p, 0), y + bh + p), slice(max(x - p, 0), x + bw + p))
        m = lab[box] == i
        ring = (cv2.dilate(m.astype("uint8"), np.ones((2 * p + 1,) * 2)) > 0) & ~m
        # a real gap is surrounded by the cream outline, grey steel is not
        flat = rgb[box][m].std(0).max() < 8 and np.abs(np.median(rgb[box][m], axis=0) - bg).max() < 9
        if i in edge or (flat and cream[box][ring].mean() > 0.55):
            out[box] |= m
    # peel the cream outline: cream that touches the background, up to about twice its usual width
    dist = cv2.distanceTransform((~out).astype("uint8"), cv2.DIST_L2, 5)
    n, lab = cv2.connectedComponents((cream | near).astype("uint8") * (~out), connectivity=4)
    rim = np.unique(lab[(dist > 0) & (dist < 6 * k)])
    out |= np.isin(lab, rim[rim > 0]) & (dist < 50 * k)
    figure = ~smooth(out, 1.5 * k)
    return drop_small(figure, 900 * k * k), bg


def letter_line(text, width):
    font = ImageFont.truetype(str(FONT), 1000)
    blank = font.getmask("\uffff").getbbox(), bytes(font.getmask("\uffff"))
    missing = [c for c in text if not c.isspace() and (font.getmask(c).getbbox(), bytes(font.getmask(c))) == blank]
    if missing:
        sys.exit(f"A házi betűben nincs ilyen karakter: {' '.join(missing)}. A feliratot át kell fogalmazni.")
    x0, y0, x1, y1 = font.getbbox(text)
    font = ImageFont.truetype(str(FONT), int(1000 * width / (x1 - x0)))
    x0, y0, x1, y1 = font.getbbox(text)
    im = Image.new("L", (x1 - x0, y1 - y0), 0)
    ImageDraw.Draw(im).text((-x0, -y0), text, font=font, fill=255)
    return np.asarray(im) > 127


def tone(rgb):
    """DTG on dark fabric prints darker and duller: lift the mid tones, add some colour, keep black black."""
    s = cv2.bilateralFilter(rgb, 7, 14, 5)
    lab = cv2.cvtColor(s.astype("float32") / 255, cv2.COLOR_RGB2LAB)
    light = lab[..., 0] / 100
    lift = light + 0.055 * np.sin(np.pi * np.clip((light - 0.10) / 0.9, 0, 1))
    lab[..., 0] = 100 * np.clip(np.where(light < 0.10, light * 0.4, lift), 0, 1)
    lab[..., 1:] *= 1.12
    s = np.clip(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255, 0, 255)
    s = np.clip(s + 0.35 * (s - cv2.GaussianBlur(s, (0, 0), 3)), 0, 255).astype("uint8")
    s[s.max(-1) < 26] = INK
    return s


def build(src, lines, overlap):
    rgb = np.array(Image.open(src).convert("RGB"))
    fig, _ = cut_figure(rgb)
    ys, xs = np.nonzero(fig)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgb, fig = rgb[y0:y1, x0:x1].copy(), fig[y0:y1, x0:x1]
    # carry ink over the cut edge so that no background colour stays on it
    rim = fig & ~(cv2.erode(np.pad(fig, 1).astype("uint8"), ellipse(7))[1:-1, 1:-1] > 0)
    rgb[~fig | (rim & (rgb.min(-1) > 90))] = INK

    pad = MARGIN + CONTOUR
    aw, ah = W - 2 * pad, H - 2 * pad
    fh, fw = fig.shape
    gap = 0.012 * aw

    def layout(fig_w):
        k = fig_w / fw
        y = k * fh * (1 - overlap) if lines else k * fh
        boxes = []
        for text, colour, width, centre, top in lines:
            m = letter_line(text, int(width * fig_w))
            y = y if top is None else top * k * fh
            boxes.append((m, colour, centre * fig_w - m.shape[1] / 2, y))
            y += m.shape[0] + gap * 2.6
        stroke = max(int(0.10 * min(b[0].shape[0] for b in boxes)), 24) if boxes else 0
        left = min([0] + [b[2] - stroke for b in boxes])
        right = max([fig_w] + [b[2] + b[0].shape[1] + stroke for b in boxes])
        bottom = max([k * fh] + [b[3] + b[0].shape[0] + stroke for b in boxes])
        return k, boxes, stroke, left, right, bottom

    fig_w = aw * 0.9
    for _ in range(8):
        k, boxes, stroke, left, right, bottom = layout(fig_w)
        f = min(aw / (right - left), ah / bottom)
        if 0.995 < f < 1.0:
            break
        fig_w *= f * 0.998
    k, boxes, stroke, left, right, bottom = layout(fig_w)

    size = (round(fw * k), round(fh * k))
    art = tone(cv2.resize(rgb, size, interpolation=cv2.INTER_LANCZOS4 if k > 1 else cv2.INTER_AREA))
    mask = cv2.resize(fig.astype("float32"), size, interpolation=cv2.INTER_CUBIC) > 0.5
    canvas = np.zeros((H, W, 3), "uint8")
    canvas[:] = INK
    shape = np.zeros((H, W), bool)
    ox, oy = round((W - (right + left)) / 2), pad
    letters = np.zeros((H, W), bool)
    for m, colour, x, y in boxes:
        b = (slice(oy + round(y), oy + round(y) + m.shape[0]), slice(ox + round(x), ox + round(x) + m.shape[1]))
        canvas[b][m] = COLOURS[colour]
        letters[b] |= m
    if lines:
        backing = cv2.distanceTransform((~letters).astype("uint8"), cv2.DIST_L2, 5) < stroke
        shape |= fill_holes(cv2.morphologyEx(backing.astype("uint8"), cv2.MORPH_CLOSE, ellipse(61)) > 0)
    b = (slice(oy, oy + size[1]), slice(ox, ox + size[0]))
    region = np.zeros((H, W), bool)
    region[b] = mask
    canvas[region] = art[mask]
    shape |= region
    covered = float((letters & region).sum() / max(letters.sum(), 1))

    shape = drop_small(smooth(shape, 2.5), 6000)
    # gaps inside stay open (the shirt shows through), tiny ones are closed; the cream line runs outside only
    solid = shape | ~drop_small(~shape, 9000)
    canvas[solid & ~(cv2.erode(solid.astype("uint8"), ellipse(11)) > 0)] = INK  # clean ink edge, no leftover light pixels
    wide = smooth(cv2.distanceTransform((~solid).astype("uint8"), cv2.DIST_L2, 5) < CONTOUR, 6)
    outside = ~fill_holes(wide)
    line = cv2.distanceTransform((~outside).astype("uint8"), cv2.DIST_L2, 5) < CONTOUR * 1.6
    cream = wide & line & ~solid
    canvas[cream] = CREAM
    alpha = drop_small(solid | cream, 6000)
    out = np.dstack([canvas, alpha.astype("uint8") * 255])
    out[~alpha] = 0
    return out, covered


def save(arr, path):
    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    Image.fromarray(arr).save(path, dpi=(DPI, DPI), icc_profile=icc, optimize=True)


def knock_out_black(arr):
    """For black garments: the shirt itself is the black, so black ink is left out."""
    v = arr[..., :3].astype(int)
    dark = (arr[..., 3] > 0) & (v.max(-1) < 46)
    keep = smooth((arr[..., 3] > 0) & ~dark, 1.2)
    out = arr.copy()
    out[~drop_small(keep, 60)] = 0
    return out


def check(path):
    im = Image.open(path)
    fails, a = [], np.asarray(im)
    if im.mode != "RGBA":
        return {"fajl": Path(path).name, "rendben": False, "hibak": [f"RGBA kell, ez {im.mode}"]}
    if im.size != (W, H):
        fails.append(f"méret {im.size}, kell ({W}, {H})")
    if round(im.info.get("dpi", (0,))[0]) != DPI:
        fails.append("nem 300 DPI")
    if "icc_profile" not in im.info:
        fails.append("nincs sRGB-profil")
    alpha = a[..., 3]
    half = int(((alpha > 0) & (alpha < 255)).sum())
    if half:
        fails.append(f"{half} félátlátszó képpont")
    box = im.getchannel("A").getbbox() or (0, 0, 0, 0)
    if min(box[0], box[1], im.width - box[2], im.height - box[3]) < MARGIN - 2:
        fails.append(f"a grafika túl közel ér a szélhez: {box}")
    solid = alpha > 0
    specks = cv2.connectedComponentsWithStats(solid.astype("uint8"), connectivity=8)[2][1:, 4]
    if "fekete-ruhara" not in Path(path).name and (specks < 2000).any():
        fails.append(f"{int((specks < 2000).sum())} apró leszakadt folt")
    ink = (solid & (a[..., :3].max(-1) < 70)).astype("uint8")
    thin = ink.astype(bool) & ~(cv2.morphologyEx(ink, cv2.MORPH_OPEN, ellipse(8)) > 0)
    info = {
        "nyomat_cm": [round((box[2] - box[0]) / DPI * 2.54, 1), round((box[3] - box[1]) / DPI * 2.54, 1)],
        "vekony_vonal_szazalek": round(100 * thin.sum() / max(ink.sum(), 1), 1),
    }
    return {"fajl": Path(path).name, "rendben": not fails, "hibak": fails, **info}


def sheet(out, files):
    """Every picture on black at a glance, and below it 150 px wide in grey as seen from a distance."""
    font = ImageFont.truetype(str(FONT), 34)
    page = Image.new("RGB", (480 * len(files), 860), (21, 21, 23))
    draw = ImageDraw.Draw(page)
    for i, f in enumerate(files):
        im = Image.open(f).convert("RGBA")
        base = Image.new("RGBA", im.size, (21, 21, 23, 255))
        base.alpha_composite(im)
        base = base.convert("RGB")
        big = base.copy()
        big.thumbnail((460, 580))
        page.paste(big, (i * 480 + 10, 50))
        small = base.convert("L").resize((150, round(150 * im.height / im.width)), Image.LANCZOS)
        page.paste(small.convert("RGB"), (i * 480 + 165, 660))
        draw.text((i * 480 + 12, 4), str(i + 1), font=font, fill=(255, 220, 60))
    page.save(out)


def parse_line(text):
    part = [p.strip() for p in text.split(";")]
    if not part[0]:
        sys.exit("Üres a felirat egyik sora.")
    colour = part[1] if len(part) > 1 else "krem"
    if colour not in COLOURS:
        sys.exit(f"Ismeretlen szín: {colour}. Választható: {', '.join(COLOURS)}")
    num = [float(p) for p in part[2:]]
    return part[0].replace("'", "’"), colour, num[0] if num else 1.0, num[1] if len(num) > 1 else 0.5, num[2] if len(num) > 2 else None


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = cli.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("nyomda", help="nyomdai fájl készítése, ellenőrzéssel")
    p.add_argument("kep")
    p.add_argument("ki")
    p.add_argument("--sor", action="append", default=[], help='"SZOVEG;szin;szelesseg;kozep;teteje": szélesség és közép a rajz szélességéhez, a sor teteje a magasságához mérve')
    p.add_argument("--ratet", type=float, default=0.0, help="ennyivel ér a rajz a feliratra, a magasság arányában")
    p = sub.add_parser("ellenoriz", help="kész nyomdai fájlok gépi ellenőrzése")
    p.add_argument("fajl", nargs="+")
    p = sub.add_parser("lap", help="áttekintő lap fekete alapon, kicsiben és szürkében is")
    p.add_argument("ki")
    p.add_argument("fajl", nargs="+")
    a = cli.parse_args()
    if a.cmd == "lap":
        return sheet(a.ki, a.fajl)
    if a.cmd == "ellenoriz":
        results = [check(f) for f in a.fajl]
    else:
        arr, covered = build(a.kep, [parse_line(s) for s in a.sor], a.ratet)
        dark = str(Path(a.ki).with_name(Path(a.ki).stem + "-fekete-ruhara.png"))
        save(arr, a.ki)
        save(knock_out_black(arr), dark)
        results = [check(a.ki), check(dark)]
        results[0]["kitakart_betu_szazalek"] = round(100 * covered, 1)
        if covered > 0.005:
            results[0]["rendben"] = False
            results[0]["hibak"].append("a rajz kitakarja a feliratot")
    print(json.dumps(results, ensure_ascii=False, indent=2))
    sys.exit(0 if all(r["rendben"] for r in results) else 1)


if __name__ == "__main__":
    main()
