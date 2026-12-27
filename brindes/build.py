#!/usr/bin/env python3
"""Build the keychains: svg/, stl/, 3mf/, previsao.png and the print shop's folder, d3d/, from ../grupo/*.svg and ../fonts.

  uv run --python 3.13 --with-requirements requirements.txt python build.py [id ...]

With ids (carro, ohmigo, nap, oop) only those are rebuilt; previsao.png and the sheet, table and guide in d3d/ need all four.
AGENTS.md, next to this file, explains how the drawings work and what to change for what.

Units: a design is drawn in the mascot's own SVG units (y down); produce() scales it so
the art's longest side is SIZE mm, then adds the outline and the ring around it.
"""
import io
import json
import math
import re
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import manifold3d as m3
import numpy as np
import resvg_py
import svgelements as se
import trimesh
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont
from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
BRAND = HERE.parent
SHOP = HERE / 'd3d'  # all the print shop needs, and nothing else

# ---------- sizes, in mm ----------
SIZE = 42.5      # longest side of the art, before the outline
OUTLINE = {'carro': .9, 'ohmigo': 1.95, 'nap': 1.95, 'oop': .9}  # around the art. 0.9 is two lines of the nozzle: no less
EDGE = .9        # around the extra plate shapes: past the tallest letter, for one
HOLE_R, RING_R = 2.0, 3.5  # 1.5 mm from the hole to the edge: a split ring has to go round it
HOLE_RIM = .6    # what is left of the art above a hole that goes through it (the car's hat)
HOLE_GAP = 1.3   # least distance from the hole to the art, when the ring is placed automatically
BASE = 1.6       # thickness of the plate
# Relief: total height at each level. REAR and BODY are the floor, solid colours side by side. FEAT sits on the floor and
# TOP on FEAT, so what is below them stays whole: colours inlaid through each other leave holes between the letters.
# 0.6 mm hides the colour below a light one; 0.4 is enough for TOP, which is dark or sits on a light colour.
REAR, BODY, FEAT, TOP = 2.2, 2.4, 3.0, 3.4
LETTERS = REAR   # lettering that lies on the plate: 0.6 mm above it, lower than the mascot. On the car's road it is FEAT

WHITE, YELLOW, INK, CABLE = '#ffffff', '#facc15', '#0f172a', '#334155'
DOMAIN = 'ocarroeletrico.com'

# ---------- colours of the 3MF ----------
MAX_COLOURS = 9  # per keychain, plate and lettering included: what the print shop takes
# The solid colours Bambu Lab sells of PLA Basic: name, as in its store -> (hex, code). The hex is the one Bambu Studio
# gives each (resources/profiles/BBL/filament/filaments_color_codes.json in its repository).
FILAMENTS = {
    'Jade White': ('#ffffff', 10100), 'Black': ('#000000', 10101), 'Silver': ('#a6a9aa', 10102),
    'Gray': ('#8e9089', 10103), 'Light Gray': ('#d1d3d5', 10104), 'Dark Gray': ('#545454', 10105),
    'Red': ('#c12e1f', 10200), 'Beige': ('#f7e6de', 10201), 'Magenta': ('#ec008c', 10202), 'Pink': ('#f55a74', 10203),
    'Hot Pink': ('#f5547c', 10204), 'Maroon Red': ('#9d2235', 10205), 'Orange': ('#ff6a13', 10300),
    'Pumpkin Orange': ('#ff9016', 10301), 'Yellow': ('#f4ee2a', 10400), 'Gold': ('#e4bd68', 10401),
    'Sunflower Yellow': ('#fec600', 10402), 'Bambu Green': ('#00ae42', 10501), 'Mistletoe Green': ('#3f8e43', 10502),
    'Bright Green': ('#becf00', 10503), 'Blue': ('#0a2989', 10601), 'Blue Grey': ('#5b6579', 10602),
    'Cyan': ('#0086d6', 10603), 'Cobalt Blue': ('#0056b8', 10604), 'Turquoise': ('#00b1b7', 10605),
    'Purple': ('#5e43b7', 10700), 'Indigo Purple': ('#482960', 10701), 'Brown': ('#9d432c', 10800),
    'Bronze': ('#847d48', 10801), 'Cocoa Brown': ('#6f5034', 10802),
}
# drawn colour -> filament. Only the filaments above can be printed, so most colours move to the closest one.
SHARED = {'#ffffff': 'Jade White', '#0f172a': 'Black', '#facc15': 'Sunflower Yellow', '#fb7185': 'Pink', '#7f1d1d': 'Maroon Red'}
PRINT = {
    'carro': SHARED | {
        '#7a2614': 'Brown', '#7f1d1d': 'Brown',  # plate, and the inside of the mouth with it
        '#ff6b4a': 'Orange', '#ff7a59': 'Orange',  # body and hands
        '#d24a2c': 'Red',
        '#1f2937': 'Black', '#1e293b': 'Black',  # tyres and microphone handle, hat band
        '#334155': 'Blue Grey', '#475569': 'Blue Grey', '#64748b': 'Blue Grey',  # hat brim and road, crown, microphone
        '#cdeafe': 'Light Gray',  # windscreen: there is no light blue
        '#e8f6ff': 'Jade White',  # its glint
        '#fd6f6d': 'Pink',  # cheeks
    },
    'ohmigo': SHARED | {
        '#14532d': 'Mistletoe Green',  # the darkest green there is
        '#22c55e': 'Bambu Green', '#16a34a': 'Bambu Green',  # body and arms: the next green is the plate's
        '#94a3b8': 'Silver', '#cbd5e1': 'Silver',  # pins and their tips
        '#ca8a04': 'Sunflower Yellow',  # bolt outline: as the bolt
    },
    'nap': SHARED | {'#0b3b5c': 'Blue', '#0284c7': 'Cyan', '#7dd3fc': 'Light Gray', '#ca8a04': 'Sunflower Yellow'},
    'oop': SHARED | {'#15201c': 'Black', '#f2b33d': 'Sunflower Yellow', '#fce3a6': 'Beige', '#e6e9ee': 'Light Gray', '#93aad6': 'Silver'},
}
# filament -> what it colours, for the print shop: d3d/referencia.png, cores-hex.csv and README.md. The build stops if one is missing.
# The order is the filament slots', plate first: the shop has them numbered, so add new ones at the end.
PARTS = {
    'carro': {
        'Brown': 'base, contorno e interior da boca',
        'Black': 'pupilas, sorriso, pneus, fita do chapéu e pega do microfone',
        'Red': 'braços, espelhos e para-choques',
        'Orange': 'carroçaria, cabina e mãos',
        'Light Gray': 'para-brisas',
        'Jade White': 'olhos, matrícula, reflexo do vidro e letras',
        'Pink': 'bochechas',
        'Sunflower Yellow': 'raio da matrícula e traços da estrada',
        'Blue Grey': 'chapéu, estrada e cabeça do microfone',
    },
    'ohmigo': {
        'Mistletoe Green': 'base, contorno e argola',
        'Black': 'olhos, sorriso e cabo',
        'Silver': 'pinos',
        'Bambu Green': 'corpo, braços e mão',
        'Pink': 'bochechas',
        'Jade White': 'brilho dos olhos e letras «ocarroeletrico.com»',
        'Maroon Red': 'interior da boca',
        'Sunflower Yellow': 'raio e letras «ohmigo.»',
    },
    'nap': {
        'Blue': 'base, contorno e argola',
        'Cyan': 'corpo',
        'Light Gray': 'reflexo do corpo',
        'Black': 'olhos e sorriso',
        'Jade White': 'brilho dos olhos e letras «ocarroeletrico.com»',
        'Maroon Red': 'interior da boca',
        'Sunflower Yellow': 'raio e letras «postos.»',
    },
    'oop': {
        'Black': 'base, contorno, argola, cara e centro da lente',
        'Silver': 'raios do flash e botão',
        'Jade White': 'flash, olhos, brilho da lente e letras «ocarroeletrico.com»',
        'Sunflower Yellow': 'corpo e letras «olhaoposto.»',
        'Beige': 'bochechas e os dois pontos de baixo',
        'Light Gray': 'aro da lente',
    },
}


