#!/usr/bin/env python3
"""Build the sticker for the chargers, autocolantes/, from the same drawing as Pic's keychain: PDF, SVG and previsao.png.

  uv run --python 3.13 --with-requirements requirements.txt python stickers.py

The PDF is at real size, all vector, CMYK only, lettering as outlines, no transparency, built to PDF/X-1a:2001. The cut
line is never in the file: a shop may print it. AGENTS.md says how to change the drawing. magnets.py uses this code too.

Units: a design is drawn at U units per mm, centred on 0, 0, y down.
"""
import re
import zlib

import pypdfium2 as pdfium
import segno
import zxingcpp
from PIL import Image
from shapely import affinity
from shapely.geometry import box
from shapely.ops import unary_union

import build as kc

OUT = kc.HERE / 'autocolantes'
U = 5
WHITE, YELLOW = kc.WHITE, kc.YELLOW

# ---------- drawn colour -> CMYK, in % ----------
# Set by hand: a generic conversion makes the greens and the orange muddy. Ink stays under 260 %, and the yellows and pale
# tints have no black. The build stops at a colour that is not here.
CMYK = {
    '#ffffff': (0, 0, 0, 0), '#facc15': (0, 18, 95, 0), '#ca8a04': (15, 48, 100, 8),
    '#0f172a': (50, 40, 30, 100), '#7f1d1d': (25, 100, 90, 40), '#fb7185': (0, 68, 30, 0),
    '#64748b': (62, 45, 30, 10), '#94a3b8': (42, 28, 18, 2), '#cbd5e1': (20, 11, 7, 0), '#475569': (70, 53, 38, 22), '#1e293b': (78, 65, 42, 58),
    # car
    '#ff6b4a': (0, 70, 72, 0), '#ff7a59': (0, 63, 65, 0), '#d24a2c': (10, 82, 92, 2), '#fd6f6d': (0, 72, 42, 0), '#c2410c': (12, 86, 100, 4),
    '#1f2937': (75, 62, 45, 60), '#334155': (78, 62, 42, 35), '#cdeafe': (20, 2, 0, 0), '#e8f6ff': (8, 0, 0, 0), '#ffe8d2': (0, 11, 18, 0),
    # Ohmi
    '#22c55e': (72, 0, 82, 0), '#16a34a': (82, 8, 95, 0), '#14532d': (85, 35, 90, 42), '#dcfce7': (14, 0, 13, 0),
    # Postos PT
    '#0284c7': (85, 38, 2, 0), '#7dd3fc': (48, 2, 0, 0), '#0b3b5c': (100, 72, 35, 30), '#d6eefc': (16, 2, 0, 0),
    # Pic
    '#15201c': (50, 35, 40, 100), '#f2b33d': (2, 33, 85, 0), '#fce3a6': (0, 10, 42, 0), '#e6e9ee': (9, 5, 3, 0), '#93aad6': (45, 26, 0, 0),
    # the calculator
    '#db2777': (5, 94, 20, 0), '#be185d': (15, 100, 38, 4), '#ec4899': (0, 82, 5, 0), '#831843': (32, 100, 42, 34), '#f9a8d4': (0, 42, 0, 0),
    '#fbcfe8': (0, 23, 0, 0), '#f68ba4': (0, 56, 16, 0), '#fde7f2': (0, 11, 1, 0),
    # the loose cable
    '#0f5c59': (92, 30, 52, 10), '#0b3d3c': (92, 55, 62, 50), '#072b2b': (90, 58, 62, 48), '#f1f5f9': (5, 2, 1, 0), '#dc2626': (5, 96, 92, 0), '#d5efec': (17, 0, 8, 0),
    # the weathercock
    '#f7f4ec': (2, 2, 7, 0), '#e5e2d9': (9, 7, 13, 0), '#d9483b': (6, 84, 78, 0), '#f59e0b': (0, 44, 96, 0), '#e2e8f0': (11, 5, 3, 0), '#1d5fa8': (90, 62, 2, 0),
    '#2563eb': (84, 60, 0, 0), '#93c5fd': (42, 12, 0, 0), '#4ade80': (62, 0, 62, 0), '#92400e': (22, 78, 100, 28), '#0ea5e9': (76, 14, 0, 0), '#e0f2fe': (11, 1, 0, 0),
    # his solar panels: the lines and the glint, blended with the blue below
    '#85b9f3': (46, 17, 0, 0), '#86b9fb': (46, 17, 0, 0), '#467cb8': (73, 43, 8, 0), '#4a7fb9': (71, 42, 8, 0), '#5182ef': (68, 46, 0, 0),
    '#9bc6f5': (38, 14, 0, 0), '#9dc7f5': (37, 14, 0, 0), '#9cc9fb': (37, 13, 0, 0), '#9ec7fc': (37, 14, 0, 0),
    '#365314': (72, 38, 100, 42), '#d9f0fb': (14, 1, 0, 0),
}
assert max(map(sum, CMYK.values())) <= 260, 'too much ink'


