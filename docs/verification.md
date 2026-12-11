# Verification

What was checked for the first playable prototype on 2026-12-11, on a Windows 11 workstation
with Node 22.14, Docker 29.9 and headless Microsoft Edge, and what could not be checked.

## Verified

### Tests, types, lint, build

| Check | Command | Result |
|-------|---------|--------|
| Unit, server and simulation tests | `npm test` | 720 tests in 19 files pass (about 27 s). |
| Type check of all four workspaces | `npm run typecheck` | No errors. |
| Lint and format | `npm run lint` | No errors (two style warnings about optional chains). |
| Sprite conversion | `npm run sprites -- --check` | Both reference PNGs are exact Chalkboard colors; the committed grids match them. |
| Build | `npm run build` | Sprites, type check and the client build succeed. |

What the tests cover, in short:

- **Copied profile and Half Baked** (612 tests from the landing repository, unchanged apart from
  paths): palettes and their contrast rules, fonts, the RNG, the pixel stage scale, tokens, cake
  generation over hundreds of seeds, `judgeCut`, the renderer (drawn silhouette = scored pixels).
- **Rules engine**: places for N from 1 to 12 and the three authoritative examples (8 gives 4, 2,
  1; 50 gives 25, 5, 1; 5000 gives 2500, 50, 1), the plan for every N up to 20 000, whole games for
  N from 1 to 12, ties at the cut line settled by earlier rounds, by a seeded draw, and partly by
  both, exact comparison of earlier rounds, missed cuts, a Host who misses every round, every
  final outcome, the three cases of the second message (exactly 1 confirms, 3 confirm, nobody
  confirms) and 300 random games.
- **Server**: phases and the space bar (with its cooldown), the 15 s clock plus the 500 ms
  allowance, early close, cut validation, confirmed cuts being final, late joiners, replays, the
  reveal's lines (8 or fewer cutting, the deciding round) and spread, each viewer's own result
  including a lost draw, no tokens or personal keys in the log; over real sockets: the health
  check, the statistics route, **a viewer who confirms a cut, disconnects and is still offline when
  the round closes is ranked normally**, a reload during the round keeps the confirmed cut, the
  newest tab wins, only the Host can start, a full room is refused, malformed messages and the
  message rate are limited, the Host's cut counter.
- **Statistics**: every number on hand-made logs (share who cut, median, saves, still connected at
  the final, play again, rematch participation and its two N/A cases, late joiners kept out, a
  replayed first round), and the same numbers from a game and a rematch played through the room.
- **Phone screens**: the largest text for every state, "Cut locked" only after the server's
  acknowledgement, a missed cut never shown as zero, the late joiner's exact text, no en dashes.
- **Cast sprites**: a pixel off the palette, a partly transparent pixel and a wrong size stop the
  conversion with the file, color and position; the cap's paper-shade edge; the cap sits on the
  Host's and Chat's heads.
- **Simulation** over real sockets for N = 1, 2, 3, 7 and 8 and the three scenarios.

### Simulation at larger sizes (by hand)

`npm run sim -- N`, each run checking every logged score against the cake's pixel counts,
advancing = min(places, confirmed cuts), the places, the final's rule and that confirmed cuts
survive disconnects:

| Run | Result |
|-----|--------|
| `npm run sim -- 8 --round-ms 1500` with seeds 1, 2, 3 | Pass, about 10 to 14 s each. |
| `npm run sim -- 8 --scenario one-confirms` | Round 1: 1 cut, 1 advances; then the final. |
| `npm run sim -- 8 --scenario three-confirm` | 3, then 2, then 1 advance; then the final. |
| `npm run sim -- 8 --scenario nobody-confirms` | Round 1 replayed with nobody out; then 4, 2, 1. |
| `npm run sim -- 50 --rematch` | Pass in 38 s: 25, 5, 1 in both games, ties settled by earlier rounds, rematch participation 40 / 49. |
| `npm run sim -- 1000 --round-ms 4000` | Pass in 25 s: 500, 23, 1, with random draws (20 for 4, 4 for 2). |
| `npm run sim -- 1000 --round-ms 4000 --rematch --seed 5` | Pass in 44 s; still connected at the final 754 / 999, rematch participation 647 / 999. |

### Docker

- `docker compose build`: the build stage ran all tests inside the image (718 at that point, all
  passing) and used the committed cast grids, since `docs/reference/` is not in the build context.
- `docker compose up -d`: the container became healthy; `GET /health` answered
  `{"status":"ok",...}`; it runs as the `node` user; `/app/docs` does not exist in the image; the
  event log was written to `/data/events.jsonl` on the volume.

### Browser pass against the container

`npm run verify:browser -- http://localhost:8090` with one host page (1280 x 800, mouse) and three
phone pages (360 x 800, touch emulation, each its own browser profile): **50 checks pass**.

- Game 1: the host creates a room, three phones join by link, round 1 with three different cuts,
  one phone reloads after confirming and comes back "Cut locked", the closed round waits for the
  space bar, the reveal (one advances, two are out, every cut line drawn with the Challenger's
  marked), the final, the result reaches the Challenger, the cap.
- Game 2 (Play again): every phone plays again, the eliminated included; nobody on Chat cuts
  round 1, it closes at its deadline and the reveal says "Nobody cut · new cake" on the host and
  the phones; the replay, its reveal, the final, the result.
- `/stats` lists both games with "Still connected at the final", "Play again pressed: Yes" and
  rematch participation 2 / 2 for game 1. `/specimen` draws every sprite in Chalkboard colors.
- **Palette:** for each of the 15 states, every pixel of the host canvas and every pixel of the
  host screenshot inside the stage is one of the 16 Chalkboard colors (921 600 pixels each time,
  the stage at 4x); the phone canvases were checked the same way and had no other color.
- No console errors or exceptions on any page; no request to another origin; `docs/reference/...`
  is not served (404).
- Screenshots of all four pages in every state are in `.verify/` (git-ignored). They were also
  looked at by eye, together with earlier captures of the host screen with 3 and 12 viewers (the
  spread above the cake, the stamp next to the Host, the capped Host and the capped Chat figure).

## Not verified

- **Real phones on a real network.** Only touch emulation in headless Edge at a device pixel
  ratio of 1. Not tried: iOS Safari and Android Chrome, pixel ratios such as 2.625 or 3 on a
  device (the scale math is unit tested), a phone that locks its screen or moves the page to the
  background mid-round, mobile data instead of Wi-Fi, a firewall on the host computer.
- **Capture in streaming software** (OBS or similar), and whether the 1x thumbnail and the 4x
  stage stay readable after stream compression. The stage was only judged in screenshots.
- **Thousands of real clients.** The 1000-viewer simulation runs every socket in one process on
  one machine; 5000 is covered by the rules tests only, not by a simulation or real browsers.
  Server CPU and memory under such load were not measured.
- **Deployment behind a reverse proxy with HTTPS** (WebSocket upgrade, `trustProxy`, the join
  address shown with the public host name). Nothing was deployed.
- **Accessibility with real assistive technology.** The live regions and the keyboard paths are
  written and the keyboard cut on the phone page is implemented, but no screen reader was used.
- **The other two palettes** on the game screens. Only Chalkboard (the default) was checked in
  the browser; Party Paper and Arcade Night are covered by the copied palette tests only.
- **Long-running behaviour**: the removal of rooms idle for 30 minutes and memory use over hours
  were not tested.
- **Rate limits against a deliberate attack**: only a burst of 40 messages from one connection
  was tested.
- **The live test itself**: whether elimination with streamer privilege makes viewers care, stay
  for the final and come back for a rematch. That is what the event log and `/stats` are for.