# ---------- the Bambu Studio project ----------
# Preset names are Bambu Studio's own. version: the oldest that reads the project as it is; a newer one here would make
# older installs warn.
BAMBU = {
    'version': '02.00.00.00', 'printer': 'Bambu Lab X1 Carbon', 'bed': 256, 'plate': 'High Temp Plate',  # Bambu Studio's name for the smooth PEI plate: the textured one marks the back
    'process': '0.20mm Standard @BBL X1C', 'filament': 'Bambu PLA Basic @BBL X1C', 'filament_id': 'GFA00',
    'tower': (175, 105),  # corner of the prime tower, mm: beside the keychain. Where Bambu Studio puts it, this many colours leave the plate
    # Smooth faces: iron every top surface, not only the highest. Bambu Studio keeps these over the preset because write_bambu() lists them as changed.
    # Arachne varies the line's width: the preset's Classic drops the bar of every small "e", and the address reads "ocarrocletrico".
    'changed': {'ironing_type': 'top', 'top_surface_pattern': 'monotonicline', 'wall_generator': 'arachne'},
}


def levels(rear=(), feat=(), top=()):
    """Relief level per element index; anything not listed is BODY."""
    return {i: z for z, ids in ((REAR, rear), (FEAT, feat), (TOP, top)) for i in ids}


# Indexes count the drawn shapes of grupo/<id>.svg from 0, in file order (see elements()).
# skip: the ground shadow. LEVEL has to follow if a mascot's SVG changes.
SKIP = {'carro': {0}, 'ohmigo': set(), 'nap': {0}, 'oop': set()}
LEVEL = {
    'carro': levels(rear=[1, 2, 3, 4, 5, 29, 30], feat=[6, 12, 13, 15, 16, 21, 22, 23, 24, 26, 33], top=[7, 14, 17, 18, 19, 20]),
    'ohmigo': levels(rear=range(8), feat=[10, 11, 12, 13, 16, 17], top=[14, 15]),
    'nap': levels(feat=[2, 3, 4, 7, 8], top=[5, 6]),
    'oop': levels(rear=[0, 1, 2, 3, 5], feat=range(8, 15), top=[15, 16]),
}
# The white glints on black eyes go down to the floor: on 0.4 mm they would look grey.
THROUGH = {'carro': set(), 'ohmigo': {14, 15}, 'nap': {5, 6}, 'oop': set()}


# ---------- geometry helpers ----------
def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == 'GeometryCollection':
        return [q for p in g.geoms for q in polys(p)]
    return [p for p in getattr(g, 'geoms', [g]) if p.geom_type == 'Polygon' and p.area > 0]


def P(g):
    return MultiPolygon(polys(g))


def fill_holes(g):
    return unary_union([Polygon(p.exterior) for p in polys(g)])


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def mix(a, b, t):
    return '#%02x%02x%02x' % tuple(round(x + (y - x) * t) for x, y in zip(rgb(a), rgb(b)))


def arc(cx, cy, r, a0, a1):
    """Arc as a line; degrees from the top, clockwise."""
    return LineString([(cx + r * math.sin(math.radians(a)), cy - r * math.cos(math.radians(a))) for a in np.linspace(a0, a1, 400)])


