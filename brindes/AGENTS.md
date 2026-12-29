# AGENTS.md: keychains, a sticker and magnets

The sticker and the magnets have their own sections at the end; the rest is about the keychains.

Four keychains made from the mascots: `carro`, `ohmigo`, `nap` (Postos PT) and `oop` (Pic). `build.py` is the only source. Never edit `svg/`, `stl/`, `3mf/`, `d3d/` or `previsao.png` by hand: change the script, rebuild, commit both.

Run from this folder:

```sh
uv run --python 3.13 --with-requirements requirements.txt python build.py          # all four, previsao.png and d3d/, about 20 s
uv run --python 3.13 --with-requirements requirements.txt python build.py ohmigo   # one, while trying things
```

Two builds on the same machine with the pinned versions give identical files. The build stops if letters touch, the plate is not one piece with one hole, the hole is under 1 mm from the art or not 1.5 mm from the edge, the plate is too thin around the art, a 3MF has more than `MAX_COLOURS` colours, one that is not in `FILAMENTS` or one that `PARTS` does not describe, or a written STL or 3MF is not watertight. Look at `previsao.png` (the SVGs) and `d3d/referencia.png` (the printed colours) as well: none of that says whether it looks right.

## What each file is for

- `svg/`: full colour with gradients, at real size in mm. For UV print. It has no cut line, white layer or laser margin: add them for acrylic.
- `stl/`: one body, no colour. The face shows only through the relief heights.
- `3mf/`: one object per colour, for multicolour printing, with the lettering split into its own `texto_*` objects so a shop can give it different settings. No gradients, and at most `MAX_COLOURS` colours, plate and lettering included. Each object's name ends in its hex.
- `d3d/`: the folder to send to the print shop, with all it needs and nothing else. `README.md` tells them, in pt-PT, what to do with the files.
  - `3mf/`: the same parts as Bambu Studio projects: a filament slot per colour, each part on its slot, an X1 Carbon and PLA Basic. Send these, not the `3mf/` above: Bambu Studio warns that a standard 3MF "is not from Bambu Lab", drops the part names and makes the shop match the colours by hand.
  - `referencia.png` and `cores-hex.csv`: each colour's slot, filament, code, hex and parts.
  - `svg/`: the drawings in the printed colours, flat.

## How a design works

1. `elements()` reads `../grupo/<id>.svg` and numbers its shapes from 0 in file order. `SKIP`, `LEVEL` and the indexes inside the design functions use those numbers, so changing a mascot's SVG means checking them again.
2. `flatten()` turns the shapes into flat regions in three layers: the floor (`REAR`, `BODY`), `FEAT` on it and `TOP` on that. Regions of one layer never overlap, and a layer stays whole under the next. `paint()` puts something on top, `write()` adds lettering along a line, and `visible()` gives the flat picture for the SVGs.
3. `produce()` scales the art to `SIZE`, adds the outline and the ring, and writes the files. The outline adds 2 to 4 mm, as `OUTLINE` says for each mascot, and the ring up to about 3 mm more.

## What to change for what

| To change | Edit |
| --- | --- |
| Size, outline, hole, thickness, relief | The constants at the top (mm) |
| Where the address runs | The line given to `write()`. The text stretches to fill it, so a longer line gives bigger letters. Letters stand to the left of the reading direction |
| Letter spacing | `track` in `write()` |
| Printed colours | `PRINT`: drawn colour to filament, per mascot. Only what is in `FILAMENTS`, the solid colours sold of Bambu PLA Basic, can be printed. The files in `svg/` keep the drawn colours |
| What the print shop reads of each colour, and the number of its filament slot | `PARTS`, in pt-PT |
| The print shop's instructions | `guide()`, in pt-PT |
| Printer, filament, prime tower position of the Bambu project | `BAMBU` |
| Outline colour, ring position | The design function's return value. As the ring's y, `None` places it as low as it fits and `'in'` puts the hole through the top of the art |
| Plate behind curved text | `band()`, in the fourth return value: an arc past the tallest letter by `EDGE`. The outline does not follow the lettering |
| Where the plate is cut out | The fifth return value, only Ohmi's |

## Decisions to keep

- The address is part of the drawing: the road for the car, the left side for Ohmi, the lens ring for Pic, around the pin for Postos PT. Loose strips of text were tried first and looked weak and fragile. Under Ohmi there is only the cable, in the near-black of his eyes, and it stops before the letters.
- Details lie on whole colours, never inlaid down to the plate: the print shop asked for it, because the road printed in pieces around the letters and left holes between them. It also takes fewer filament changes. The exception is `THROUGH`.
- The lettering on the plate is low (`LETTERS`), below the mascot. The hole is 1.5 mm from the edge, so a split ring goes in; the build checks it. Both came from the first printed samples.
- The car's hole goes through his hat, with no ring on top: smaller, and nothing that sticks out to break.
- The car and Pic have a thin outline (0.9 mm): the wide one was too much brown and too much black. Pic's flash rays keep the wide one, because thin they would snap.
- No letter makes a bump: the edge along an address is an arc. The rest of the outline keeps its shape, with its straight lines and the dips beside the ring of Postos PT and between Pic's rays. Curves that fill every hollow were tried and looked worse, above all on Ohmi, who has to stay round.
- The car's plate runs straight from the microphone down the arm, with a shallow dip between the microphone and the hat. That corner was also tried filled with a straight edge and cut back to the cab: the dip was preferred.
- Ohmi's plate is cut out between the address and the body. The hand, the pins and the cable hold the address: keep the three bridges.
- Every face is smooth: ironing on and a smooth plate, in `BAMBU`.
- The bolt on Postos PT prints in one colour: with an outline, the yellow inside was too thin to fill.
- The lettering is its own 3MF object per colour (`texto_*`), apart from the rest of the same colour: it is printed with settings of its own.
- The subdomain is in yellow (amber on Pic), the domain in white. The car has no subdomain.
- The outline is a dark tone of the mascot's own colour. In print it is the closest filament: the darkest green sold is Ohmi's plate, so his arms take the colour of the body.
- Ohmi's cheeks are solid pink: the original translucent pink turns brown on green.

