# Dunce Derby graphic profile

> **Game repository copy.** Copied from the landing repository (`duncederby-landing`, commit
> 90c17b6; checked again against c7fb212, whose changes concern the landing page only). Paths
> below that start with `src/profile/` live in `shared/src/profile/` (pure data and grids) or
> `client/src/profile/` (canvas, CSS, Vite plugin) here; paths that start with `src/half-baked/`
> live in the game's own folder, `games/half-baked/`. What the game adds or does differently is in
> section 16 at the end.

This document is the single source of truth for how Dunce Derby looks and moves. It is written so
it can be copied unchanged into the game repository. The code that implements it lives in
`src/profile/` (palettes, fonts, pixel stage, sprites, motion) and `src/half-baked/` (the cake,
the scoring and the scale). Where this document and the code disagree, the code's tests decide and
this document gets fixed.

**The match format is not decided yet** (how many rounds, how a match is won). Public copy and
specimens must not promise one: they use neutral labels such as "Host loses" or "Host vs Chat"
instead of a score. The score display stays a UI primitive, shown with sample numbers.

## 1. The principle: what you see is what is scored

Dunce Derby is pixel art because pixel art makes the judging honest. In Half Baked the cake is a
set of virtual pixels and the score is the number of cake pixels on each side of the cut. The scale
judges exactly what the eye sees.

- Never score from hidden sub-pixel geometry, smooth curves or anything the player cannot see.
- The visible cake silhouette and the scored area are the same set of pixels. Decorations may sit
  on top of the cake (they are cake pixels too). A shadow may sit outside the cake, but it must
  read clearly as a shadow (dithered, never a cake color, never touching the cake) and it is never
  counted.
- The displayed numbers, the tilt of the scale and the reaction line all come from the same pixel
  counts, in one function (`judgeCut` in `src/half-baked/scoring.ts`), so they can never disagree.

## 2. Grid and stages

Game scenes are drawn on a canvas at a fixed virtual resolution. One virtual pixel is the smallest
thing that exists.

| Stage | Virtual size | Orientation | Used for |
|-------|--------------|-------------|----------|
| Phone stage | 180 x 320 | Portrait | What a viewer plays on their phone |
| Host stage | 320 x 180 | Landscape, 16:9 | The big screen the streamer captures |
| Demo stage | 180 x 148 | Landscape | A playable round next to page text (the landing page): the plate and the scale share one space |

- Every position, size and sprite placement is a whole number of virtual pixels.
- The host stage at 4x is exactly 1280 x 720, at 6x exactly 1920 x 1080.

## 3. Scaling

- Scale up by whole numbers only, with nearest-neighbor sampling. No smoothing, no fractional
  scale, no CSS `transform: scale()` on a stage.
- The scale is counted in device pixels, so one virtual pixel is always an exact square of
  physical pixels, also at device pixel ratios such as 1.5 or 2.625.
- A stage is never shown smaller than 1 CSS pixel per virtual pixel. Smaller would be downscaling,
  which is forbidden. When a stage does not fit, the page around it must make room (for example a
  full-bleed figure), never the stage.
- "Fit" stages pick the largest whole-number scale that fits their container and re-fit on
  resize, orientation change and browser zoom.
- "Fixed" stages show an exact CSS size (a 1x thumbnail, the 4x capture view). If the device pixel
  ratio makes that a fractional number of device pixels, the stage says so: colors stay exact,
  but some pixel rows are one device pixel wider. Capture at 100 % zoom on a 1x display for a
  pixel-exact 1280 x 720 picture.

Implementation: `src/profile/pixel-stage.ts` (`chooseScale` is unit tested).

## 4. Color

### Rules

- A palette has exactly 16 colors. Everything that is drawn uses the active palette only: CSS,
  canvas, sprites, generated images. The only other values allowed are `transparent` and
  `currentColor`.
- Code never contains a hex value outside `src/profile/palettes.ts`. It names a **role**
  (`cake`, `outline`) or an **alias** (`on-primary`), and switching the palette is one attribute:
  `<html data-palette="party-paper">`.
- Every palette defines the same 16 roles. Aliases map a semantic use to one of the 16 roles per
  palette, so "text on a red stamp" can be light in one palette and dark in another without a 17th
  color.
