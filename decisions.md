# Decisions

Every decision that the build prompt and its additions did not settle, with the reason. Grouped by
area; newest at the bottom of each section.

## Tooling

- **npm workspaces `shared`, `server`, `client`, with TypeScript source as the package entry (`"exports": { "./*": "./src/*" }`).** Nothing has to be compiled before another package can use it; Vite bundles the client and the server runs the same source files.
- **The server runs its TypeScript directly with Node's type stripping (`--experimental-strip-types`), and `erasableSyntaxOnly` is on.** No build step for the server, no source maps to get wrong; the flag guarantees the code only uses syntax Node can strip. Tested through the workspace symlinks first (Node resolves them to the real path, outside `node_modules`).
- **TypeScript 7, Vite 8, Vitest 5: the versions the landing repository uses.** The copied code and its tests were written for them.
- **Biome for lint and format instead of ESLint and Prettier.** typescript-eslint supports TypeScript only below 6.1 (checked in its peer dependencies), and this repository uses TypeScript 7; Biome needs no TypeScript API and does both jobs with one dependency.
- **One type check per workspace (`tsc -p shared`, `server`, `client`, `scripts`).** Shared code is checked without DOM types, so it cannot depend on a browser by accident; only the client sees the DOM.
- **One Vitest configuration at the root for all workspaces.** One `npm test` runs everything, including the short simulations.
- **`.gitattributes` forces LF.** The Docker image is built on Linux; this Windows checkout uses `core.autocrlf`.
- **Biome's CSS rules `noImportantStyles` and `noDuplicateProperties` are off for CSS.** The copied base CSS uses `!important` on purpose (the visually hidden class, the reduced-motion reset) and duplicate properties as fallbacks (`100vh` then `100svh`).
- **`docs/reference/` is ignored by git and Docker.** It holds source art, which the sprite build turns into committed TypeScript grids; the landing repository treats its reference folder the same way. A fresh clone builds from the committed grids; the conversion (and its palette check) runs wherever the PNGs are present.

## Copied from the landing repository

- **Source: `duncederby-landing` at commit 90c17b6 ("D7: verification record for the design review"), copied 2026-12-11.** The landing repository was not changed.
- **Into `shared/src/profile/`: `palettes.ts`, `defaults.ts`, `fonts.ts`, `color.ts`, `rng.ts`, `sprites/grid.ts`, `sprites/manifest.ts`, `sprites/png-override.ts`, `sprites/sprite-table.ts`, `sprites/art/{dunce-cap,knife,scale,wordmark}.ts`, with their tests (`palettes`, `fonts`, `rng`, `png-override`, `sprite-table`).** These are pure data and grids, needed by the server (cakes, scoring) as well as the client.
- **Into `shared/src/half-baked/`: `cake.ts`, `scoring.ts`, `lines.ts`, `render.ts`, with `cake`, `scoring` and `render` tests.** The server generates the same cake from the same seed and counts pixels with the same `splitAt`; the client draws it with the same renderer.
- **Into `client/src/`: `profile/{pixel-stage,pixel-text,stage-ui,motion,theme,tokens,load-fonts,style}.ts`, `profile/css/{base,ui}.css`, `profile/sprites/bank.ts`, `profile/vite/{profile-plugin,brand-images}.ts`, `half-baked/scene.ts`, with the `pixel-stage` and `tokens` tests.** These need a canvas, the DOM or Vite.
- **`docs/graphic-profile.md` copied with a note at the top and a section 16 for the game; the sprite table is regenerated from the game's manifest (`scripts/write-sprite-table.ts`).** The doc stays the single source of truth and its tests (palette values, sprite sizes) still hold here.
- **Adapted, not copied: the manifest drops the landing's 32 x 32 placeholder host, viewer avatars, brain cell and ROTTED stamp.** The game has no other characters than the cast (the prompt), and the final's loser wears the cap; ROTTED is not part of this prototype.
- **No runtime PNG overrides (`virtual:profile/sprite-overrides`), no social preview image, no `%SITE_URL%`; the favicon and touch icon stay.** The cast PNGs are converted by a build script into committed grids instead, and the game is not shared as a page with a preview.
- **`SOURCE_PALETTE` is Chalkboard here (Party Paper in the landing repository).** The cast PNGs were drawn in Chalkboard; the copied PNG validation (`gridFromSourcePng`) is used as is with that palette.
- **Only Jersey 10 is bundled (`load-fonts.ts`).** The prompt fixes the font; the other two fonts stay in `fonts.ts` because its tests describe the type scale.
- **Copied files were reformatted by Biome only where its line breaking differs; no logic changed.** Their tests pass unchanged apart from paths and the source palette's name.

## Rules engine

- **Deviation is `|left - right|` in pixels.** Within a round everyone has the same cake, so pixel counts compare directly and exactly; nothing is derived from rounded percentages.
- **"Lower average deviation in previous rounds" uses the share `|left - right| / (left + right)` per round, averaged over the rounds the player cut, compared exactly with BigInt cross-multiplication; fewer missed rounds come first.** Cakes differ in size between rounds, so raw pixels would favour small cakes; exact fractions mean two equal histories always go to the draw instead of splitting on floating-point noise. Replayed rounds (nobody cut) are not part of the history.
- **Ties that do not straddle the cut line are not recorded or shown.** The whole group advances or is out together; only a group with players on both sides of the last place needs a tie-break.
- **The draw is a Fisher-Yates shuffle of the still-level players, sorted by id first, with a generator seeded from the game seed and the round number (`drawRngFor`).** The same seed and cuts give the same draw, so a logged game can be replayed and checked.
- **On screen a tie shows the group at the line and the method: "6 tied for 2 spots · random draw", or "3 tied for 1 spot · earlier rounds" when earlier rounds settled it.** The prompt's example; the second form makes clear why nobody was drawn.
- **Every round's cake seed is derived from the game seed and the number of rounds played so far, replays included (`cakeSeedFor`).** A replayed round needs a new cake, and the final needs its own.
- **A game needs at least one viewer.** With none there is nobody to be the Challenger; the server refuses the start.
- **A missed cut in the final ranks below any cut: the other finalist wins.** The prompt's "a missed player ranks below every player who did cut", applied to the final; both missing is the prompt's shared win.

## Additions to the rules (second message)

- **Only confirmed cuts can advance (addition 1).** After a qualifying round the viewers with a confirmed cut are counted: more than the places, they are ranked; at least one but not more than the places, all of them advance and nobody is drawn; none, the round is replayed on a new cake with nobody out ("Nobody cut · new cake"). Places are `min(planned, remaining)`. One viewer left after any round skips to the final. Tested with the three cases from the message and 300 random games.
- **A replayed round saves nobody, even when the Host missed it.** Nobody advanced, so there is no last advancing viewer to be worse than; the stamp would claim a rescue that did not happen.
- **The Host's privilege is still judged against the last advancing viewer when all confirmed viewers advance.** The prompt's rule applies to every round with someone advancing; the last advancing viewer is then the worst of those who cut.
