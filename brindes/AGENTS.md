# AGENTS.md: keychains

Four keychains made from the mascots: `carro`, `ohmigo`, `nap` (Postos PT) and `oop` (Pic). `build.py` is the only source. Never edit `svg/`, `stl/`, `3mf/` or `previsao.png` by hand: change the script, rebuild, commit both.

Run from this folder:

```sh
uv run --python 3.13 --with-requirements requirements.txt python build.py          # all four and previsao.png, about 15 s
uv run --python 3.13 --with-requirements requirements.txt python build.py ohmigo   # one, while trying things
```

Two builds on the same machine with the pinned versions give identical files. The build stops if letters touch, the plate is not one piece with one hole, the hole is under 1 mm from the art, or a written STL or 3MF is not watertight. Look at `previsao.png` as well: none of that says whether it looks right.

## What each file is for

- `svg/`: full colour with gradients, at real size in mm. For UV print. It has no cut line, white layer or laser margin: add them for acrylic.
- `stl/`: one body, no colour. The face shows only through the relief heights.
- `3mf/`: one object per colour, for multicolour printing. No gradients.

## How a design works

1. `elements()` reads `../grupo/<id>.svg` and numbers its shapes from 0 in file order. `SKIP`, `LEVEL` and the indexes inside the design functions use those numbers, so changing a mascot's SVG means checking them again.
2. `flatten()` turns the shapes into flat regions that never overlap. `paint()` puts something on top, `write()` adds lettering along a line.
3. `produce()` scales the art to `SIZE`, adds the outline and the ring, and writes the files. The outline adds about 4 mm, the ring up to about 6 mm more.

## What to change for what

| To change | Edit |
| --- | --- |
| Size, outline, hole, thickness, relief | The constants at the top (mm) |
| Ohmi's tail | `TAIL`: four cubic Beziers in the mascot's units, y down. Keep each start equal to the previous end. The `7 + 8 * ...` in `ohmigo()` is its half-width |
| Where the address runs | The line given to `write()`. The text stretches to fill it, so a longer line gives bigger letters. Letters stand to the left of the reading direction |
| Letter spacing | `track` in `write()` |
| Outline colour, ring position | The design function's return value. `None` as the ring's y places it as low as it fits |
| Smooth outline behind curved text | The last return value. Without it the outline follows each letter |

## Decisions to keep

- The address is part of the drawing, never a label beside it: the road for the car, the tail for Ohmi, the lens ring for Pic, around the pin for Postos PT. Loose strips of text were tried first and looked weak and fragile.
- The subdomain is in yellow (amber on Pic), the domain in white. The car has no subdomain.
- The outline is a dark tone of the mascot's own colour.
- Ohmi's arms are mirrored to leave room for the tail, and his cheeks are solid pink: the original translucent pink turns brown on green.
- Ohmi is not final: the maintainer still wants to change him.

## Printing limits

- Nunito Black, lower-case x-height from 2.2 to 2.8 mm. Keep strokes over 0.6 mm and gaps between letters over 0.2 mm for filament printing.
- The 3D files leave out what is too fine: the IMPRENSA lettering, the microphone lines, the outlines of the press card and of the number plate's bolt. See `for_3d` in `carro()`.
- A filament shop may take only 4 colours plus the base. For that, draw eyes and mouth as cut-outs that show a black base, which saves a colour, and merge similar tones. That variant is not in this repo.
- Nothing here has been printed yet.
- Supplier names, prices and emails stay out of this repo.
