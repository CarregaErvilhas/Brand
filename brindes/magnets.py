#!/usr/bin/env python3
"""Build the fridge magnets cut to shape: imanes/*.pdf and imanes/previsao.png, with the drawing and PDF code of stickers.py.

  uv run --python 3.13 --with-requirements requirements.txt python magnets.py [id ...]

Not the keychains without the hole: the shapes are full, so nothing thin bends or breaks, and the address is larger. The
mascot comes out of a bowl that carries the address. AGENTS.md says what to keep when changing them.
"""
import math
import re
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union

import build as kc
import stickers as st
from stickers import PINK, U, WHITE, mascot, shape, solid

OUT = kc.HERE / 'imanes'
PAGE, CUT = 64, 60
SIZE = 58     # longest side of the magnet, mm
BORDER = 1.8  # least plain border around the art, mm: the shop's cut may wander
STRONG = 9    # nothing in the outline is narrower than this, mm

INK = kc.INK
OHMI = '#22c55e', '#16a34a', '#14532d'  # body, arms, outline
MOUTH = 24  # Cabo Solto's smirk, in ../grupo/cabosolto.svg
st.CMYK |= {'#5f1233': (40, 100, 50, 50), '#7a2614': (25, 88, 100, 42), '#0a3350': (100, 72, 38, 44), '#b4def7': (28, 4, 0, 0)}


def words(parts, x0, x1, y, track=.08):
    """One line of lettering, from x0 to x1, centred on y."""
    return [(g, c, None) for g, c in kc.path_text(LineString([(x0, y), (x1, y)]), parts, track=track)]


def address(sub, x0, x1, y0, y1, wide=None):
    """The address in two lines: the subdomain large, in yellow, and the domain below, across the whole width. wide: where the subdomain ends."""
    return words([(sub + '.', st.YELLOW)], x0 if wide else x0 + 30, wide or x1 - 30, y0) + words([(kc.DOMAIN, WHITE)], x0, x1, y1)


def keyline(art):
    return kc.P(kc.fill_holes(art.buffer(4, 32))), WHITE, None


def turned(regs, angle, at):
    """Rotated. A shine keeps its box: at these angles it cannot be told."""
    return [(kc.P(affinity.rotate(g, angle, origin=at)), c, s) for g, c, s in regs]


# ---------- the designs ----------
def carro():
    """He drives on the road that is his address."""
    regs = [r[:3] for r in kc.visible(kc.carro()[0])] + st.press_card()
    art = shape(regs)
    under = kc.P(kc.fill_holes(art).difference(art.buffer(-.1)).union(box(40, 200, 220, 280)))  # the ground seen between the wheels
    return [(kc.P(kc.fill_holes(art.buffer(4, 32))), WHITE, None), (under, '#ffe8d2', None)] + regs, '#7a2614', solid(art.buffer(16, 32), 38, 20)


def ohmigo():
    """He is the assistant you ask, so the address is what he says. Taller and slimmer than in ../grupo/, in the same greens."""
    body = kc.P(box(58, 14, 202, 256).buffer(-52).buffer(52, 32))
    behind, front = [], []
    for g, c, s in mascot('ohmigo'):
        if c in ('#94a3b8', '#cbd5e1'):  # the pins
            behind.append((kc.P(affinity.translate(g, 0, -42)), c, None))
        elif c == '#16a34a':  # the arms, closer to the slimmer body
            for p in kc.polys(g):
                left = p.centroid.x < 130
                behind.append((kc.P(affinity.translate(p, 9 if left else -9, -20 if left else -34)), OHMI[1], None))
        elif c == '#22c55e' and not s:  # the hand that waves
            behind.append((kc.P(affinity.translate(g, -9, -34)), OHMI[0], None))
        elif c not in ('#22c55e', kc.CABLE):
            front += [(kc.P(affinity.translate(p, 0, -36 if p.centroid.y < 180 else -20)), c, None) for p in kc.polys(g)]
    regs = [*behind, (body, OHMI[0], body.bounds), *front]
    bubble = kc.P(box(-12, 244, 272, 332).buffer(-20).buffer(20, 32).union(Polygon([(208, 260), (254, 260), (236, 202)])).buffer(3, 32).buffer(-3, 32))
    art = shape(regs).union(bubble)
    return [keyline(art), *regs, (kc.P(bubble.buffer(4, 32)), WHITE, None), (bubble, INK, None), *address('ohmigo', 6, 254, 271, 309)], OHMI[2], solid(art.buffer(19, 32), 40, 20)