- Contrast: all text pairings meet WCAG AA (4.5:1), the focus ring and button boundaries 3:1. The
  edge of the scored cake (`cake-shade` on `plate`) is at least 3:1, because that edge is the score.
- Distinctness: every pair of colors in a palette is at least 0.06 apart in OKLab, so neighbors
  survive video compression. At 4x on a stream a virtual pixel is a 4 x 4 block, which also keeps
  color from bleeding under 4:2:0 chroma subsampling.
- These rules are unit tests (`src/profile/palettes.test.ts`); a palette that breaks one does not
  build.

### Roles

| Role | Use |
|------|-----|
| `bg` | Page background |
| `surface` | Panels and the game stage |
| `outline` | Darkest color: sprite outlines, borders, hard shadows |
| `ink` | Main text |
| `muted` | Secondary text, inactive things |
| `primary` | Main action, the host |
| `secondary` | Second action color, the chat |
| `accent` | Highlights and party color |
| `success` | Good results, berry leaves |
| `danger` | Bad results, the ROTTED stamp, berries and jam |
| `cake` | Sponge on a cut face, shaded side of piped blobs |
| `cake-shade` | Cake crust, the edge of the scored area and of every piece |
| `frosting` | Frosting decorations, the brain cell |
| `plate` | Plate and scale metal |
| `paper` | Dunce cap paper |
| `paper-shade` | Dunce cap shadow side |

### Aliases

| Alias | Use | Chalkboard | Party Paper | Arcade Night |
|-------|-----|------------|-------------|--------------|
| `text` | Body text | `ink` | `ink` | `ink` |
| `text-muted` | Secondary text | `muted` | `muted` | `muted` |
| `border` | Borders of buttons, panels and badges | `outline` | `outline` | `outline` |
| `stage` | Background of the game stage | `surface` | `surface` | `surface` |
| `focus` | Keyboard focus ring | `primary` | `outline` | `accent` |
| `on-primary` | Text on a primary fill | `outline` | `outline` | `outline` |
| `on-secondary` | Text on a secondary fill | `outline` | `outline` | `outline` |
| `on-accent` | Text on an accent fill | `outline` | `outline` | `outline` |
| `on-success` | Text on a success fill | `outline` | `outline` | `outline` |
| `on-danger` | Text on a danger fill (the ROTTED stamp) | `ink` | `surface` | `outline` |
| `icing` | The cake's top: pale buttercream (pink in Party Paper, whose paper is the blue cap) | `paper` | `frosting` | `paper` |
| `piping` | Piped blobs along a stretch of the cake's edge | `primary` | `accent` | `primary` |

### Chalkboard

Dark classroom greens and slate, chalk white, soft chalk colors, cream paper and one strong red.

| Role | Hex | Notes |
|------|-----|-------|
| `bg` | `#1b3227` | Board green |
| `surface` | `#2a4a3a` | Lighter board green |
| `outline` | `#0b1511` | Near-black slate |
| `ink` | `#f3f1e7` | Chalk white |
| `muted` | `#a8c4b3` | Chalk dust |
| `primary` | `#f6d55c` | Yellow chalk |
| `secondary` | `#8ec4ec` | Blue chalk |
| `accent` | `#c9a6f2` | Lilac chalk |
| `success` | `#8edb8c` | Green chalk |
| `danger` | `#cc2a20` | The one strong red |
| `cake` | `#d89a52` | Sponge |
| `cake-shade` | `#7e4625` | Crust |
| `frosting` | `#f8bcd5` | Pink frosting |
| `plate` | `#d0dadb` | Pale slate plate |
| `paper` | `#eedcae` | Cream paper |
| `paper-shade` | `#b39c6a` | Paper in shadow |

### Party Paper

Warm cream background, white cards, saturated party colors and dark ink outlines.