# ---------- reading a mascot ----------
def sample(path):
    """Subpaths as point lists, 120 segments per curve: [(points, closed)]."""
    out = []
    for sub in path.as_subpaths():
        pts, segs = [], list(se.Path(sub))
        for s in segs:
            if isinstance(s, se.Move):
                pts.append((s.end.x, s.end.y))
            elif isinstance(s, (se.Line, se.Close)):
                if s.end is not None:
                    pts.append((s.end.x, s.end.y))
            else:
                pts += [(p.x, p.y) for p in (s.point(t) for t in np.linspace(0, 1, 121)[1:])]
        out.append((pts, any(isinstance(s, se.Close) for s in segs)))
    return out


def source(mid):
    return (BRAND / 'grupo' / f'{mid}.svg').read_text(encoding='utf-8')


def elements(mid):
    """[(index, 'fill'|'stroke', shape, colour, opacity, is_shine)] in paint order.

    A shape with a fill and a stroke gives two entries with the same index."""
    src = re.sub(r'<style>.*?</style>', '', source(mid), flags=re.S)  # Pic's dark theme
    svg = se.SVG.parse(io.StringIO(src), reify=True, ppi=96, width=None, height=None)
    undo = ~se.Matrix(svg.viewbox_transform) if svg.viewbox_transform else se.Matrix()
    out = []
    for i, e in enumerate(e for e in svg.elements() if isinstance(e, se.Shape)):
        v, subs = e.values, sample(abs(se.Path(e) * undo))
        op, fill = float(v.get('opacity') or 1), v.get('fill', '#000')
        g = Polygon()
        for a in (Polygon(p).buffer(0) for p, _ in subs if len(p) > 3):
            g = g.symmetric_difference(a)
        if fill != 'none' and g.area > .01:
            shine = str(fill).startswith('url')
            out.append((i, 'fill', g, WHITE if shine else se.Color(fill).hexrgb.lower(), op, shine))
        if v.get('stroke') not in (None, 'none'):
            cap = 'round' if v.get('stroke-linecap') == 'round' else 'flat'
            join = 'round' if v.get('stroke-linejoin') == 'round' else 'mitre'
            st = unary_union([LineString(p + ([p[0]] if c and p[0] != p[-1] else [])).buffer(float(v.get('stroke-width', 1)) / 2, 24, cap_style=cap, join_style=join) for p, c in subs])
            out.append((i, 'stroke', st, se.Color(v['stroke']).hexrgb.lower(), op, False))
    return out


# A region is (shape, colour, shine bounds or None, relief level, is_text). Regions of the same layer never overlap;
# those of a higher layer lie on the lower ones, which stay whole. visible() gives the flat picture.
def layer(z):
    return z if z > BODY else 0


def cut(regs, g, z):
    """Take g out of every region of z's layer and above."""
    out = [(P(r.difference(g)) if layer(rz) >= layer(z) else r, c, s, rz, t) for r, c, s, rz, t in regs]
    return [r for r in out if not r[0].is_empty]


def visible(regs):
    out = []
    for r, c, s, z, t in regs:
        above = [g for g, _, _, gz, _ in regs if layer(gz) > layer(z)]
        out.append((P(r.difference(unary_union(above))) if above else r, c, s, z, t))
    return [r for r in out if not r[0].is_empty]


def paint(regs, g, colour, z=FEAT, text=False, through=False):
    return cut(regs, g, 0 if through else z) + [(P(g), colour, None, z, text)]


def flatten(mid, els):
    """Paint the elements in order into opaque regions: opacity is blended, the shine becomes a gradient."""
    regs = []
    for i, _, g, col, op, shine in els:
        if i in SKIP[mid]:
            continue
        z = LEVEL[mid].get(i, BODY)
        if shine:
            parts = [(P(f(g)), c, b, rz, t) for r, c, s, rz, t in regs for f, b in ((r.intersection, g.bounds), (r.difference, s))]
            regs = [r for r in parts if not r[0].is_empty]
        elif op < 1:
            hits = [(P(r.intersection(g)), mix(c, col, op), s, z, t) for r, c, s, _, t in visible(regs)]
            regs = cut(regs, g, z) + [r for r in hits if not r[0].is_empty]
        else:
            regs = paint(regs, g, col, z, through=i in THROUGH[mid])
    same = {}
    for g, c, s, z, t in regs:
        same.setdefault((c, s, z, t), []).append(g)
    return [(P(unary_union(v)), c, s, z, t) for (c, s, z, t), v in same.items()]


def recolour(regs, old, new, keep_shine=True):
    return [(g, new if c == old else c, s if keep_shine or c != old else None, z, t) for g, c, s, z, t in regs]


# ---------- lettering ----------
_font = TTFont(BRAND / 'fonts' / 'nunito-latin.woff2')
FONT = instantiateVariableFont(_font, {'wght': 900}) if 'fvar' in _font else _font


def glyphs(text):
    """[(outline, x, advance)] in font units, y down, and the total advance."""
    gs, cmap, x, out = FONT.getGlyphSet(), FONT.getBestCmap(), 0, []
    for ch in text:
        name, pen, g = cmap[ord(ch)], SVGPathPen(FONT.getGlyphSet()), Polygon()
        gs[name].draw(pen)
        for a in sorted((Polygon(p).buffer(0) for p, _ in sample(se.Path(pen.getCommands())) if len(p) > 3), key=lambda a: -a.area):
            g = g.difference(a) if g.contains(a.representative_point()) else g.union(a)
        out.append((affinity.scale(g, 1, -1, origin=(0, 0)), x, gs[name].width))
        x += gs[name].width
    return out, x


