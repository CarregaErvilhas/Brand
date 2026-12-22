#!/usr/bin/env python3
"""Build the keychains: svg/, stl/, 3mf/, bambu/, previsao.png and previsao-3mf.png, from ../grupo/*.svg and ../fonts.

  uv run --python 3.13 --with-requirements requirements.txt python build.py [id ...]

With ids (carro, ohmigo, nap, oop) only those are rebuilt; the two previews need all four.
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

# ---------- sizes, in mm ----------
SIZE = 50.0      # longest side of the art, before the outline
OUTLINE = 1.95   # outline around the art
HOLE_R, RING_R = 2.0, 4.3
HOLE_GAP = 1.3   # least distance from the hole to the art, when the ring is placed automatically
BASE = 1.6       # thickness of the plate
# Relief: total height at each level. A one-colour STL only shows what differs in height.
REAR, BODY, FEAT, TOP = 2.2, 2.4, 2.8, 3.0

WHITE, YELLOW, INK, CABLE = '#ffffff', '#facc15', '#0f172a', '#334155'
DOMAIN = 'ocarroeletrico.com'

# ---------- colours of the 3MF ----------
MAX_COLOURS = 9  # per keychain, plate and lettering included: what the print shop takes
# drawn colour -> printed colour, for the mascots with more than that. Anything not listed prints as drawn.
PRINT = {
    'carro': {
        '#ff7a59': '#ff6b4a',  # hands: as the body
        '#1f2937': '#0f172a',  # tyres and microphone handle: as the pupils
        '#1e293b': '#0f172a',  # hat band: as the pupils
        '#334155': '#475569',  # hat brim and road: one grey with the crown
        '#64748b': '#475569',  # microphone: the same grey
        '#e8f6ff': '#ffffff',  # windscreen glint
        '#fd6f6d': '#fb7185',  # cheeks: solid pink, the blended one vanishes on the body
        '#7f1d1d': '#7a2614',  # inside of the mouth: as the plate
    },
    'ohmigo': {
        '#cbd5e1': '#94a3b8',  # pin tips: as the pins
        '#ca8a04': '#facc15',  # bolt outline: as the bolt
    },
}
# printed colour -> what it colours, for the print shop: the legend of previsao-3mf.png. The build stops if one is missing.
PARTS = {
    'carro': {
        '#7a2614': 'base, contorno, argola e interior da boca',
        '#ff6b4a': 'carroçaria, cabina e mãos',
        '#d24a2c': 'braços, espelhos e para-choques',
        '#ffffff': 'olhos, matrícula, reflexo do vidro e letras',
        '#0f172a': 'pupilas, sorriso, pneus, fita do chapéu e pega do microfone',
        '#475569': 'chapéu, estrada e cabeça do microfone',
        '#facc15': 'raio da matrícula e traços da estrada',
        '#cdeafe': 'para-brisas',
        '#fb7185': 'bochechas',
    },
    'ohmigo': {
        '#14532d': 'base, contorno e argola',
        '#22c55e': 'corpo e mão',
        '#16a34a': 'braços',
        '#94a3b8': 'pinos',
        '#0f172a': 'olhos, sorriso e cabo',
        '#7f1d1d': 'interior da boca',
        '#fb7185': 'bochechas',
        '#facc15': 'raio e letras «ohmigo.»',
        '#ffffff': 'brilho dos olhos e letras «ocarroeletrico.com»',
    },
    'nap': {
        '#0b3b5c': 'base, contorno e argola',
        '#0284c7': 'corpo',
        '#7dd3fc': 'reflexo do corpo',
        '#0f172a': 'olhos e sorriso',
        '#7f1d1d': 'interior da boca',
        '#facc15': 'raio e letras «postos.»',
        '#ca8a04': 'contorno do raio',
        '#ffffff': 'brilho dos olhos e letras «ocarroeletrico.com»',
    },
    'oop': {
        '#15201c': 'base, contorno, argola, cara e centro da lente',
        '#f2b33d': 'corpo e letras «olhaoposto.»',
        '#fce3a6': 'bochechas e os dois pontos de baixo',
        '#e6e9ee': 'aro da lente',
        '#93aad6': 'raios do flash e botão',
        '#ffffff': 'flash, olhos, brilho da lente e letras «ocarroeletrico.com»',
    },
}

# ---------- the Bambu Studio project ----------
# Preset names are Bambu Studio's own. version: the oldest that reads the project as it is; a newer one here would make
# older installs warn.
BAMBU = {
    'version': '02.00.00.00', 'printer': 'Bambu Lab X1 Carbon', 'bed': 256, 'plate': 'Textured PEI Plate',
    'process': '0.20mm Standard @BBL X1C', 'filament': 'Bambu PLA Basic @BBL X1C', 'filament_id': 'GFA00',
    'tower': (175, 105),  # corner of the prime tower, mm: beside the keychain. Where Bambu Studio puts it, this many colours leave the plate
}


def levels(rear=(), feat=(), top=()):
    """Relief level per element index; anything not listed is BODY."""
    return {i: z for z, ids in ((REAR, rear), (FEAT, feat), (TOP, top)) for i in ids}


# Indexes count the drawn shapes of grupo/<id>.svg from 0, in file order (see elements()).
# skip: the ground shadow. LEVEL has to follow if a mascot's SVG changes.
SKIP = {'carro': {0}, 'ohmigo': set(), 'nap': {0}, 'oop': set()}
LEVEL = {
    'carro': levels(rear=[1, 2, 3, 4, 5, 29, 30], feat=[12, 15, 16, 21, 22, 23, 24, 26, 33], top=[13, 17, 18, 19, 20]),
    'ohmigo': levels(rear=range(8), feat=[10, 11, 12, 13, 16, 17], top=[14, 15]),
    'nap': levels(feat=[2, 3, 4, 7, 8], top=[5, 6]),
    'oop': levels(rear=[0, 1, 2, 3, 5], feat=range(8, 15), top=[15, 16]),
}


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


# A region is (shape, colour, shine bounds or None, relief level, is_text). Regions never overlap.
def flatten(mid, els):
    """Paint the elements in order into opaque regions: opacity is blended, the shine becomes a gradient."""
    regs = []
    for i, _, g, col, op, shine in els:
        if i in SKIP[mid]:
            continue
        z, new = LEVEL[mid].get(i, BODY), []
        for r, c, s, rz, t in regs:
            hit, rest = P(r.intersection(g)), P(r.difference(g))
            if not rest.is_empty:
                new.append((rest, c, s, rz, t))
            if hit.is_empty:
                continue
            if shine:
                new.append((hit, c, g.bounds, rz, t))
            elif op < 1:
                new.append((hit, mix(c, col, op), s, rz, t))
        if not shine and op == 1:
            new.append((P(g), col, None, z, False))
        regs = new
    same = {}
    for g, c, s, z, t in regs:
        same.setdefault((c, s, z, t), []).append(g)
    return [(P(unary_union(v)), c, s, z, t) for (c, s, z, t), v in same.items()]


def paint(regs, g, colour, z=TOP, text=False):
    return [(P(r.difference(g)), c, s, rz, t) for r, c, s, rz, t in regs] + [(P(g), colour, None, z, text)]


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


def path_text(line, parts, pad=0, track=.04):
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


def write(regs, *args, **kw):
    for g, c in path_text(*args, **kw):
        regs = paint(regs, g, c, text=True)
    return regs


# ---------- the designs ----------
# Each returns (regions, outline colour, ring centre (x, y or None = as low as it fits), extra plate shape or None).
def carro(for_3d=False):
    """The address is the road he drives on. The main site has no subdomain."""
    # 27 is the press card and 28 its IMPRENSA lettering: unreadable on a keychain, so the hat stays plain.
    els = [(i, k, g, *rest) for i, k, g, *rest in elements('carro') if i not in (27, 28)]
    if for_3d:  # too fine to print: microphone lines and plate-bolt outline
        els = [(i, k, g.buffer(.9) if i == 14 else g, *rest) for i, k, g, *rest in els if i != 32 and not (i == 14 and k == 'stroke')]
    R = flatten('carro', els)
    road = box(-12, 279, 272, 325).buffer(-12).buffer(12)
    R = paint(R, road.difference(unary_union([r[0] for r in R]).buffer(.01)), CABLE, BODY)
    R = write(R, LineString([(3, 299), (257, 299)]), [(DOMAIN, WHITE)])
    for x in range(1, 250, 34):
        R = paint(R, box(x, 314.5, x + 20, 318), YELLOW, FEAT)
    return R, '#7a2614', (130, None), None


def ohmigo(for_3d=False):
    """The address climbs the left side; the cable stays at the bottom, in the near-black of the eyes."""
    R = recolour(flatten('ohmigo', elements('ohmigo')), '#999773', '#fb7185', keep_shine=False)  # blended cheeks look brown: solid pink
    R = recolour(R, CABLE, INK, keep_shine=False)
    R = write(R, arc(130, 150, 150, -160, -20), [('ohmigo.', YELLOW), (DOMAIN, WHITE)])
    return R, '#14532d', (130, 27), None


def nap(for_3d=False):
    """"postos." climbs one side, the ring sits on top, the domain runs down the other."""
    right, left = arc(130, 108, 110.5, 20, 152), arc(130, 108, 110.5, -73, -22)
    R = write(flatten('nap', elements('nap')), right, [(DOMAIN, WHITE)])
    R = write(R, left, [('postos.', YELLOW)])
    return R, '#0b3b5c', (130, None), unary_union([right, left]).buffer(11.5, 32)


def oop(for_3d=False):
    """The address is the lettering around a lens."""
    R = recolour(flatten('oop', elements('oop')), '#2c4a6b', '#93aad6')  # dark-theme blue: the other vanishes on the outline
    ring = arc(100, 91.9, 84, 70, 294)
    R = write(R, LineString(list(ring.coords)[::-1]), [('olhaoposto.', '#f2b33d'), (DOMAIN, WHITE)], track=.11)
    return R, '#15201c', (119, 17), ring.buffer(10.5, 32)


DESIGNS = {'carro': (carro, 'o-carro-eletrico'), 'ohmigo': (ohmigo, 'ohmigo'), 'nap': (nap, 'postos-pt'), 'oop': (oop, 'pic')}
TITLES = 'O Carro Elétrico', 'Ohmi', 'Postos PT', 'Pic'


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
        'different_settings_to_system': [''] * (n + 2), 'inherits_group': [''] * (n + 2),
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
    regs, dark, (x, y), extra = design()
    art = unary_union([r[0] for r in regs])
    b = art.bounds
    k = SIZE / max(b[2] - b[0], b[3] - b[1])

    def mm(g):
        return affinity.scale(g, k, k, origin=(0, 0))
    art, x = mm(art), x * k
    if y is None:
        y = art.bounds[1] - 8
        while Point(x, y + .05).distance(art) > HOLE_R + HOLE_GAP:
            y += .05
    else:
        y *= k
    plate = fill_holes((art.union(mm(extra)) if extra else art).buffer(OUTLINE, 32)).union(Point(x, y).buffer(RING_R, 64))
    plate = fill_holes(plate.buffer(1.2, 32).buffer(-1.2, 32)).difference(Point(x, y).buffer(HOLE_R, 64))
    assert plate.geom_type == 'Polygon' and len(plate.interiors) == 1, f'{mid}: the plate must be one piece with one hole'
    assert Point(x, y).distance(art) > HOLE_R + 1, f'{mid}: the hole is too close to the art'
    ox, oy, x1, y1 = plate.bounds
    w, h = x1 - ox, y1 - oy

    def place(g):
        return affinity.translate(g, -ox, -oy)
    plate = place(plate)

    m = re.search(r'stop-opacity="([.\d]+)"/><stop offset="([.\d]+)"', source(mid))
    flat = [(P(plate), dark, None, 0, False)]
    for g, c, s, _, _ in regs:
        s = tuple(v * k - o for v, o in zip(s, (ox, oy, ox, oy))) if s else None
        flat.append((P(place(mm(g)).simplify(.004)), c, s, 0, False))
    doc = svg(w, h, flat, (float(m[1]), float(m[2])) if m else (0, .5))
    (HERE / 'svg' / f'{name}.svg').write_text(doc, encoding='utf-8')

    same, by = {}, {}
    for g, c, _, z, t in design(for_3d=True)[0]:
        same.setdefault((PRINT.get(mid, {}).get(c, c), z, t), []).append(g)
    for (c, z, t), v in same.items():
        g = place(mm(unary_union(v)))
        g = P(unary_union([p for p in polys(g.buffer(-.08).buffer(.08).simplify(.004)) if p.area > .12]))  # drop slivers
        if not g.is_empty:
            by.setdefault((c, t), []).append((g, z))
    flatz = [x for v in by.values() for x in v]
    solid = union([extrude(plate, h, BASE)] + [extrude(unary_union([g for g, z in flatz if z >= q]).buffer(.004).intersection(plate), h, q) for q in sorted({z for _, z in flatz})])
    relief = {key: [extrude(g.intersection(plate), h, z - BASE).translate((0, 0, BASE)) for g, z in v] for key, v in by.items()}
    # Art in the plate's own colour (Pic's face) joins the plate. The lettering is its own object per colour,
    # so a print shop can give it different settings from the body.
    parts = [('base_' + dark[1:], dark, mesh(union([extrude(plate, h, BASE)] + relief.pop((dark, False), []))))]
    parts += [(f'{"texto" if t else "cor"}_{c[1:]}', c, mesh(union(v))) for (c, t), v in relief.items()]
    colours = list(dict.fromkeys(c for _, c, _ in parts))  # in this order, the filament slots of the Bambu project
    assert len(colours) <= MAX_COLOURS, f'{mid}: {len(colours)} colours, the print shop takes {MAX_COLOURS}: merge some in PRINT'
    assert set(colours) == set(PARTS[mid]), f'{mid}: PARTS does not match the printed colours: {set(colours) ^ set(PARTS[mid])}'
    printed = svg(w, h, [(P(plate), dark, None)] + [(g, c, None) for (c, _), v in by.items() for g, _ in v], (0, .5))
    stl, tmf, bambu = HERE / 'stl' / f'{name}_mm.stl', HERE / '3mf' / f'{name}.3mf', HERE / 'bambu' / f'{name}-bambu.3mf'
    mesh(solid).export(stl)
    write_3mf(tmf, parts, name)
    write_bambu(bambu, parts, name)

    # Check what was written, not what was in memory.
    t = trimesh.load(stl)
    assert t.is_volume and t.body_count == 1, f'{mid}: the STL is not one watertight body'
    for path in (tmf, bambu):
        scene = trimesh.load(path)
        assert all(g.is_volume for g in scene.geometry.values()), f'{mid}: a body of {path.name} is not watertight'
        assert len(scene.geometry) == len(parts), f'{mid}: {path.name} needs one object per part'
        assert np.allclose(scene.extents, t.extents, atol=.01), f'{mid}: {path.name} and the STL differ in size'
    size = ' x '.join(f'{v:.1f}' for v in t.extents)
    return f'{name}: {size} mm, {len(colours)} colours, watertight', doc, printed, w, [(c, PARTS[mid][c]) for c in colours]


def picture(doc, w):
    return Image.open(io.BytesIO(bytes(resvg_py.svg_to_bytes(svg_string=doc, width=round(w * 14), dpi=96)))).convert('RGBA')


def preview(name, results):
    sheet = Image.new('RGB', (1640, 1760), '#eef2f6')
    for n, (doc, w) in enumerate(results):
        im = picture(doc, w)
        sheet.paste(im, ((n % 2) * 820 + (820 - im.width) // 2, (n // 2) * 880 + (880 - im.height) // 2), im)
    sheet.save(HERE / name, optimize=True)


def legend(name, results):
    """The sheet for the print shop: each keychain as printed, with its colours in the order of the filament slots."""
    def font(weight, size):
        out = io.BytesIO()
        f = instantiateVariableFont(TTFont(BRAND / 'fonts' / 'nunito-latin.woff2'), {'wght': weight})
        f.flavor = None
        f.save(out)
        return ImageFont.truetype(io.BytesIO(out.getvalue()), size)
    head, code, text = font(900, 40), font(900, 30), font(600, 25)
    sheet = Image.new('RGB', (1800, 880 * len(results)), '#eef2f6')
    draw = ImageDraw.Draw(sheet)
    for n, (title, doc, w, colours) in enumerate(results):
        im, y = picture(doc, w), n * 880
        sheet.paste(im, ((840 - im.width) // 2, y + (880 - im.height) // 2), im)
        draw.text((880, y + 50), f'{title}: {len(colours)} cores, com a base', INK, head)
        for k, (c, what) in enumerate(colours):
            top = y + 124 + k * 80
            draw.rounded_rectangle((880, top, 944, top + 64), 12, c, '#94a3b8', 2)
            draw.text((964, top - 2), f'{k + 1}.  {c.upper()}', INK, code)
            draw.text((964, top + 34), what, CABLE, text)
            assert 964 + draw.textlength(what, text) < 1790, f'{title}: the legend of {c} is too long'
    sheet.save(HERE / name, optimize=True)


def main(ids):
    unknown = set(ids) - set(DESIGNS)
    if unknown:
        sys.exit(f'unknown id {", ".join(sorted(unknown))} (use {", ".join(DESIGNS)})')
    for d in ('svg', 'stl', '3mf', 'bambu'):
        (HERE / d).mkdir(exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(produce, ids or DESIGNS))
    for line, *_ in results:
        print(line)
    if not ids:
        preview('previsao.png', [(doc, w) for _, doc, _, w, _ in results])
        legend('previsao-3mf.png', [(title, printed, w, colours) for title, (_, _, printed, w, colours) in zip(TITLES, results)])


if __name__ == '__main__':
    main(sys.argv[1:])