| Role | Hex | Notes |
|------|-----|-------|
| `bg` | `#f9e9c8` | Warm cream |
| `surface` | `#ffffff` | White card |
| `outline` | `#1e1226` | Dark ink |
| `ink` | `#3b2851` | Plum ink for text |
| `muted` | `#6d5a72` | Faded ink |
| `primary` | `#ff6a3d` | Party orange |
| `secondary` | `#4f93f8` | Party blue |
| `accent` | `#ffc928` | Party yellow |
| `success` | `#38b46c` | Party green |
| `danger` | `#d61f48` | Party red |
| `cake` | `#e2a050` | Sponge |
| `cake-shade` | `#8e4b26` | Crust |
| `frosting` | `#ffbcdc` | Pink frosting |
| `plate` | `#d9cdef` | Lilac plate |
| `paper` | `#c4e6f6` | Blue paper (the white is taken by the cards) |
| `paper-shade` | `#7fa9d2` | Blue paper in shadow |

### Arcade Night

Deep navy and purple with a few bright highlights: yellow, violet, cyan, green and a hot red.

| Role | Hex | Notes |
|------|-----|-------|
| `bg` | `#0f0c25` | Deep navy |
| `surface` | `#221a4b` | Night purple |
| `outline` | `#04030d` | Near black |
| `ink` | `#f1eeff` | Cool white |
| `muted` | `#a69ddb` | Lavender gray |
| `primary` | `#ffd23f` | Coin yellow |
| `secondary` | `#b48cff` | Violet |
| `accent` | `#33e1ed` | Cyan |
| `success` | `#6cf08a` | Neon green |
| `danger` | `#ff4d5e` | Hot red |
| `cake` | `#e39352` | Sponge |
| `cake-shade` | `#8a3a29` | Crust |
| `frosting` | `#ffb8e3` | Pink frosting |
| `plate` | `#c4c9ee` | Pale steel plate |
| `paper` | `#fff2d2` | Warm white paper |
| `paper-shade` | `#7f6fb8` | Paper in violet shadow |

Implementation: `src/profile/palettes.ts` (data), `src/profile/tokens.ts` (CSS custom properties
`--c-<role>` and `--c-<alias>`, served as `virtual:profile/tokens.css`).

## 5. Typography

### Rules

- Pixel fonts only, self-hosted, weight 400 only, `font-synthesis: none` (synthetic bold smears
  pixels).
- A font is rendered only at whole multiples of its native size: the size at which one font pixel
  is one CSS pixel. Line heights are whole numbers of font pixels, so baselines land on the grid.
- On a stage, text is drawn at the native size (or a whole multiple), rasterized once and
  thresholded to one palette color. No anti-aliased edges, no colors outside the palette.
- Body text is never below 16 CSS px.

### Candidate fonts

| Font | Native size | Cap height | License | Character |
|------|-------------|------------|---------|-----------|
| Press Start 2P | 8 px | 7 px | OFL-1.1 | Heavy monospaced arcade capitals on an 8x8 grid. Loud and unmistakable, wide on small screens. |
| Silkscreen | 8 px | 5 px | OFL-1.1 | Small, light capitals (lower case is drawn as small capitals). Calm and tidy, smallest on a stage. |
| Jersey 10 | 18.667 px (56/3) | 10 px | OFL-1.1 | Condensed sports-jersey letters with real lower case. Easiest to read in running text. |

Native sizes were measured from the font outlines (units per em divided by the glyph grid).
Licenses were verified in each @fontsource package: the SPDX id in `package.json` and
`metadata.json`, and the full OFL 1.1 text in its `LICENSE` file.

### Type scale

Multiples of the native size, narrow / wide (from 720 CSS px). Sizes in CSS px.

| Step | Press Start 2P | Silkscreen | Jersey 10 |
|------|----------------|------------|-----------|
| small | 2x / 2x (16) | 2x / 2x (16) | 1x / 1x (18.667) |
| body | 2x / 2x (16) | 2x / 2x (16) | 1x / 1x (18.667) |
| lead | 2x / 3x (16, 24) | 2x / 3x (16, 24) | 1x / 2x (18.667, 37.333) |
| h3 | 2x / 3x (16, 24) | 3x / 3x (24) | 1x / 2x (18.667, 37.333) |
| h2 | 3x / 4x (24, 32) | 3x / 4x (24, 32) | 2x / 3x (37.333, 56) |
| h1 | 3x / 5x (24, 40) | 4x / 6x (32, 48) | 2x / 3x (37.333, 56) |
| display | 4x / 6x (32, 48) | 6x / 8x (48, 64) | 3x / 4x (56, 74.667) |