def path_text(line, parts, pad=0, track=.06):
    """Write along a line, stretched to fill it. Letters stand to the left of the reading direction,
    their x-height centred on the line. parts = [(text, colour)]. Returns [(shape, colour)]."""
    colours = [c for t, c in parts for _ in t]
    gl, total = glyphs(''.join(t for t, _ in parts))
    gap = track * total / len(gl)
    k = (line.length - 2 * pad) / (total + gap * (len(gl) - 1))
    xh = -glyphs('x')[0][0][0].bounds[1]
    out, seq = {}, []
    for i, (g, x, w) in enumerate(gl):
        s = pad + k * (x + i * gap + w / 2)
        a, b = line.interpolate(max(0, s - .5)), line.interpolate(s + .5)
        g = affinity.scale(affinity.translate(g, -w / 2, xh / 2), k, k, origin=(0, 0))
        g = affinity.rotate(g, math.degrees(math.atan2(b.y - a.y, b.x - a.x)), origin=(0, 0))
        g = affinity.translate(g, (a.x + b.x) / 2, (a.y + b.y) / 2)
        out.setdefault(colours[i], []).append(g)
        seq.append(g)
    assert min(a.distance(b) for a, b in zip(seq, seq[1:])) > .3, 'letters touch: raise track or lengthen the line'
    return [(P(unary_union(v).buffer(.15)), c) for c, v in out.items()]


def band(cx, cy, r, a0, a1, letters):
    """The plate under curved lettering: an arc as wide as its tallest letter needs, so none makes a bump."""
    top = max(Point(p).distance(Point(cx, cy)) for g, _ in letters for q in polys(g) for p in q.exterior.coords)
    return arc(cx, cy, r, a0, a1).buffer(top - r, 32)


def write(regs, *args, z=LETTERS, **kw):
    for g, c in path_text(*args, **kw):
        regs = paint(regs, g, c, z, text=True)
    return regs


# ---------- the designs ----------
# Each returns (regions, outline colour, ring centre (x, y; None = as low as it fits, 'in' = through the top of the art), extra plate shape
# and, only where the plate is cut out, the shape to open).
def carro(for_3d=False):
    """The address is the road he drives on. The main site has no subdomain."""
    # 27 is the press card and 28 its IMPRENSA lettering: unreadable on a keychain, so the hat stays plain.
    els = [(i, k, g, *rest) for i, k, g, *rest in elements('carro') if i not in (27, 28)]
    if for_3d:  # too fine to print: microphone lines and plate-bolt outline
        els = [(i, k, g.buffer(.9) if i == 14 else g, *rest) for i, k, g, *rest in els if i != 32 and not (i == 14 and k == 'stroke')]
    R = flatten('carro', els)
    road = box(-12, 279, 272, 325).buffer(-12).buffer(12)
    R = paint(R, road.difference(unary_union([r[0] for r in R]).buffer(.01)), CABLE, BODY)
    R = write(R, LineString([(3, 299), (257, 299)]), [(DOMAIN, WHITE)], z=FEAT)
    for x in range(1, 250, 34):
        R = paint(R, box(x, 314, x + 20, 318.7), YELLOW, FEAT)
    # Straight plate from the microphone down the arm: without it there is a notch at the hand.
    shape = {i: g for i, _, g, *_ in els}
    return R, '#7a2614', (130, 'in'), unary_union([shape[29], shape[31], shape[33]]).convex_hull


def ohmigo(for_3d=False):
    """The address climbs the left side; the cable stays at the bottom, in the near-black of the eyes."""
    R = recolour(flatten('ohmigo', elements('ohmigo')), '#999773', '#fb7185', keep_shine=False)  # blended cheeks look brown: solid pink
    address = arc(130, 150, 150, -160, -20), [('ohmigo.', YELLOW), (DOMAIN, WHITE)]
    # The cable is as high as the letters, so it stops short of them.
    clear = unary_union([g for g, _ in path_text(*address)]).buffer(6)
    def cable(g):
        g = max(polys(g.difference(clear)), key=lambda p: p.area)
        return P(g.buffer(-3.5).buffer(3.5).union(g.intersection(box(100, 250, 160, 262))))  # a round end, but square against the body
    R = [(cable(g) if c == CABLE else g, c, *rest) for g, c, *rest in R]
    R = recolour(R, CABLE, INK, keep_shine=False)
    R = write(R, *address)
    # No plate between the address and the body. 18.2 is past the "g" and its outline, so the edge is an arc.
    gap = Polygon([(130, 150), *address[0].coords]).difference(address[0].buffer(18.2))
    return R, '#14532d', (130, 20), band(130, 150, 150, -160, -20, path_text(*address)), gap


def nap(for_3d=False):
    """"postos." climbs one side, the ring sits on top, the domain runs down the other."""
    right, left = arc(130, 108, 110.5, 20, 152), arc(130, 108, 110.5, -73, -22)
    domain, sub = (right, [(DOMAIN, WHITE)]), (left, [('postos.', YELLOW)])
    R = write(write(flatten('nap', elements('nap')), *domain), *sub)
    letters = path_text(*domain) + path_text(*sub)
    return R, '#0b3b5c', (130, None), band(130, 108, 110.5, 20, 152, letters).union(band(130, 108, 110.5, -73, -22, letters))


def oop(for_3d=False):
    """The address is the lettering around a lens."""
    R = recolour(flatten('oop', elements('oop')), '#2c4a6b', '#93aad6')  # dark-theme blue: the other vanishes on the outline
    ring = arc(100, 91.9, 84, 70, 294)
    R = write(R, LineString(list(ring.coords)[::-1]), [('olhaoposto.', '#f2b33d'), (DOMAIN, WHITE)], track=.11)
    # 9.1 is as far as the "p" reaches, so the edge is one clean arc. The rays need more plate than the thin outline, or they snap.
    rays = unary_union([g for i, _, g, *_ in elements('oop') if i < 3])
    return R, '#15201c', (123, 14), ring.buffer(9.1, 32).union(rays.buffer(4.5, 32))


