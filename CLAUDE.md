# Dunce Derby game

Dunce Derby is a browser party game for streamers. A host shares a link, viewers join on their
phones, everyone plays the same challenge at the same time, the result is revealed on stream (the
stage, a browser source), and the loser wears a dunce cap. This repository is the **playable prototype**:
one mini-game (Half Baked: cut the cake 50/50 with one vertical cut), elimination with streamer
privilege, a final between the Host and the last viewer (the Challenger), and an event log that
answers one question in a live test: do viewers care, stay for the final and come back for a
rematch after they are knocked out?

Scope: no accounts, no names, no database, no ranking ladder, no sound, no chat integration, no
second mini-game, no practice play for late joiners. Players are called Host, You, Chat and
Challenger. State lives in memory; only the event log is written to disk.

## Layout

| Path | Contents |
|------|----------|
| `shared/src/profile/` | Graphic profile data copied from the landing repository: palettes, fonts, defaults, RNG, color math, sprite grids, the asset manifest and its art. |
| `games/<id>/` | One mini-game per folder: `game.ts` (facts), `server.ts` (task, submission, resolution: never in the browser), `client.ts` (screens), `bot.ts`, its own tests: `games/half-baked/`, `games/judge-rule/`, `games/think-alike/`. |
| `shared/src/game/contract.ts` | The game contract (server half and bot); `client/src/kit/contract.ts` is the browser half. |
| `shared/src/rules/` | The Elimination format: places per round, ranking and tie-breaks, streamer privilege, the final, `advanceGame`, over generic entries. Pure functions, no network or timers. |
| `shared/src/solo.ts` | Solo steps: calendar dates in TIME_ZONE, which steps are open. |
| `shared/src/formats/points.ts` | The Points format (Party): rank points, ties, the end and the cap. `shared/src/names.ts`: names and labels. |
| `shared/src/protocol.ts` | Socket messages and snapshots shared by server and client. |
| `shared/src/stats.ts` | Statistics computed from the event log (pure, tested). |
| `server/src/` | Fastify + socket.io: the games registry (`games.ts`), rooms, phases, the clock, reconnects, rate limits, solo play (`solo.ts`, `solo-store.ts`), the event log, `/health`, `/api/stats`, the built client. |
| `client/` | Vite, vanilla TypeScript, canvas. Pages: `/` (home and the solo games), `/solo/<game>/<step>`, `/host` (the organizer creates a room), `/stage/<CODE>` (the browser source), `/control/<CODE>` (the private controls), `/<CODE>` (phone), `/stats` (admin), `/specimen`. `client/src/kit/` holds what games use (contract, loader, build guard). |
| `client/src/profile/` | Browser half of the profile: pixel stage, pixel text, stage UI, theme, sprite drawing, CSS. |
| `scripts/` | `build-sprites.ts`, `sim.ts`, `bots.ts` and `rehearse.ts` (rehearsal bots), `verify-browser.mjs`, `verify-hidden.ts`, `verify-rehearse.mjs`, `lib/clients.ts` (socket clients), `lib/pages.mjs` and `lib/cdp.mjs` (headless browser). |
| `docs/graphic-profile.md` | The graphic profile (copied from the landing repository, game notes at the end). |
| `docs/verification.md` | What was verified and what could not be. |
| `docs/reference/` | Source art (git- and docker-ignored). Never ship it, never commit it. |
| `decisions.md` | Every decision the prompts did not settle, with the reason. |
| `plan.md` | Work items and their status. |

## Commands

See README.md for the full list. The everyday ones:

| Command | What it does |
|---------|--------------|
| `npm test` | All unit and server tests (Vitest), including short simulations. |
| `npm run typecheck` | Type check every workspace. |
| `npm run lint` | Biome lint and format check. `npm run format` fixes. |
| `npm run build` | Sprites, type check, client build into `client/dist/`. |
| `npm start` | Server on http://localhost:8090 serving the built client (`PORT` to change). |
| `npm run dev` | Server with restart on change plus the Vite dev server on :5173 (proxied). |
| `npm run sim -- 50` | A full game with 50 simulated viewers over real sockets. |
| `npm run rehearse -- --room <CODE> --viewers 8` | Test bots in a Rehearsal room (see the README). |

On this Windows machine run Vitest from PowerShell after `Set-Location 'C:\Dev\duncederby'`
(a lowercase `c:\` working directory breaks Vitest 5).

## Hard rules

- **Graphic profile.** Fixed virtual pixel grid: phone stage 180 x 320, host stage 320 x 180.
  Whole-number nearest-neighbor scaling only. Exactly the 16 colors of the active palette
  (Chalkboard by default), nothing else on a canvas or in CSS: no alpha, no fades, no gradients.
  Font Jersey 10. No free rotation, no antialiasing. Sprites are grids of palette roles behind the
  asset manifest (`shared/src/profile/sprites/manifest.ts`), never loose image files drawn at runtime.
- **8-bit style.** Few colors, figures about 48 px tall, expression through pose and silhouette.
- **The server is authoritative.** Clients send a cut position (a column boundary); the server
  owns the seed, the clock and every score. What you see is what is scored: the score is the count
  of cake pixels on each side of the cut, and deviation is `|left - right|` in pixels, never derived
  from rounded percentages.
- **Original art only.** No existing emotes, meme images, mascots, streamers, platform logos or
  user interfaces, no copyrighted characters. Fonts only under verified open licenses (Jersey 10,
  OFL-1.1).
- **No secrets or infrastructure in the repository.** Never write server addresses, internal host
  names, IP addresses, tokens or keys into a file or a commit message. Use example.com and
  placeholders in documentation.
- **docs/reference/ stays out** of git, the built site and the Docker image.
- **Copy.** User-facing text is English, short and neutral: "Host", "You", "Chat", "Challenger".
  No en dashes anywhere; use a comma, a colon or rephrase.
- **Credentials stay out of URLs and logs.** ORGANIZER_TOKEN and ADMIN_TOKEN only from the environment, sent in a form or a header; the control secret only in a link fragment; never logged.
- **No personal data in the log.** Player ids are random per room; no names, IP addresses,
  tokens or user agents are logged.

## Game rules (locked for this prototype)

The rules live in `shared/src/rules/` and their tests are the reference. In short: viewers who
joined before the start play; every round all remaining players get the same cake and 15 seconds;
confirmed cuts are final; only confirmed cuts can advance; places per round follow
`qualifyingPlaces(N)` capped by the remaining viewers; ties at the cut line go to earlier rounds,
then an open seeded draw; nobody cut means the round is replayed on a new cake; one viewer left
means the final; the Host is never eliminated before the final and is "Saved by streamer
privilege" when strictly worse than the last advancing viewer or missing; the final's loser wears
the cap. Details and every decision: `decisions.md`.

## Working agreements

- Work items are in `plan.md`. Never stop inside a numbered item; finish it or do not start it.
- Commit in small steps with clear messages, through a file (`git commit -F`). Do not push unless asked.
- Keep `decisions.md` and `plan.md` current as you go.
- The landing repository (`C:\Dev\duncederby-landing`) is read-only from here. Copy, never import across repositories.
- Check visual changes in a real browser (`scripts/lib/cdp.mjs`), not only with tests.