# ---------- reading a mascot ----------
# The keychains only know four: the others lie in one layer, in paint order, without the shadow on the ground.
for new in ('ceme', 'cabosolto', 'renovaveis'):
    kc.SKIP[new], kc.LEVEL[new], kc.THROUGH[new] = {0}, {}, set()
PINK = '#fb7185'


def mascot(mid, skip=()):
    """The mascot's flat regions, [(shape, colour, shine bounds)], in its own units. Solid pink cheeks: blended, they turn grey."""
    els = [(i, k, g, c, 1 if c == PINK else o, s) for i, k, g, c, o, s in kc.elements(mid) if i not in skip]
    regs = [r[:3] for r in kc.visible(kc.flatten(mid, els))]
    return [(g, c, None if c == PINK else s) for g, c, s in regs]


# ---------- drawing ----------
def fit(regs, k, dx, dy):
    """Scale by k, then move, in design units."""
    def go(g):
        return affinity.translate(affinity.scale(g, k, k, origin=(0, 0)), dx, dy)
    return [(kc.P(go(g)), c, s and go(box(*s)).bounds) for g, c, s in regs]


def shape(regs):
    return unary_union([r[0] for r in regs])


def solid(g, fill, corner=26):
    """The outline: hollows narrower than twice fill are filled, and corners rounded, so nothing sticks out."""
    g = kc.fill_holes(g.buffer(fill, 32).buffer(-fill, 32))
    return g.buffer(-corner, 32).buffer(corner, 32)


def press_card(k=1.5):
    """The card in the car's hat band, k times its size in ../grupo/carro.svg: at that size IMPRENSA cannot be read."""
    return [(kc.P(affinity.translate(affinity.scale(g, k, k, origin=(159, 43)), -5, -2)), c, None) for i, _, g, c, *_ in kc.elements('carro') if i in (27, 28)]


# ---------- Pic ----------
def line(text, cx, y, em, colour='#15201c', track=.03):
    """A straight line of text, centred on cx, standing on y."""
    gl, total = kc.glyphs(text)
    k = em / kc.FONT['head'].unitsPerEm
    gap = track * em
    x0 = cx - (total * k + gap * (len(gl) - 1)) / 2
    return [(kc.P(affinity.translate(affinity.scale(g, k, k, origin=(0, 0)), x0 + x * k + i * gap, y)), colour, None) for i, (g, x, _) in enumerate(gl) if not g.is_empty]


PHOTO = 97.2, 140  # the page is as large as the drawing, which is cut to its outline, mm
UPLOAD = 'https://olhaoposto.ocarroeletrico.com/enviar'  # it proposes the chargers around the phone