DESIGNS = {'carro': (carro, 'o-carro-eletrico'), 'ohmigo': (ohmigo, 'ohmigo'), 'nap': (nap, 'postos-pt'), 'oop': (oop, 'pic')}


# ---------- SVG ----------
def path_d(g):
    return ''.join('M' + 'L'.join(f'{x:.3f} {y:.3f}' for x, y in r.coords[:-1]) + 'Z' for p in polys(g) for r in (p.exterior, *p.interiors))


def svg(w, h, regs, shine):
    defs = body = ''
    for n, (g, c, sh, *_) in enumerate(regs):
        fill = c
        if sh:
            x0, y0, x1, y1 = sh
            fill = f'url(#g{n})'
            defs += (f'<linearGradient id="g{n}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="1" gradientTransform="matrix({x1-x0:.4f} 0 0 {y1-y0:.4f} {x0:.4f} {y0:.4f})">'
                     f'<stop offset="0" stop-color="{mix(c, WHITE, shine[0])}"/><stop offset="{shine[1]}" stop-color="{c}"/></linearGradient>')
        body += f'<path fill="{fill}" fill-rule="evenodd" d="{path_d(g)}"/>\n'
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.3f}mm" height="{h:.3f}mm" viewBox="0 0 {w:.3f} {h:.3f}"><defs>{defs}</defs>\n{body}</svg>\n'


# ---------- STL and 3MF ----------
def extrude(g, h, z):
    """Extrude to z, turning y up. manifold3d wants outer rings anticlockwise and holes clockwise."""
    g = affinity.scale(g, 1, -1, origin=(0, h / 2))
    return m3.Manifold.extrude(m3.CrossSection([np.array(r.coords[:-1]) for p in map(orient, polys(g)) for r in (p.exterior, *p.interiors)]), z)


def union(solids):
    return m3.Manifold.batch_boolean(solids, m3.OpType.Add)


def mesh(solid):
    m = solid.to_mesh()
    return trimesh.Trimesh(np.asarray(m.vert_properties)[:, :3].astype(float), np.asarray(m.tri_verts), process=False)


XML = '<?xml version="1.0" encoding="UTF-8"?>'


def mesh_xml(t):
    vs = ''.join(f'<vertex x="{x:.5f}" y="{y:.5f}" z="{z:.5f}"/>' for x, y, z in t.vertices)
    fs = ''.join(f'<triangle v1="{a}" v2="{b}" v3="{c}"/>' for a, b, c in t.faces)
    return f'<mesh><vertices>{vs}</vertices><triangles>{fs}</triangles></mesh>'


def write_package(path, model, extra=None):
    """A 3MF is a zip. Fixed timestamps keep the file reproducible."""
    files = {
        '[Content_Types].xml': XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
        '_rels/.rels': XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
        '3D/3dmodel.model': XML + f'<model unit="millimeter" xml:lang="pt-PT" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">{model}</model>',
        **(extra or {}),
    }
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, data, compresslevel=9)


def write_3mf(path, parts, title):
    """Standard 3MF: one object per colour and kind (body or lettering) under a single build item."""
    mats = ''.join(f'<base name="{n}" displaycolor="{c.upper()}FF"/>' for n, c, _ in parts)
    objs = ''.join(f'<object id="{k+2}" type="model" name="{n}" pid="1" pindex="{k}">{mesh_xml(t)}</object>' for k, (n, _, t) in enumerate(parts))
    last = len(parts) + 2
    comps = ''.join(f'<component objectid="{k+2}"/>' for k in range(len(parts)))
    write_package(path, f'<metadata name="Title">{title}</metadata><resources><basematerials id="1">{mats}</basematerials>{objs}<object id="{last}" type="model" name="{title}"><components>{comps}</components></object></resources><build><item objectid="{last}"/></build>')


def purge(a, b):
    """Filament to purge from colour a to colour b, in mm3: more the lighter b is. A fit to what Bambu Studio's own
    "Re-calculate" gives for these colours; its default, the same for every pair, is too little for white after a dark one."""
    gain = np.subtract(rgb(b), rgb(a)) / 255
    return 0 if a == b else round(180 + 320 * max(0, gain @ (.3, .59, .11)) + 210 * max(0, *gain))