Line heights are set per step in font pixels. Jersey 10's running text gets room between lines:
small 24, body 25 and lead 24 font pixels (2.4 to 2.5 times its 10 px cap height), so at 1x a
body line is 25 CSS px and at 2x a lead line 48 CSS px.

Running text in Jersey 10:

- Paragraphs that are read, not scanned (the landing page's description, the instruction next to
  the cake and the three steps), use the lead step: 1x on phones, 2x from 720 px. They stay
  within about 45 characters per line.
- Short headings balance their lines and short paragraphs avoid one-word last lines
  (`text-wrap: balance` and `pretty`).

Implementation: `src/profile/fonts.ts` (unit tested), CSS custom properties `--fs-<step>` and
`--lh-<step>`. Switching the font is one attribute: `<html data-font="silkscreen">`.

## 6. UI primitives

- The UI pixel unit `--u` is 2 CSS px. Borders, shadows, padding and gaps are multiples of it.
- Pixel borders have notched corners (four offset box-shadows, corners left empty). Shadows are
  hard, offset by whole units, in `outline`. No rounded corners, no blur, no gradients.
- Primitives: button (default, hover, pressed, focus, disabled), panel, badge, score display
  ("Host 2-1 Chat", sample numbers; the match format is not decided) and the ROTTED stamp.
  Implementation: `src/profile/css/ui.css`; on stages, `drawScore` and `drawLabel` in
  `src/profile/stage-ui.ts`.
- Focus is always visible: a 2-unit ring in the `focus` alias, offset from the element.
- The ROTTED stamp belongs to a lost match only. It is never used as a reaction to a single round.

## 7. Motion

- Positions may tween smoothly, but are rounded to whole virtual pixels when drawn.
- Sprites are never rotated freely and never scaled by a non-integer factor. A tilted thing is a
  separate drawn sprite (the scale beam has one sprite per tilt step).
- The scale tips in fixed steps, one step at a time.
- Scaling effects use whole factors in discrete frames (the HTML stamp lands at 2x, then 1x; the
  stage stamp at 3x, then 2x), never a tween of the scale.
- Nothing fades. Alpha blending would create colors outside the palette, so things appear,
  disappear or move; they never become partly transparent.
- `prefers-reduced-motion: reduce` skips drops, slides and shakes and shows the end state
  directly, after the same short hold.
- There is no sound. Nothing may depend on it.

Implementation: `src/profile/motion.ts` (easing, whole-pixel tweens, shared timings).

## 8. Art

All artwork must be original. Third-party fonts are permitted under their verified open licenses.

No emotes, memes, existing game characters, brand logos or other copyrighted material.

## 9. Sprites

### Format

A sprite is a grid of palette roles, never of hex values, so it recolors with the palette. In code
it is written as rows of characters with a legend (`src/profile/sprites/grid.ts`):

| Char | Role | Char | Role |
|------|------|------|------|
| `.` | transparent | `#` | `outline` |
| `y` | `primary` | `b` | `secondary` |
| `a` | `accent` | `g` | `success` |
| `r` | `danger` | `m` | `muted` |
| `c` | `cake` | `C` | `cake-shade` |
| `f` | `frosting` | `l` | `plate` |
| `p` | `paper` | `P` | `paper-shade` |
| `i` | `ink` | `s` / `k` | `surface` / `bg` |

A sprite may add its own characters for aliases (the stage stamp maps `o` to `on-danger`).

### Conventions

- 1 px `outline` around every shape, flat fills, light from the top left (the shaded side is on the
  right). In the dark palettes the outline melts into the background; the fill carries the shape.
- No isolated single pixels of detail and no 1 px gaps: they do not survive video compression.
- Do not use `ink`, `surface` or `bg` in sprites. `ink` flips from light to dark between palettes,
  and the other two are backgrounds.
- Sizes: icons 16 x 16, characters 32 x 32, viewer avatar parts 16 x 16 (layered), scale parts and
  the wordmark as needed. Sprites may be drawn at a whole-number scale (2x on the host stage).
