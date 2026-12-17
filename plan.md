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
| 3 | The dev stack `duncederby-dev`, healthy with the expected commit | done |
| 4 | The play stack: `release` at the running commit, `APP_ENV`, `PUBLIC_URL`; nothing deployed | done |
| 5 | `npm run deploy:dev` and `npm run deploy:play`; `npm run deploy` as an alias | done |
| 6 | No host port or volume name in docs/verification.md; the working tree searched | done |
| 7 | README and CLAUDE.md: both deploys from the text alone | done |
| 8 | Verified: tests, `deploy:dev` for real, `deploy:play` without `--yes`, both `/health` routes | done |

## Polish round 1b: the comparison on the Party TV

Fixes to the Half Baked reveal after it was watched. One session; pushed to main and deployed to dev only when
everything below passes. Play and `release` are not touched.

| # | Item | Status |
|---|------|--------|
| 1 | Today's eight-player reveal reproduced, with its times and fallbacks | done |
| 2 | The released standings handed to the studio hook; rows and standings joined by exact label only | done |
| 3 | Labels unique in a room, nobody renamed, Stream labels unchanged | done |
| 4 | Ambiguous labels: the official standings without the Round column; the future key described | done |
| 5 | Names one batch at a time, marked by shape; nothing of the result early | done |
| 6 | One verdict: the table Overall, Player, Round, Total; it stands until Next; no drawing once settled | done |
| 7 | The marks on the cake: best, closest and furthest by pattern, shape and color | done |
| 8 | The round in words: closest, furthest, ties, missing entries | done |
| 9 | A page that comes late: a neutral wait of at most 6 s, then the settled result | done |
| 10 | One Party formatter in percent, on the TV and the phones | done |
| 11 | "Round 1 of 3" on the phone; players in the controls | done |
| 12 | Calmer frosting; the loose strokes over the Judge's collar left out | done |
| 13 | Tests first; every command of the list | done |
| 14 | The rare cases, as synthetic fixtures and as socket runs | done |
| 15 | Captures and a recording in `.captures/polish-1b/` (git-ignored) | done |
| 16 | Commit, push to main, deploy to dev | see the deployment's own report |

Open after this round: phones still show a result before the TV does (decisions.md, B15); nobody has
looked at this on a real TV.

## Environment guard and "Start a party"

One press on the TV, one scan by a trusted phone, one scan and a name for everyone else. Play never
moves in this work; dev only when everything passes.

| # | Item | Status |
|---|------|--------|
| A1 | The round in words on a dark plate | done |
| A2 | The next free number for a name that is taken | done |
| B3 | `APP_ENV` decides on the server, nothing else does; missing or unknown is play | done |
| B4 | Developer tools on dev only: pages, file names, APIs, socket actions, rooms | done |
| B5 | Statistics on both; `/health` on play says what a deploy needs | done |
| B6 | Stream has its own entry on both; the Party's words are its own | done |
| B7 | One build under both values and misleading names; nothing shared between dev and play | done |
| C8 | The home page on a big screen and on a phone | done |
| C9 | The waiting TV: the host's code, two minutes, a new one without a reload | done |
| C10 | Unlocking hosting: a scoped, revocable grant in a `__Host-` cookie | done |
| C11 | "Open lobby": one step that creates, binds, attaches and seats, once | done |
| C12 | The TV lobby with its join code and fixed places | done |
| C13 | Guests: by code or by typing, full, late, reconnect | done |
| C14 | The host's phone: the lobby, one action at a time, "End party" | done |
| C15 | Test tools in the host's lobby, dev only | done |
| C16 | `/host` and the controls as before on dev; Stream on both | done |
| D18 | Every command and the new browser checks | done |
| D19 | Captures in `.captures/party-start/` (git-ignored) | done |
| D20 | Push and deploy to dev | see the deployment's own report |

Left out on purpose: automatic reveal, a TV that tells the result first, a Cast receiver, handing the party to
another phone, getting it back from a different phone, key rotation screens, a second pack, a queue for late
players, repainted phones, sound.

## Hold My Chalk

The first game added since the painted studio: what a new game costs with today's foundation, and whether the shared
studio carries a second game. Pushed to main and deployed to dev only when everything passes; play is not touched, and
the game starts hidden.

| # | Item | Status |
|---|------|--------|
| A1 | "3 to 8 players", and a test that keeps en dashes out of every page and runtime file | done |
| B2 | `npm run new-game hold-my-chalk "Hold My Chalk"`, the one-line instruction | done |
| B3 | The desk from a seed: length, books, speed, acceleration, a seam; whole millimetres from whole numbers | done |
| B4 | One press, the elapsed time on the phone's own clock; the server computes the position | done |
| B5 | The outcome: on the desk by distance, falls below by overshoot, ties, no entry | done |
| B6 | The phone: the roll, the books, the Stop control; "Stopped." and "Look at the TV."; the result after the release | done |
| B7 | The pixel stage: play and the reveal | done |
| B8 | A seeded bot with a skill that sets its aim and its misjudgement | done |
| B9 | Party with Points, Stream with Elimination, solo with ten desks | done |
| B10 | Tests, the hidden-information checks, and the 1,000-desk report | done |
| C11 | The painted Party TV through the studio hook; what both games need moved into the shared studio | done |
| C12 | The reveal in the shared rhythm, reduced motion, a late page on the settled verdict | done |
| D13 | "Test a game" on dev's party set-up; hidden on play | done |
| E14 | Every command and check; two parties against a production build | done |
| E15 | Captures in `.captures/hold-my-chalk/` (git-ignored), a contact sheet and a recording | done |
| E16 | Push and deploy to dev | see the deployment's own report |
| E17 | The report | see the deployment's own report |

## Hold My Chalk polish

The TV's big moment made big, after the first look at the captures. The rules, the ranking and the generator do not
change (a fingerprint over 1,000 seeds proves it). Pushed to main and deployed to dev only when everything passes.

| # | Item | Status |
|---|------|--------|
| 1 | The desk across the board during play and the roll, a lane per chalk; room for the table at the verdict | done |
| 2 | The edge close-up: a ruler in millimetres, the nearest stops, the far and the all-fell cases | done |
| 3 | A stick of chalk that turns as it rolls and breaks when it falls; a teacher's desk seen from above | done |
| 4 | No countdown in this game: `GameFacts.countdown`, the other games as before | done |
| 5 | A reload goes on from the round's countdown, no protocol change | done |
| 6 | The roll at 1.5 times real speed; at most 8 s with eight players | done |
| 7 | "Over the edge · Sam"; the regulation line when everybody fell | done |
| 8 | Every check, the fingerprint, two parties on the production build, the rare cases | done |
| 9 | Captures in `.captures/hold-my-chalk-polish/` (git-ignored), a contact sheet and a recording | done |
| 10 | Push and deploy to dev | see the deployment's own report |
| 11 | The report | see the deployment's own report |