def write_bambu(path, parts, title):
    """Bambu Studio project. Bambu Studio treats any other 3MF as foreign: it warns, drops the part names
    and asks for the filaments by hand. Here each colour is a filament slot and each part points to its own.

    Only the names of Bambu's presets are written: Bambu Studio fills in their settings from its own copy. It needs one
    filament_diameter per slot, or it cuts every filament list down to one, and its command line needs printable_height."""
    slots = list(dict.fromkeys(c for _, c, _ in parts))
    n, last = len(slots), len(parts) + 1
    move = '1 0 0 0 1 0 0 0 1 {:.5f} {:.5f} {:.5f}'.format
    size = np.max([t.bounds[1] for *_, t in parts], axis=0)  # the plate starts at 0, 0, 0
    objs = comps = conf = ''
    for k, (name, c, t) in enumerate(parts, 1):  # Bambu Studio keeps every mesh centred on its own origin
        at = t.bounds.mean(axis=0)
        objs += f'<object id="{k}" type="model">{mesh_xml(trimesh.Trimesh(t.vertices - at, t.faces, process=False))}</object>'
        comps += f'<component objectid="{k}" transform="{move(*at - size / 2)}"/>'
        conf += f'<part id="{k}" subtype="normal_part"><metadata key="name" value="{name}"/><metadata key="extruder" value="{slots.index(c) + 1}"/></part>'
    model = (f'<metadata name="Application">BambuStudio-{BAMBU["version"]}</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><metadata name="Title">{title}</metadata>'
             f'<resources>{objs}<object id="{last}" type="model"><components>{comps}</components></object></resources>'
             f'<build><item objectid="{last}" transform="{move(BAMBU["bed"] / 2, BAMBU["bed"] / 2, size[2] / 2)}" printable="1"/></build>')
    settings = {
        'version': BAMBU['version'], 'name': 'project_settings', 'from': 'project',
        'printer_model': BAMBU['printer'], 'printer_variant': '0.4', 'nozzle_diameter': ['0.4'], 'printable_height': '250',
        'printer_settings_id': f'{BAMBU["printer"]} 0.4 nozzle', 'print_settings_id': BAMBU['process'], 'curr_bed_type': BAMBU['plate'],
        'filament_colour': [c.upper() for c in slots], 'filament_type': ['PLA'] * n, 'filament_diameter': ['1.75'] * n,
        'filament_settings_id': [BAMBU['filament']] * n, 'filament_ids': [BAMBU['filament_id']] * n,
        'flush_volumes_matrix': [str(purge(a, b)) for a in slots for b in slots],
        'wipe_tower_x': [str(BAMBU['tower'][0])], 'wipe_tower_y': [str(BAMBU['tower'][1])],
        **BAMBU['changed'], 'different_settings_to_system': [';'.join(sorted(BAMBU['changed']))] + [''] * (n + 1), 'inherits_group': [''] * (n + 2),
    }
    write_package(path, model, {
        'Metadata/model_settings.config': XML + f'<config><object id="{last}"><metadata key="name" value="{title}"/><metadata key="extruder" value="1"/>{conf}</object>'
                                                f'<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value=""/><metadata key="locked" value="false"/>'
                                                f'<model_instance><metadata key="object_id" value="{last}"/><metadata key="instance_id" value="0"/></model_instance></plate></config>',
        'Metadata/project_settings.config': json.dumps(settings, indent=4),
    })