def pic_photo():
    """For the chargers: the photo that comes out of Pic asks for one of this charger. White film, no transparent parts."""
    regs, _, _, extra = kc.oop()
    drawn = unary_union([r[0] for r in regs if not r[4]])
    body = solid(drawn.buffer(8, 32).union(extra.buffer(6, 32)), 26, 14)
    x0, y0, x1, y1 = body.bounds
    code = segno.make(UPLOAD, error='m', micro=False)
    rows = [list(r) for r in code.matrix]
    n, w = len(rows), 168
    m = 62 / n  # one module, in Pic's units
    left, top = 100 - w / 2 + 4.6 * m, y1 + 4.1 * m
    foot = top + n * m
    photo = kc.P(box(100 - w / 2, y1 - 60, 100 + w / 2, foot + 4.6 * m).buffer(-5).buffer(5, 32).difference(body))
    dots = unary_union([box(left + c * m, top + r * m, left + (c + 1) * m, top + (r + 1) * m) for r, row in enumerate(rows) for c, v in enumerate(row) if v])
    assert photo.contains(dots.buffer(4 * m)), 'the QR code needs its quiet zone'
    middle = (left + n * m + 4 * m + 100 + w / 2 - 6) / 2
    words = [part for k, t in enumerate(('Tira uma', 'foto a este', 'posto')) for part in line(t, middle, top + 20 + 17.5 * k, 13.8)]
    assert shape(words).distance(dots) > 4 * m, 'the caption is in the quiet zone of the QR code'
    plate = solid(body.union(photo.buffer(7, 32)), 14, 10)
    a0, b0, a1, b1 = plate.bounds
    k = PHOTO[1] * U / (b1 - b0)
    assert abs((a1 - a0) * k / U - PHOTO[0]) < .1, f'the drawing is {(a1 - a0) * k / U:.1f} mm wide: set PHOTO'
    return fit([(kc.P(plate), '#15201c', None), (photo, WHITE, None), (kc.P(dots), '#15201c', None), *words, *[r[:3] for r in kc.visible(regs)]], k, -k * (a0 + a1) / 2, -k * (b0 + b1) / 2)


# ---------- PDF ----------
def ink(colour):
    return tuple(v / 100 for v in CMYK[colour])


def num(*vs):
    return ' '.join(f'{v:.3f}'.rstrip('0').rstrip('.') for v in vs)


def write_pdf(path, regs, page, cut, title, shine):
    """PDF 1.3 by hand: filled paths and axial shadings, both DeviceCMYK, and nothing else."""
    k = 72 / 25.4
    page, cut = (v if isinstance(v, tuple) else (v, v) for v in (page, cut))
    hx, hy = page[0] / 2, page[1] / 2

    def pt(x, y):
        return num((x / U + hx) * k, (hy - y / U) * k)

    ops, shadings = [], []
    for g, c, s in regs:
        d = '\n'.join(pt(*r.coords[0]) + ' m ' + ' '.join(pt(*p) + ' l' for p in r.coords[1:-1]) + ' h' for p in kc.polys(g.simplify(.02)) for r in (p.exterior, *p.interiors))
        if not s:
            ops.append(f'{num(*ink(c))} k\n{d}\nf*')
            continue
        # The shine: the colour thinned towards white at the top left, plain from shine[1] on.
        x0, y0, x1, y1 = s
        a, b = tuple(v * (1 - shine[0]) for v in ink(c)), ink(c)
        # an objectBoundingBox gradient has its bands across the box's other diagonal: draw it in the unit square
        w, h = (x1 - x0) / U * k, (y1 - y0) / U * k
        left, up = (x0 / U + hx) * k, (hy - y0 / U) * k
        shadings.append(f'<< /ShadingType 2 /ColorSpace /DeviceCMYK /Coords [0 0 {shine[1]} {shine[1]}] /Extend [true true] /Function << /FunctionType 2 /Domain [0 1] /C0 [{num(*a)}] /C1 [{num(*b)}] /N 1 >> >>')
        ops.append(f'q\n{d}\nW* n\n{num(w, 0, 0, -h, left, up)} cm\n/S{len(shadings) - 1} sh\nQ')
    stream = zlib.compress('\n'.join(ops).encode('ascii'), 9)
    w, h, mx, my = page[0] * k, page[1] * k, (page[0] - cut[0]) / 2 * k, (page[1] - cut[1]) / 2 * k
    box_ = f'[0 0 {num(w, h)}]'
    trim = f'[{num(mx, my, w - mx, h - my)}]'
    date = '(D:20200101000000Z)'  # fixed, so two builds give the same file

    def text(s):
        return '<' + ('\ufeff' + s).encode('utf-16-be').hex() + '>'
    objs = [
        b'<< /Type /Catalog /Pages 2 0 R /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (FOGRA39) /RegistryName (http://www.color.org) /Info (Coated FOGRA39 \\(ISO 12647-2:2004\\)) >>] >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        f'<< /Type /Page /Parent 2 0 R /MediaBox {box_} /BleedBox {box_} /TrimBox {trim} /Contents 4 0 R /Resources << /ProcSet [/PDF] /Shading << {" ".join(f"/S{i} {s}" for i, s in enumerate(shadings))} >> >> >>'.encode(),
        f'<< /Length {len(stream)} /Filter /FlateDecode >>\nstream\n'.encode() + stream + b'\nendstream',
        f'<< /Title {text(title)} /Creator (stickers.py) /Producer (stickers.py) /CreationDate {date} /ModDate {date} /Trapped /False /GTS_PDFXVersion (PDF/X-1:2001) /GTS_PDFXConformance (PDF/X-1a:2001) >>'.encode(),
    ]
    out, at = bytearray(b'%PDF-1.3\n%\xe2\xe3\xcf\xd3\n'), []
    for i, o in enumerate(objs, 1):
        at.append(len(out))
        out += b'%d 0 obj\n' % i + o + b'\nendobj\n'
    start, fid = len(out), f'{zlib.crc32(stream):08x}' * 4
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1) + b''.join(b'%010d 00000 n \n' % a for a in at)
    out += f'trailer\n<< /Size {len(objs) + 1} /Root 1 0 R /Info 5 0 R /ID [<{fid}> <{fid}>] >>\nstartxref\n{start}\n%%EOF\n'.encode()
    path.write_bytes(out)


