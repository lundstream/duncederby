# Plan

Work items and their status: todo, in progress, done.

## First playable prototype (build prompt)

| # | Item | Status |
|---|------|--------|
| 1 | Repository foundation: workspaces, TypeScript, Biome, Vitest, CLAUDE.md, decisions.md, plan.md, README | done |
| 2 | Graphic profile and Half Baked copied from the landing repository, tests passing here | done |
| 3 | Rules engine in shared (places, ranking, privilege, final, advanceGame) with exhaustive tests | done |
| 4 | Server: rooms, phases, clock, scoring, reconnects, limits, health endpoint | done |
| 5 | Host screen (320 x 180) | done (replaced by the stage and the controls below) |
| 6 | Phone screen (180 x 320) | done |
| 7 | Cast sprites: build script from the reference PNGs, dunce cap overlay, Chat figure, specimen page | done |
| 8 | Event log and statistics page | done |
| 9 | Simulation (`npm run sim -- N`) | done |
| 10 | Verification and delivery: tests, build, Docker, headless browser pass, docs/verification.md | done |

Additions of the second message: only confirmed cuts advance; late joiners spectate; the deciding reveal
draws every cut line.

## Internet test with one invited streamer (third prompt)

Two milestones. Milestone 1 (this work): deployed and verified through the server port. Milestone 2
(Fredrik): a dress rehearsal through the public HTTPS address after the proxy is configured.

| # | Item | Status |
|---|------|--------|
| 1 | Split the stage (browser source, no input) from the Host's private controls; viewer unchanged; the three actions after creating a room | done |
| 2 | Host credential: room-scoped secret in the link's fragment, exchanged for a controller session; revoke; every privileged action authorized | done |
| 3 | Recovery of a pending reveal after the controls sleep, reload or reconnect | done |
| 4 | The phone is the player's clock: own start cue, countdown, confirmation; zero disables confirming; 500 ms allowance | done |
| 5 | Who is in a game: enrolled players, early close only with every connected player, absent viewers; round durations and waits logged | done |
| 6 | The privilege reveal explains the unfairness, in sequence, readable at 320 x 180 | done |
| 7 | Access and limits: ORGANIZER_TOKEN, Rehearsal or Measured, 6 hour expiry, occupancy and rate limits, ADMIN_TOKEN on every statistics route | done |
| 8 | Statistics definitions: the two connection measures with both counts, N/A, durations, elimination to final | done |
| 9 | PUBLIC_URL, proxy-safe sockets (WebSocket with long-polling fallback), heartbeat documented, no IP addresses | done |
| R | Rehearsal bots (fourth message): `npm run rehearse`, Rehearsal rooms only, bot counts on stage and controls, expected statistics | done |
| 10 | Verification: tests, hidden information, the eight-viewer acceptance game, long polling, browser pass, statistics with known answers, the bots, Docker | done |
| 11 | Secret scan, push, Portainer stack, verification through the server port with bots | done (milestone 1 reached) |

## One foundation for many mini-games (fifth prompt)

Each item is a stopping point: tests, type check, lint and build pass, and it is committed.

| # | Item | Status |
|---|------|--------|
| 1 | Half Baked extracted onto the game contract (`games/half-baked/`), Stream flow and every test kept; solo on rolling steps with the best cut; stage fixes: the final in one form with "Off by N px", close cut lines told apart, lobby counts with room | done |
| 2 | The Judge's Rule ported from the lab: solo on rolling steps, rooms with private investigation, the call, 60 s and 80 s, entries, outcomes, the reveal; hidden-answer tests | done |
| 3 | Party preset, Points format, playlists, names; Think Like Everyone Else for rooms (Points only); mixed playlist | done |
| 4 | Development loop: Try page, server-run bots in Rehearsal rooms, replay a round, `npm run new-game`, visibility, docs/adding-a-game.md | done |
| 5 | Statistics (round per game, session per room, solo funnel) and verification (tests, sim, browser passes), docs/verification.md | done |
| 6 | Health with the commit, `npm run deploy`, secret scan, push, deploy, Try runs through the server port, the public address (`PUBLIC_URL` empty on the stack: not checked) | done |

## Polish round 1: the Party TV stage for Half Baked

Only the public Party TV page while it shows Half Baked. A, then B; a commit after each. No push
and no deploy until Fredrik has seen the captures.

| # | Item | Status |
|---|------|--------|
| A1 | The playing organizer in Points: traced, regression test (organizer + two, and an organizer who does not play) | done |
| A2 | Baseline captures of today's pixel stage (fixed seeds, viewports, roster); the public phases traced | done |
| A3 | The direction recorded narrowly (CLAUDE.md, decisions.md) | done |
| A4 | The art imported: offline script, WebP derivatives at the sizes 1920 x 1080 needs, manifest | done |
| A5 | Loading: eligible TV pages only, the pixel view until decoded, a fixed set, safe boundaries, fallback | done |
| A6 | The shot: 16:9 crop of the studio, Presenter, Judge, registered foreground, viewfinder | done |
| A7 | Broadcast details: round indicator on the board, lighting by phase | done |
| A8 | Play: the cake at least today's size, timer, instruction, lock count, a quiet closed state; result and end complete | done |
| A9 | The painted cake on the binary mask: one transform, frosting, rosettes, strawberries, plate and shadow | done |
| A10 | Checks: projection tests, rendered coverage, hidden information on the Party TV, captures side by side, bytes, fallback | done |
| B11 | The reveal sequence from `revealAgeMs`: no restarts, seek on reconnect, cancel on change, reduced motion | done |
| B12 | The reveal's data: released rows, best boundary, grouping, callouts or a keyed rail, labels | done |
| B13 | The reveal's timing (0 to 800, 800 to 1600, batches, the final comparison, the gavel, standings) and its special cases | done |
| B14 | Presenter and Judge states and lines | done |
| B15 | Phones unchanged; the spoiler captured; the TV-first follow-up described | done |

## Two environments: dev and play

`duncederby-dev` follows main; `duncederby-prototype` (play) follows the branch `release` and
moves only when told to.

| # | Item | Status |
|---|------|--------|
| 1 | How the existing stack is defined and found; two stacks told apart by name | done |
| 2 | `APP_ENV`: `/health`, the DEV marker on every page, the noindex header; no feature switched | done |
| 3 | The dev stack `duncederby-dev`, healthy with the expected commit | todo |
| 4 | The play stack: `release` at the running commit, `APP_ENV`, `PUBLIC_URL`; nothing deployed | todo |
| 5 | `npm run deploy:dev` and `npm run deploy:play`; `npm run deploy` as an alias | todo |
| 6 | No host port or volume name in docs/verification.md; the working tree searched | todo |
| 7 | README and CLAUDE.md: both deploys from the text alone | todo |
| 8 | Verified: tests, `deploy:dev` for real, `deploy:play` without `--yes`, both `/health` routes | todo |