# ---------- one keychain ----------
def produce(mid):
    design, name = DESIGNS[mid]
    regs, dark, (x, y), extra, *gap = design()
    art = unary_union([r[0] for r in regs])
    b = art.bounds
    k = SIZE / max(b[2] - b[0], b[3] - b[1])

    def mm(g):
        return affinity.scale(g, k, k, origin=(0, 0))
    art, x, through = mm(art), x * k, y == 'in'
    if y is None:
        y = art.bounds[1] - 8
        while Point(x, y + .05).distance(art) > HOLE_R + HOLE_GAP:
            y += .05
    elif y == 'in':
        y = art.bounds[1] + HOLE_RIM + HOLE_R
    else:
        y *= k
    drawn = mm(unary_union([g for g, _, _, _, text in regs if not text]))  # the lettering has its own plate in extra, or the outline would follow each letter
    plate = fill_holes(drawn.buffer(OUTLINE[mid], 32).union(mm(extra).buffer(EDGE, 32))).union(Point(x, y).buffer(RING_R, 64))
    hole = Point(x, y).buffer(HOLE_R, 64)
    plate = fill_holes(plate.buffer(1.2, 32).buffer(-1.2, 32)).difference(hole)
    windows = []
    if gap:  # rounded, and never within 3.5 mm of the edge, so what holds the address stays strong
        opened = mm(gap[0]).difference(drawn.buffer(1.2, 32)).intersection(Polygon(plate.exterior).buffer(-3.5))
        windows = [p for p in polys(opened.buffer(-1.3, 32).buffer(1.3, 32)) if p.area > 8]
        plate = plate.difference(unary_union(windows))
    assert plate.geom_type == 'Polygon' and len(plate.interiors) == 1 + len(windows), f'{mid}: the plate must be one piece with one hole, besides the windows'
    assert through or Point(x, y).distance(art) > HOLE_R + 1, f'{mid}: the hole is too close to the art'
    assert plate.exterior.distance(art) > EDGE - .1, f'{mid}: the plate is too thin around the art'
    wall = plate.exterior.distance(hole)
    assert abs(wall - (RING_R - HOLE_R)) < .1, f'{mid}: the hole is {wall:.2f} mm from the edge'
    ox, oy, x1, y1 = plate.bounds
    w, h = x1 - ox, y1 - oy

    def place(g):
        return affinity.translate(g, -ox, -oy)
    plate = place(plate)

    m = re.search(r'stop-opacity="([.\d]+)"/><stop offset="([.\d]+)"', source(mid))
    flat = [(P(plate), dark, None, 0, False)]
    for g, c, s, _, _ in visible(regs):
        s = tuple(v * k - o for v, o in zip(s, (ox, oy, ox, oy))) if s else None
        flat.append((P(place(mm(g).difference(hole)).simplify(.004)), c, s, 0, False))
    doc = svg(w, h, flat, (float(m[1]), float(m[2])) if m else (0, .5))
    (HERE / 'svg' / f'{name}.svg').write_text(doc, encoding='utf-8')

    same, by = {}, {}
    printed_as = {c: FILAMENTS[f][0] for c, f in PRINT[mid].items()}
    base = printed_as[dark]
    for g, c, _, z, t in design(for_3d=True)[0]:
        same.setdefault((printed_as[c], z, t), []).append(g)
    for (c, z, t), v in same.items():
        g = place(mm(unary_union(v)).difference(hole))
        g = P(unary_union([p for p in polys(g.buffer(-.08).buffer(.08).simplify(.004)) if p.area > .12]))  # drop slivers
        if not g.is_empty:
            by.setdefault((c, t), []).append((g, z))
    flatz = [x for v in by.values() for x in v]
    solid = union([extrude(plate, h, BASE)] + [extrude(unary_union([g for g, z in flatz if z >= q]).buffer(.004).intersection(plate), h, q) for q in sorted({z for _, z in flatz})])

    def raised(g, z):
        """The solid of a region, from the top of whatever it lies on up to z."""
        out, rest = [], g.intersection(plate)
        for lower, top in sorted((x for x in flatz if layer(x[1]) < layer(z)), key=lambda x: -x[1]):
            on = rest.intersection(lower.buffer(.05))  # a hair wider: no slivers along edges that coincide
            if not P(on).is_empty:
                out.append(extrude(on, h, z - top).translate((0, 0, top)))
            rest = rest.difference(lower.buffer(.05))
        if not P(rest).is_empty:
            out.append(extrude(rest, h, z - BASE).translate((0, 0, BASE)))
        return union(out)
    relief = {key: [raised(g, z) for g, z in v] for key, v in by.items()}
    # Art in the plate's own colour (Pic's face, the car's mouth) joins the plate. The lettering is its own object per colour,
    # so a print shop can give it different settings from the body.
    parts = [('base_' + base[1:], base, mesh(union([extrude(plate, h, BASE)] + relief.pop((base, False), []))))]
    parts += [(f'{"texto" if t else "cor"}_{c[1:]}', c, mesh(union(v))) for (c, t), v in relief.items()]
    assert abs(sum(t.volume for *_, t in parts) / solid.volume() - 1) < .01, f'{mid}: the parts overlap or leave gaps inside'
    slot = {FILAMENTS[f][0]: i for i, f in enumerate(PARTS[mid])}
    assert {c for _, c, _ in parts} == set(slot), f'{mid}: PARTS does not match the printed colours'
    parts.sort(key=lambda p: slot[p[1]])
    colours = list(slot)
    assert len(colours) <= MAX_COLOURS, f'{mid}: {len(colours)} colours, the print shop takes {MAX_COLOURS}: merge some in PRINT'
    printed = svg(w, h, [(P(plate), base, None)] + [(g, c, None) for g, z, c in sorted(((g, z, c) for (c, _), v in by.items() for g, z in v), key=lambda x: layer(x[1]))], (0, .5))
    stl, tmf, bambu = HERE / 'stl' / f'{name}_mm.stl', HERE / '3mf' / f'{name}.3mf', SHOP / '3mf' / f'{name}-bambu.3mf'
    mesh(solid).export(stl)
    write_3mf(tmf, parts, name)
    write_bambu(bambu, parts, name)
    (SHOP / 'svg' / f'{name}.svg').write_text(printed, encoding='utf-8')

    # Check what was written, not what was in memory.
    t = trimesh.load(stl)
    assert t.is_volume and t.body_count == 1, f'{mid}: the STL is not one watertight body'
    for path in (tmf, bambu):
        scene = trimesh.load(path)
        assert all(g.is_volume for g in scene.geometry.values()), f'{mid}: a body of {path.name} is not watertight'
        assert len(scene.geometry) == len(parts), f'{mid}: {path.name} needs one object per part'
        assert np.allclose(scene.extents, t.extents, atol=.01), f'{mid}: {path.name} and the STL differ in size'
    size = ' x '.join(f'{v:.1f}' for v in t.extents)
    return f'{name}: {size} mm, {len(colours)} colours, watertight', doc, printed, w, list(PARTS[mid].items()), t.extents


def picture(doc, w, scale=14):
    return Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=doc, width=round(w * scale), dpi=96)))).convert('RGBA')