# ---------- checks and preview, on the files as written ----------
def render(path, dpi=600):
    page = pdfium.PdfDocument(path)[0]
    return page.render(scale=dpi / 72).to_pil().convert('RGB')


def check(name, path, page, cut):
    raw = path.read_bytes()
    stream = zlib.decompress(re.search(rb'stream\n(.*?)\nendstream', raw, re.S)[1]).decode()
    allowed = {'m', 'l', 'h', 'k', 'f*', 'q', 'Q', 'W*', 'n', 'cm', 'sh'}
    used = set(re.findall(r'(?<![\w/.])[A-Za-z]+\*?', stream))
    assert used <= allowed, f'{name}: unexpected PDF operators {used - allowed}'
    for bad in (b'/Font', b'/ExtGState', b'/SMask', b'DeviceRGB', b'/XObject', b'/Encrypt'):
        assert bad not in raw, f'{name}: {bad.decode()} in the file'
    p = pdfium.PdfDocument(path)[0]
    w, h = (v * 25.4 / 72 for v in p.get_size())
    page, cut = (v if isinstance(v, tuple) else (v, v) for v in (page, cut))
    assert abs(w - page[0]) < .02 and abs(h - page[1]) < .02, f'{name}: the page is {w:.2f} x {h:.2f} mm'
    l, b, r, t = p.get_trimbox()
    assert abs((r - l) * 25.4 / 72 - cut[0]) < .02 and abs((t - b) * 25.4 / 72 - cut[1]) < .02, f'{name}: wrong trim box'


def main():
    OUT.mkdir(exist_ok=True)
    name, regs, path = 'pic-posto-140', pic_photo(), OUT / 'pic-posto-140.pdf'
    write_pdf(path, regs, PHOTO, PHOTO, 'Pic, para os postos', (0, .5))
    check(name, path, PHOTO, PHOTO)
    assert [b.text for b in zxingcpp.read_barcodes(render(path, 300))] == [UPLOAD], 'the QR code does not read'
    # The same drawing with a clear background: a shop that finds the outline by itself takes a PDF's page for the shape.
    w, h = PHOTO[0] + 8, PHOTO[1] + 8  # 4 mm of nothing all around, or its editor cuts the border off
    drawn = [(affinity.translate(affinity.scale(g, 1 / U, 1 / U, origin=(0, 0)), w / 2, h / 2).simplify(.004), c, None) for g, c, _ in regs]
    doc = kc.svg(w, h, drawn, (0, .5))
    path.with_suffix('.svg').write_text(doc, encoding='utf-8')
    art = kc.picture(doc, w, 10)
    sheet = Image.new('RGB', art.size, '#dfe5ec')
    sheet.paste(art, (0, 0), art)
    sheet.save(OUT / 'previsao.png', optimize=True)
    print(f'{name}: {PHOTO[0]} x {PHOTO[1]} mm, QR code reads {UPLOAD}')


if __name__ == '__main__':
    main()