- Anchors are named constants next to the art: `HOST_CAP_ANCHOR` (top of the host's head) and
  `CAP32_BRIM` (center of the cap's brim) place the cap; `KNIFE_SEAM_X` puts the knife's blade
  seam on the cut; `PIVOT_IN_BEAM`, `PAN_ANCHOR` and `BASE_ANCHOR` assemble the scale.
- Every sprite goes through the manifest (`src/profile/sprites/manifest.ts`). The style guide shows
  each one at 1x and enlarged, in the active palette.

### Viewer avatars

A viewer is composed from three 16 x 16 layers: head, face, hat or hair (4 of each), plus a head
color (8) and a hat color (up to 7). The same seed always gives the same viewer. Color contract:
heads are filled with `paper` and hats with `secondary`; the composer swaps those two for the chosen
colors. Faces use `outline`, plus `danger` or `frosting` for mouths and cheeks.

### The sprites

The table lists every manifest id and its size. A replacement PNG must have exactly this size.

<!-- sprite-table:start -->
| Sprite id | Size (px) | Use |
|-----------|-----------|-----|
| `cast-host` | 33 x 48 | The Host (hand-drawn, converted from PNG) |
| `cast-judge` | 31 x 47 | The Judge with his sign (hand-drawn, converted from PNG) |
| `cast-chat` | 22 x 46 | The plain Chat figure: the Challenger on the host screen |
| `cast-cap` | 17 x 21 | Dunce cap overlay for 48 px figures, paper-shade edge on the head |
| `logo-wordmark` | 41 x 39 | The DUNCE DERBY wordmark with the cap |
| `dunce-cap-16` | 16 x 16 | Dunce cap, small: favicon, loser icon |
| `dunce-cap-32` | 32 x 32 | Dunce cap, large: the phone of a capped Challenger |
| `knife` | 6 x 19 | Cut marker; blade seam on the cut |
| `scale-base` | 39 x 30 | Scale post and foot |
| `scale-beam-l3` | 123 x 28 | Scale beam, tilt step -3 |
| `scale-beam-l2` | 123 x 28 | Scale beam, tilt step -2 |
| `scale-beam-l1` | 123 x 28 | Scale beam, tilt step -1 |
| `scale-beam-0` | 123 x 28 | Scale beam, tilt step 0 |
| `scale-beam-r1` | 123 x 28 | Scale beam, tilt step 1 |
| `scale-beam-r2` | 123 x 28 | Scale beam, tilt step 2 |
| `scale-beam-r3` | 123 x 28 | Scale beam, tilt step 3 |
| `scale-pan` | 54 x 10 | Scale pan on its stem |
<!-- sprite-table:end -->

## 10. Replacing a placeholder with a hand-made PNG

1. **Palette.** Draw with the 16 colors of the **source palette, Party Paper** (section 4), and
   nothing else. Ready-made palette files are in `assets/palettes/party-paper.hex` (Aseprite,
   Lospec) and `assets/palettes/party-paper.gpl` (GIMP, Aseprite, Krita). Each color stands for its
   role, so the finished sprite is drawn in whichever palette is active, exactly like a code-drawn
   placeholder: a pixel painted in Party Paper's `cake` color becomes Chalkboard's `cake` color.
2. **Transparency.** Pixels are either fully opaque or fully transparent (alpha 0). No soft edges,
   no anti-aliasing, no partly transparent pixels.
3. **Size.** Exactly the size in the table above, at 1x: one image pixel is one virtual pixel. Do
   not upscale; the game scales.
4. **Name.** `assets/sprites/<sprite id>.png`, for example `assets/sprites/dunce-cap-16.png`.
5. **Color contracts.** Viewer heads use `paper` (`#c4e6f6`) for the part that takes the head
   color; hats use `secondary` (`#4f93f8`) for the part that takes the hat color.
6. **Aliases.** A PNG can only name roles. Where a code-drawn sprite uses an alias (the stage
   stamp's letters use `on-danger`), the PNG pixel names the role that the alias means in Party
   Paper (`surface`), and that role is used in every palette. Check such sprites in all three
   palettes in the style guide.
7. **Export.** PNG, 8-bit RGBA or indexed. Color profiles and gamma chunks are ignored: the raw
   values are read.
8. **Build.** Run `npm run dev` or `npm run build`. The build validates every file in
   `assets/sprites/` and stops with an error that names the file, the color and where it was found,
   for example:
   `assets/sprites/dunce-cap-16.png: colors outside the source palette (Party Paper): #ff00ff (1 px, first at 3,5)`.
   A wrong size, a partly transparent pixel or a file name that is not a manifest id also stop it.
9. **Check.** The style guide's Sprites section marks the sprite "from PNG". The favicon and the
   social preview image are regenerated from it.

The source palette is a separate constant (`SOURCE_PALETTE` in `src/profile/defaults.ts`). Once
PNGs exist, do not change it or Party Paper's hex values: the PNGs would stop matching.

## 11. Half Baked: the cake, the cut and the scale

### The cake

- Seen from the top, with even thickness: area is weight.
- Generated from a seed with integer-only arithmetic, so every device gets the same cake from the
  same seed (`src/half-baked/cake.ts`).
- Every cake is one 4-connected blob without holes, between 72 and 112 pixels wide and at most 88
  tall, clearly irregular (at most 90 % of it overlaps its own mirror image, and cutting through the
  middle of its bounding box is at least 4 points off), and it has at least one cut in the great
  band. Candidates that fail are re-rolled deterministically. Some cakes have no exactly equal cut on
  a column boundary; that is fine as long as a great cut exists.

### Drawing the cake

One look for every cake: a buttercream cake seen straight from above. The cake colors are
`cake-shade`, `icing`, `piping`, `cake`, `danger` and `success`; the plate and the shadow use none
of them.

- **Before the cut only the top shows.** No front edge, no thickness: height, sponge and jam are
  saved for the reveal. Every cake pixel is drawn in a cake color and no other pixel is.
- **Crust.** Every pixel of the set with a neighbor outside it (left, right, up or down) is
  `cake-shade`. It is the edge of the scored area, at least 3:1 against the plate.
- **Icing.** The rest of the top is `icing`, a pale buttercream. At least three quarters of the
  cake stay plain icing: a large calm middle.
- **Piped blobs.** A row of 6 x 6 blobs follows the outline along about a third of it (32 % of the
  ring where the blobs fit), starting at a seeded place. Each blob keeps one pixel of icing between
  itself and the crust, and blob centers are at least 6 pixels apart (the first ring pixel that
  far along), so the blobs touch or nearly touch and form one scalloped border. A blob is `piping` with an `icing` highlight on its top left and a `cake`
  shaded side on its bottom right.
- **Berries.** One cluster of three berries (`danger`, shaded with `cake-shade`, with `success`
  leaves), placed from the middle of the piped stretch towards the cake's center, with at least four
  pixels of icing between it and the crust and between it and every blob. No other berry red is on
  the top. No sprinkles, no texture noise.
- **The cut face.** After a cut each piece is a copy of its part of the whole cake, so the
  decorations stay where they were. Its own outline, the cut included, is crust, so a piece's
  outline is its scored boundary. Inside it, in every row the cut went through, the face is drawn
  from the cut inwards: crust, sponge, sponge, jam, sponge, sponge, a cap of icing and the line
  where the face meets the top (`cake-shade`, `cake`, `cake`, `danger`, `cake`, `cake`, `icing`,
  `cake-shade`). This is cosmetic only: it changes colors inside the piece, never its pixels.
- The plate is an oval in `plate` with an `outline` rim and a `muted` ring.
- **The shadow** lies 4 px down and 4 px to the right of the cake, on the plate only, as a
  checkerboard of `outline`. It keeps one pixel of plate between itself and the cake, so it never
  touches the outline and cannot be read as cake. It is never a cake color and never counted.
- Every placement uses integer arithmetic and the seeded RNG, so the same seed gives the same
  decorations on every device.
- Implementation: `src/half-baked/render.ts`, tested in `render.test.ts` (drawn silhouette = scored
  set for the cake and for both pieces at every cut, crust edge, decorations clear of the edge, one
  berry cluster, calm middle, cut-face layers, shadow clearance).

### The cut

- One vertical cut on a column boundary. A boundary has no width in virtual pixels, so the cut
  line is drawn at device resolution, centered on it, across the plate. The knife sits above the
  plate with its blade seam on the boundary and never covers a cake pixel.
- Touch: the line follows the finger and can be adjusted until release, which cuts. Just above the
  fingertip the line is drawn wider with light edges, so the finger does not hide it. A vertical
  swipe scrolls the page and cancels the aim. Mouse: move, click. Keyboard: the stage is a slider;
  arrows move one column (Shift: five), Home and End jump to the edges, Enter or Space cuts.
- Exactly one instruction, right under the stage, for the input in use (`INSTRUCTIONS` in
  `src/half-baked/demo.ts`): "Drag to aim. Release to cut." for touch, "Move to aim. Click to
  cut." for a mouse, and "Arrow keys to aim. Enter to cut." only while the stage has keyboard focus.
  Before any input a coarse pointer means touch; after that the last pointer used decides. The
  instruction is the stage's accessible description, and the result takes its place after a cut.

### Judging the cut

`judgeCut(left, right)` in `src/half-baked/scoring.ts` is the only place a cut is judged. The
numbers, the tilt and the reaction line all come from it, and so do the texts below
(`splitLabel`, `scoringDetail`, `resultSentence`).

| Pixel counts | Shown large next to the scale | Behind "How it's scored" | Scale | Band |
|--------------|-------------------------------|--------------------------|-------|------|
| Exactly equal | "Perfect 50/50" | "Both halves: 2400 pixels." | Level | great (perfect lines) |
| Unequal, rounds to 50/50 | "Almost 50/50 · right heavier" | the raw counts | 1 step toward the heavier half | great |
| 49/51 to 48/52 | "49 / 51" | the heavier half, the raw counts | 1 step | great (49/51) or average (48/52) |
| 47/53 to 40/60 | the numbers, "47 / 53" | the heavier half, the raw counts | 2 steps | average |
| Beyond 40/60 | the numbers, "33 / 67" | the heavier half, the raw counts | 3 steps | terrible |

- The split is the largest text of the result; "Almost 50/50 · right heavier" and "Perfect 50/50"
  are one type step smaller, because they are words. On phones "right heavier" goes on its own
  line instead of the dot.
- The reaction line sits directly under the split, in `text`, one step below it: it is the joke,
  not a footnote.
- "One more cake" is the primary button. "How it's scored" is a small disclosure under it, closed
  at first.
- Screen readers get the whole result in one live update when the cut is made: one sentence
  ("You cut 33/67, the right half is heavier: 3176 pixels against 1487.") followed by the reaction
  line.

- Percentages are whole numbers that always sum to 100 (left share rounded half to even, which is
  symmetric).
- The scale always tips toward the side with more pixels, one fixed step at a time.
- Reaction lines live in `src/half-baked/lines.ts`: calm and impressed for great cuts, a short dry
  roast otherwise. The "perfect" lines are used only for exactly equal counts.
- A cut never earns the ROTTED stamp. The stamp belongs to a lost match.

### The reveal

Knife (240 ms), the halves separate (260 ms), they travel to the pans (560 ms), the scale tips one
step per 150 ms, then a beat (500 ms) with the tipped scale alone, then the split, the reaction and
"One more cake" appear together. With reduced motion the pieces are on the pans, the scale at its
final step and the result shown at once.

- The scale tells the joke first: the heavier piece sinks and the lighter one rises before any
  number appears, so the visitor understands the result before reading it.
- Each piece is trimmed to its own rows, so its lowest row rests on its pan; nothing floats.
- On the demo stage the plate and the scale share one space: the plate is there while aiming and
  cutting, and the scale takes its place when the pieces leave the plate. The result therefore
  appears where the player was already looking. The pivot sits 30 px below the cake's center, so
  the largest plate with the parked knife and the largest pieces on a fully tipped scale fit the
  same rows. On the phone and host stages the scale stands below the plate the whole time.
- The page around a stage never scrolls by itself during or after a reveal.

## 12. Host loses

The identity moment, on the host stage (`src/profile/scenes/host-loses.ts`): the scene freezes on
the host's losing pose, the dunce cap drops onto the head (520 ms, accelerating, with a 3 px
bounce), then the ROTTED stamp lands on the host's body: one frame at 3x, then 2x, with a one-pixel
jolt. A neutral "Host loses" label stays readable throughout (no score: the match format is not
decided). With reduced motion the end state is shown at once. ROTTED appears only here, at the end
of a lost match.

## 13. Stream readability

- The host stage is judged at exactly 4x (1280 x 720): the style guide's capture view renders the
  scene at that size in the top-left corner of its own page.
- Thumbnails are judged at 1x (320 x 180), the size of a typical stream thumbnail.
- Stage text is drawn with a one-pixel halo in the stage color so it stays readable over art.
- The text that matters on stream (who cut what) is drawn at 2x where it fits.

## 14. Accessibility

- WCAG AA contrast for every text pairing in every palette (tested), 3:1 for focus rings and
  button boundaries.
- Everything works with a keyboard; focus is always visible. The Half Baked stage is a slider with
  a label, a value and instructions, and the result is announced in a polite live region.
- Canvas art has a text alternative or is marked decorative.
- `prefers-reduced-motion` is respected everywhere. There is no sound.

## 15. Verifying the palette rule

All three palettes exist in a build on purpose, and replacement PNGs keep their own pixels until
they are loaded, so "no color outside the active palette" is checked in three ways:

1. **Build time.** Replacement PNGs are rejected unless every pixel is a source-palette color
   (section 10). `npm run check:dist` fails if any CSS color literal is not a palette token with
   its palette's exact value, if any JavaScript color is not a palette color, if an inline style
   exists, or if a generated image has a pixel outside the default palette.
2. **Unit tests.** Every sprite, placeholder or PNG, is rendered in every palette and must use only
   that palette's colors.
3. **In a browser.** `npm run verify:browser` opens the pages in each palette and checks every
   canvas pixel, then screenshots the pages with all text made transparent (browser text
   anti-aliasing is not a palette color and is excluded) and checks every remaining pixel.

## 16. In the game

What the game repository adds to the profile above, or does differently. Details and reasons are
in `decisions.md`.

- **Only Chalkboard and Jersey 10 are used.** All three palettes stay (their tests are the
  palette rules), and `?palette=` still switches them, but only Jersey 10 is bundled.
- **Hand-drawn sprites are drawn in Chalkboard.** The game's source palette for PNGs is
  Chalkboard (`SOURCE_PALETTE`), because the cast sprites were drawn in it. Section 10 describes
  the landing repository's PNG overrides; the game converts its cast PNGs with `npm run sprites`
  instead (see "The cast" below).
- **The landing's placeholder host (32 x 32), viewer avatars, brain cell and ROTTED stamp are not
  used.** The cast replaces the host; the game has no other characters.

### The cast

- **The Host (33 x 48) and the Judge (31 x 47)** are hand-drawn PNGs in Chalkboard colors
  (`docs/reference/sprites/`, not in git). `npm run sprites` (part of `npm run build`) converts them
  into role grids in `shared/src/profile/sprites/art/cast.generated.ts` and stops with the file, the
  color and the position if any pixel is not an exact Chalkboard color or is partly transparent.
  Without the PNGs (a fresh clone, the Docker build) the committed grids are used.
- **The dunce cap overlay (`cast-cap`, 17 x 21)** is drawn in code in the same style. Skin and cap
  are both `paper` in Chalkboard, so the two rows where the cap meets the head are `paper-shade`.
  It is placed with its brim center (`CAST_CAP_BRIM`) on a figure's head anchor (`CAP_ANCHORS`).
- **The plain Chat figure (`cast-chat`, 22 x 46)** stands for the Challenger on the host screen: a
  generic figure in Chat's color (`secondary`), not a character.
- On the host screen the Host stands at the left during rounds and reveals, the Judge at the right
  at every reveal, and in the final the Chat figure next to the Judge. The loser of the final wears
  the cap: on the Host, or on the Chat figure (and on the Challenger's phone, as the 32 px cap at 3x).
- `/specimen` shows every sprite at 1x, 2x and 4x on the stage color, and the capped figures.