def preview(results):
    sheet = Image.new('RGB', (1640, 1760), '#eef2f6')
    for n, (_, doc, _, w, *_) in enumerate(results):
        im = picture(doc, w)
        sheet.paste(im, ((n % 2) * 820 + (820 - im.width) // 2, (n // 2) * 880 + (880 - im.height) // 2), im)
    sheet.save(HERE / 'previsao.png', optimize=True)


# ---------- the print shop's folder ----------
TITLES = 'O Carro Elétrico', 'Ohmi', 'Postos PT', 'Pic'


def reference(results, k=2):
    """Each keychain as printed, with its colours in the order of the filament slots. k: pixels per unit of the layout."""
    def font(weight, size):
        out = io.BytesIO()
        f = instantiateVariableFont(TTFont(BRAND / 'fonts' / 'nunito-latin.woff2'), {'wght': weight})
        f.flavor = None
        f.save(out)
        return ImageFont.truetype(io.BytesIO(out.getvalue()), size * k)
    head, code, text = font(900, 40), font(900, 30), font(600, 25)
    W, H = 1720, 900
    sheet = Image.new('RGB', (2 * W * k, 2 * H * k), '#eef2f6')
    draw = ImageDraw.Draw(sheet)
    for n, (title, (_, _, printed, w, colours, _)) in enumerate(zip(TITLES, results)):
        x, y, im = n % 2 * W, n // 2 * H, picture(printed, w, 14 * k)
        sheet.paste(im, (x * k + (840 * k - im.width) // 2, y * k + (H * k - im.height) // 2), im)
        draw.text(((x + 860) * k, (y + 50) * k), f'{title}: {len(colours)} cores, com a base', INK, head)
        for i, (f, what) in enumerate(colours):
            left, top, (c, number) = x + 860, y + 124 + i * 80, FILAMENTS[f]
            draw.rounded_rectangle((left * k, top * k, (left + 64) * k, (top + 64) * k), 12 * k, c, '#94a3b8', 2 * k)
            draw.text(((left + 84) * k, (top - 2) * k), f'{i + 1}.  {f} ({number})  {c.upper()}', INK, code)
            draw.text(((left + 84) * k, (top + 34) * k), what, CABLE, text)
            assert left + 84 + draw.textlength(what, text) / k < x + W, f'{title}: the legend of {f} is too long'
    sheet.save(SHOP / 'referencia.png', optimize=True)


def guide(results):
    """README.md and cores-hex.csv, in pt-PT: the shop reads them."""
    rows, tables, files, used = ['Porta-chaves;N.º do filamento;Filamento;Código;Hex;Partes'], '', '', {}
    for title, mid, (*_, colours, size) in zip(TITLES, DESIGNS, results):
        file = f'{DESIGNS[mid][1]}-bambu.3mf'
        files += f'| {title} | `{file}` | {size[0]:.0f} x {size[1]:.0f} x {f"{size[2]:.1f}".replace(".", ",")} mm | {len(colours)} |\n'
        tables += f'\n### {title}\n\n| N.º | Filamento | Código | Hex | Partes |\n| --- | --- | --- | --- | --- |\n'
        for i, (f, what) in enumerate(colours, 1):
            c, number = FILAMENTS[f]
            used[number] = f
            tables += f'| {i} | {f} | {number} | `{c.upper()}` | {what} |\n'
            rows.append(f'{title};{i};{f};{number};{c.upper()};{what}')
    (SHOP / 'cores-hex.csv').write_text('\n'.join(rows) + '\n', encoding='utf-8-sig')  # Excel needs the BOM and ;
    needed = ', '.join(f'{f} ({number})' for number, f in sorted(used.items()))
    (SHOP / 'README.md').write_text(f"""# Porta-chaves para imprimir

Quatro porta-chaves, cada um no seu projeto do Bambu Studio, com as cores já atribuídas. Todas são de Bambu PLA Basic, e a base conta como uma cor.

| Porta-chaves | Ficheiro | Tamanho | Cores |
| --- | --- | --- | --- |
{files}
## O que está na pasta

- `3mf/`: os projetos do Bambu Studio. É isto que se imprime.
- `referencia.png`: como cada porta-chaves deve ficar, com o número, o código e o hex de cada cor.
- `cores-hex.csv`: as mesmas cores, para abrir no Excel.
- `svg/`: os desenhos em vetor, à escala real e nas mesmas cores. Servem de consulta.

## O que fazer aos 3MF

Usa só os ficheiros desta pasta. Os anteriores têm os mesmos nomes, mas são maiores e têm outras definições: apaga-os.

1. **Abre o ficheiro** no Bambu Studio, em File > Open Project. Se o arrastares para a janela, escolhe "Open as project". "Import geometry only" deixa a configuração de fora.
2. **Confirma a impressora.** O projeto vem para uma X1 Carbon com bico de 0,4 mm, placa PEI lisa (Smooth PEI, «High Temp Plate» no ficheiro) e o perfil "0.20mm Standard". Se usares outra, muda-a e confirma que as cores ficaram iguais.
3. **Carrega os filamentos** pela ordem das tabelas em baixo. Cada AMS leva 4: com 9 cores são precisos 3. Se usares "Sync info", confirma no fim que cada número continua na cor certa.
4. **Recalcula a purga.** Abre "Purging volumes" e carrega em "Re-calculate". O botão está a laranja porque os valores que vêm no ficheiro são aproximados.
5. **Fatia** com "Slice plate" e compara com `referencia.png`.

## A ter em conta

- **Escala:** imprime a 100 %. As letras são pequenas e não aguentam menos.
- **Letras e pormenores:** assentam em cima. A estrada e os corpos são maciços por baixo deles, e cada pormenor só começa onde a cor de baixo acaba.
- **Camadas:** 0,2 mm. O relevo sobe em degraus de 0,2 mm, e outra altura pode comê-los.
- **Acabamento:** liso em todas as superfícies. O projeto traz o alisamento ligado (Quality > Ironing: «Top surfaces»): confirma que continua ligado e não uses a placa texturada, que marca o verso.
- **Letras legíveis:** o projeto traz «Wall generator: Arachne» (Quality > Wall generator). Não mudes para «Classic»: os «e» pequenos perdem a barra e parecem «c». Depois de fatiar, confirma na pré-visualização que se lê «ocarroeletrico.com».
- **Posição:** face para cima, sem suportes.
- **Definições das letras:** são peças à parte, com nomes que começam por `texto_`, na lista "Objects". Podes dar-lhes definições próprias sem mexer no resto.
- **Várias de uma vez:** copia a peça, cola as que quiseres e carrega na tecla A para as arrumar. As trocas de cor são as mesmas para uma ou para seis, por isso a purga também.
- **"A G-code path goes beyond plate boundaries":** a torre de purga saiu da placa. Arrasta-a para dentro.
- **Falta-te uma cor?** Fala connosco antes de a trocares por outra.

## As cores
{tables}
Para fazer os quatro são precisos {len(used)} filamentos: {needed}.

Os desenhos são a marca dos sites do grupo O Carro Elétrico e servem só para este trabalho.
""", encoding='utf-8')


def main(ids):
    unknown = set(ids) - set(DESIGNS)
    if unknown:
        sys.exit(f'unknown id {", ".join(sorted(unknown))} (use {", ".join(DESIGNS)})')
    for d in (HERE / 'svg', HERE / 'stl', HERE / '3mf', SHOP / '3mf', SHOP / 'svg'):
        d.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(produce, ids or DESIGNS))
    for line, *_ in results:
        print(line)
    if not ids:
        preview(results)
        reference(results)
        guide(results)


if __name__ == '__main__':
    main(sys.argv[1:])