def nap():
    """The pin stands on a folded map."""
    folds = [(-14, 0), (82, 13), (178, 0), (274, 13)]
    def panel(k, top, bottom):
        (xa, ya), (xb, yb) = folds[k:k + 2]
        return Polygon([(xa, top + ya), (xb, top + yb), (xb, bottom + yb), (xa, bottom + ya)])
    land = [(kc.P(panel(k, 192, 256)), ('#d6eefc', '#b4def7', '#d6eefc')[k], None) for k in range(3)]
    title = [(kc.P(panel(k, 256, 350)), ('#0b3b5c', '#0a3350', '#0b3b5c')[k], None) for k in range(3)]
    streets = [[(-20, 236), (60, 226), (112, 268)], [(30, 185), (44, 275)], [(168, 268), (214, 220), (280, 230)], [(226, 185), (240, 280)]]
    lines = unary_union([LineString(q).buffer(4.5, join_style='round') for q in streets]).intersection(shape(land))
    regs, sheet = mascot('nap'), shape(land + title)
    pin = shape(regs)
    art = pin.union(sheet)
    return [keyline(art), *land, (kc.P(lines), WHITE, None), *title, keyline(pin), *regs, *address('postos', 6, 254, 299, 335)], '#0b3b5c', solid(art.buffer(20, 32), 40, 26)


def oop():
    regs, _, _, extra = kc.oop()  # extra is the arc under the address and behind the flash
    drawn = unary_union([r[0] for r in regs if not r[4]])
    return [r[:3] for r in kc.visible(regs)], '#15201c', solid(drawn.buffer(9, 32).union(extra.buffer(7, 32)), 26, 14)


def ceme():
    """He compares prices, so he holds a price tag."""
    regs = mascot('ceme')
    tag = Polygon([(-14, 306), (22, 262), (276, 262), (276, 352), (22, 352)]).buffer(-8).buffer(8, 32)
    hole = Point(14, 306).buffer(6)
    string = LineString([(14 - 16 * math.sin(math.pi * t) + 14 * t, 306 - 78 * t) for t in np.linspace(0, 1, 40)]).buffer(2.4)
    coin = Point(228, 291).buffer(19)
    sign = kc.glyphs('€')[0][0][0]
    x0, y0, x1, y1 = sign.bounds
    euro = kc.P(affinity.translate(affinity.scale(sign, 24 / (y1 - y0), 24 / (y1 - y0), origin='center'), 228 - (x0 + x1) / 2, 291 - (y0 + y1) / 2))
    art = shape(regs).union(tag).union(string)
    return ([keyline(art), *regs, (kc.P(tag.buffer(4, 32)), WHITE, None), (tag, '#831843', None), (kc.P(hole), WHITE, None), (kc.P(string), '#ca8a04', None),
             (kc.P(coin), st.YELLOW, None), (euro, '#831843', None), *address('ceme', 32, 264, 291, 330, 170)], '#5f1233', solid(art.buffer(18, 32), 40, 20))


def cabosolto():
    """A loose cable on the hunt: tilted, grinning, out of a comic burst that shouts the game's hashtag."""
    n, cx, cy = 13, 150, 150
    star = Polygon([(cx + r * math.sin(t), cy - r * math.cos(t)) for k in range(2 * n) for r, t in [((192, 164)[k % 2], math.pi * k / n)]]).buffer(-5).buffer(5, 32)
    regs = [r for r in mascot('cabosolto', skip=(MOUTH,))]
    grin = Polygon([(104, 150), (164, 140), (160, 160), (146, 174), (126, 174), (112, 166)]).buffer(-3).buffer(5, 32)
    teeth = kc.P(grin.intersection(Polygon([(98, 146), (170, 134), (170, 147), (98, 160)])))
    tongue = kc.P(grin.intersection(Point(140, 180).buffer(15)))
    regs += [(kc.P(grin.buffer(3.5, 32)), INK, None), (kc.P(grin), '#7f1d1d', None), (tongue, PINK, None), (teeth, WHITE, None)]
    regs = st.fit(turned(regs, -9, (132, 140)), .96, 146 - .96 * 132, 185 - .96 * 140)
    shout = [(g, INK, None) for g, *_ in kc.path_text(kc.arc(cx, cy, 138, -78, 60), [('#CaçaAosPostos', INK)], track=.06)]
    assert shape(regs).distance(shape(shout)) > 5, 'Cabo Solto is too close to the hashtag'
    sign = affinity.rotate(box(-18, 280, 318, 374).buffer(-12).buffer(12, 32), -4)
    text = turned(address('cabosolto', 4, 296, 309, 350), -4, sign.centroid)
    art = star.union(sign).union(shape(regs))
    return ([keyline(art), (kc.P(star), st.YELLOW, None), *[(g, c, None) for g, c, _ in shout], keyline(shape(regs)), *regs,
             (kc.P(sign.buffer(4, 32)), WHITE, None), (kc.P(sign), '#0b3d3c', None), *text], '#072b2b', solid(art.buffer(20, 32), 30, 29))