## Printing limits

- Nunito Black, lower-case x-height from 1.8 to 2.4 mm. Keep strokes over 0.6 mm and gaps between letters over 0.2 mm for filament printing.
- The 3D files leave out what is too fine: the microphone lines and the outline of the number plate's bolt. See `for_3d` in `carro()`. The press card and its IMPRENSA lettering are not drawn at all: they cannot be read on a keychain, so the hat is plain.
- A light colour needs 0.6 mm to hide a dark one below. Keep `FEAT` that far above `BODY`, and every height a multiple of the 0.2 mm layer.
- To fit `MAX_COLOURS`, merge a colour in `PRINT` with a close one already on the same keychain, and check in `d3d/referencia.png` that the parts that touch can still be told apart. The car's cheeks go the other way, to a solid pink: the blended one vanishes on the orange.
- The address only prints with the Arachne wall generator, set in `BAMBU`. With Classic, the preset's, the car's and Ohmi's "e" lose their bar and read as "c"; `detect_thin_wall` breaks every letter. After changing the size or the lettering, slice and read the address in the preview.
- After changing `write_bambu()` or `BAMBU`, open the four projects in Bambu Studio and slice them: the build cannot tell whether it accepts them. All filaments must read PLA Basic (a file name there means the slot lost its preset), and the prime tower must fit the plate.
- `Purging volumes` shows in orange in Bambu Studio because `purge()` only approximates its values. `Re-calculate` there sets them for the shop's real filaments.
- Some filament shops take only 4 colours plus the base. For that, draw eyes and mouth as cut-outs that show a black base, which saves a colour, and merge similar tones. That variant is not in this repo.
- Supplier prices and emails stay out of this repo. So do supplier names, except for the folder `d3d/`, which the maintainer named.

## Stickers

`stickers.py` draws one sticker, for the chargers, with the functions of `build.py`, and writes `autocolantes/`: a PDF, an SVG and `previsao.png`. Never edit them by hand.

```sh
uv run --python 3.13 --with-requirements requirements.txt python stickers.py
```

- `pic-posto-140` asks for something: the photo that comes out of Pic has a QR code to the upload page (`UPLOAD`), which proposes the chargers around the phone. The build reads the code back.
- It is cut to its outline, on white outdoor film with a removable adhesive. Clear film was tried and dropped: without white ink behind it, white is bare film and amber disappears on a dark surface.
- Send the SVG when the shop traces the outline itself: it takes the page of the PDF for the shape.
- Small round stickers of the seven mascots were drawn and dropped by the maintainer's choice.
- The cut line is never in the PDF: a shop may print it.
- PDFs are written by hand, to PDF/X-1a:2001: CMYK only, no fonts, no transparency, FOGRA39 as the output intent. The build checks that, but it is not a certified preflight.
- Colours come from the `CMYK` table, set by hand. Print is duller than the screen, above all the green, the orange and the blue: do not chase the hex.

## Magnets

`magnets.py` draws seven fridge magnets cut to shape, at most 58 mm, and writes `imanes/`: a PDF each and `previsao.png`. It uses the drawing and PDF code of `stickers.py`, so what is said there about print holds here.

```sh
uv run --python 3.13 --with-requirements requirements.txt python magnets.py
```

- They are not the keychains without the hole: a magnet bends where it is thin. `solid()` fills the hollows and rounds the corners, and the build stops if the outline has a neck or a limb narrower than `STRONG`. Corner slivers under 2 mm² are let through.
- The address is on something that belongs to the mascot: the car's road, Pic's lens ring, the water under the weathercock, Ohmi's speech bubble, the folded map Postos PT stands on, the price tag the calculator holds. A bowl shared by all of them was tried and rejected.
- Cabo Solto promotes the game: tilted, out of a comic burst with `#CaçaAosPostos`. The open grin is only for this drawing; the mascot in `../grupo/` keeps the smirk.
- Start from `../grupo/`, not from the keychains, which leave things out. Ohmi is taller and slimmer than there, in his own greens: brighter ones were tried and rejected. The car's press card is larger (`press_card()`), or IMPRENSA cannot be read.
- With a subdomain, the address takes two lines: the subdomain large, in yellow, and the domain below, in white.
- The outline is plain colour for at least `BORDER`, because the shop traces the cut itself. The cut line is not in the PDF.