def renovaveis():
    """The address floats on the water he turns over."""
    regs = mascot('renovaveis', skip=(1, 2, 3))  # his own water is too shallow for the address
    x = np.linspace(2, 278, 300)
    def sea(y, amp, phase):
        top = Polygon([*zip(x, y + amp * np.sin(x / 11 + phase)), (278, 338), (2, 338)])
        return kc.P(top.buffer(-9).buffer(9, 32))
    back, front = sea(268, 4, 0), sea(280, 4, 2.4)
    letters = [(g, c, None) for g, c in kc.path_text(LineString([(20, 311), (260, 311)]), [('renovaveis.net', WHITE)], track=.08)]
    art = shape(regs).union(back).union(front)
    halo = kc.P(kc.fill_holes(art.buffer(4, 32)))
    sky = kc.P(box(30, 205, 245, 272).intersection(halo.buffer(-4)))
    return [(halo, WHITE, None), (sky, '#d9f0fb', None), *regs, (back, '#0ea5e9', None), (front, '#0284c7', None), *letters], '#365314', solid(art.buffer(18, 32), 40, 20)


MAGNETS = {
    'carro': ('o-carro-eletrico', 'O Carro Elétrico', carro), 'ohmigo': ('ohmigo', 'Ohmi', ohmigo), 'nap': ('postos-pt', 'Postos PT', nap), 'oop': ('pic', 'Pic', oop),
    'ceme': ('ceme', 'Comparador CEME', ceme), 'cabosolto': ('cabo-solto', 'Cabo Solto', cabosolto), 'renovaveis': ('renovaveis', 'Renováveis', renovaveis),
}


def produce(mid):
    slug, title, draw = MAGNETS[mid]
    regs, dark, plate = draw()
    x0, y0, x1, y1 = plate.bounds
    k = SIZE * U / max(x1 - x0, y1 - y0)
    regs = st.fit([(kc.P(plate), dark, None)] + regs, k, -k * (x0 + x1) / 2, -k * (y0 + y1) / 2)
    plate, art = kc.polys(regs[0][0]), shape(regs[1:])
    assert len(plate) == 1, f'{mid}: the magnet is not one piece'
    plate, name = plate[0], f'{slug}-iman-60'
    border = plate.exterior.distance(art) / U
    assert plate.contains(art) and border >= BORDER, f'{mid}: only {border:.2f} mm of border'
    r = STRONG / 2 * U
    core = plate.buffer(-r, 32)
    # A thin neck between two wide parts loses no area below, but it splits the core.
    assert len(kc.polys(core)) == 1, f'{mid}: the outline has a neck narrower than {STRONG} mm'
    # A corner sharper than r leaves a sliver here; a thin limb leaves a whole piece.
    thin = max((p.area for p in kc.polys(plate.difference(core.buffer(r + .02 * U, 32)))), default=0) / U ** 2
    assert thin < 2, f'{mid}: a {thin:.1f} mm2 piece of the outline is narrower than {STRONG} mm'
    m = re.search(r'stop-opacity="([.\d]+)"/>\s*<stop offset="([.\d]+)"', kc.source(mid))
    path = OUT / f'{name}.pdf'
    st.write_pdf(path, regs, PAGE, CUT, f'{title}, íman', (float(m[1]), float(m[2])) if m else (0, .5))
    st.check(name, path, PAGE, CUT)
    w, h = (plate.bounds[2] - plate.bounds[0]) / U, (plate.bounds[3] - plate.bounds[1]) / U
    return f'{name}: {w:.0f} x {h:.0f} mm, border {border:.1f} mm', title, st.render(path, 400), plate


def preview(results, dpi=200):
    """The magnets as cut, all at one scale, on a fridge door."""
    def px(mm):
        return round(mm * dpi / 25.4)
    sheet = Image.new('RGB', (px(4 * 68 + 4), px(2 * 74 + 2)), '#dfe3e8')
    draw, font = ImageDraw.Draw(sheet), kc.nunito(800, px(4.4))
    size = px(PAGE)
    for n, (_, title, im, plate) in enumerate(results):
        x, y = 4 + n % 4 * 68 + n // 4 * 34, 2 + n // 4 * 74
        mask = Image.new('L', (size * 4,) * 2)
        ImageDraw.Draw(mask).polygon([((a / U + PAGE / 2) / PAGE * size * 4, (b / U + PAGE / 2) / PAGE * size * 4) for a, b in plate.exterior.coords], fill=255)
        mask = mask.resize((size, size), Image.LANCZOS)
        sheet.paste('#a9b1bb', (px(x) + 6, px(y) + 8), mask)
        sheet.paste(im.resize((size, size), Image.LANCZOS), (px(x), px(y)), mask)
        draw.text((px(x + 32), px(y + 64)), title, INK, font, anchor='ma')
    sheet.save(OUT / 'previsao.png', optimize=True)


def main(ids):
    unknown = set(ids) - set(MAGNETS)
    if unknown:
        sys.exit(f'unknown id {", ".join(sorted(unknown))} (use {", ".join(MAGNETS)})')
    OUT.mkdir(exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(produce, ids or MAGNETS))
    for line, *_ in results:
        print(line)
    if not ids:
        preview(results)


if __name__ == '__main__':
    main(sys.argv[1:])
