# Dunce Derby game

Dunce Derby is a browser party game for streamers. A host shares a link, viewers join on their
phones, everyone plays the same challenge at the same time, the result is revealed on stream (the
stage, a browser source), and the loser wears a dunce cap. This repository is **one foundation for
many mini-games**: each game is a folder under `games/` (Half Baked, The Judge's Rule, Think Like
Everyone Else, Hold My Chalk) on one contract; rooms run a playlist in the Stream preset (Elimination, streamer
privilege, the final) or the Party preset (Points, names, the stage on a TV). A party starts from the
TV: one press there, one scan by a trusted phone, and everyone else scans to join. Solo games have daily
steps; an event log answers whether people care and come back. Adding a game:
`docs/adding-a-game.md`.

Scope: no accounts, no database, no ranking ladder, no sound, no chat integration, no practice
play for late joiners, no content shared between players across days. Names only in rooms that
ask for them (never logged). Rooms live in memory; the event log, the solo store, the
visibility setting and the hosting grants are written to disk.

## Layout

| Path | Contents |
|------|----------|
| `shared/src/profile/` | Graphic profile data copied from the landing repository: palettes, fonts, defaults, RNG, color math, sprite grids, the asset manifest and its art. |
| `games/<id>/` | One mini-game per folder: `game.ts` (facts), `server.ts` (task, submission, resolution: never in the browser), `client.ts` (screens), `bot.ts`, its own tests: `games/half-baked/`, `games/judge-rule/`, `games/think-alike/`, `games/hold-my-chalk/`. |
| `shared/src/game/contract.ts` | The game contract (server half and bot); `client/src/kit/contract.ts` is the browser half. |
| `shared/src/rules/` | The Elimination format: places per round, ranking and tie-breaks, streamer privilege, the final, `advanceGame`, over generic entries. Pure functions, no network or timers. |
| `shared/src/solo.ts` | Solo steps: calendar dates in TIME_ZONE, which steps are open. |
| `shared/src/formats/points.ts` | The Points format (Party): rank points, ties, the end and the cap. `shared/src/names.ts`: names and labels. |
| `shared/src/protocol.ts` | Socket messages and snapshots shared by server and client. |
| `shared/src/stats.ts` | Statistics computed from the event log (pure, tested): sessions per room, rounds per mini-game, the solo funnel. |
| `games/packs.json` | The packs a party plays (game ids in order). Content, not code: the foundation never names a game. |
| `server/src/` | Fastify + socket.io: the games registry (`games.ts`), rooms, phases, the clock, reconnects, rate limits, server-run test bots (`room-bots.ts`), solo play (`solo.ts`, `solo-store.ts`), the Try routes (`try.ts`), the visibility setting (`visibility.ts`), the event log, `/health`, `/api/stats`, the built client. |
| `server/src/app-env.ts` | `APP_ENV` and the one question every guard asks, `hasDevTools(config)`. |
| `server/src/hosting.ts`, `displays.ts`, `host-grants.ts`, `origin.ts` | "Start a party": the phone's requests, the TVs that wait, the grants, and where a request may come from. Seats are in `room.ts`. |
| `client/` | Vite, vanilla TypeScript, canvas. Pages: `/` (home and the solo games), `/tv` (a TV waiting to be set up; the stage page without a room yet), `/pair` (the phone that sets it up), `/join` (a typed room code), `/<CODE>` (phone; the host's phone of a party too, `phone/host.ts`), `/solo/<game>/<step>`, `/stream` (the Stream setup), `/stage/<CODE>` (the browser source), `/control/<CODE>` (the private controls), `/stats` (admin). Dev only: `/host` (the raw room setup; play serves the Stream setup there), `/try` and `/specimen` (admin). `client/src/kit/` holds what games use (contract, loader, build guard). |
| `client/src/profile/` | Browser half of the profile: pixel stage, pixel text, stage UI, theme, sprite drawing, CSS. |
| `client/src/studio/` | The painted Party studio (opt-in, TV stage only): the committed WebP derivatives and their manifest, the loader, the shot (studio, Presenter, Judge, camera, lighting). Never on phones, the controls, solo, Stream or Try. |
| `scripts/` | `build-sprites.ts`, `sim.ts`, `bots.ts` and `rehearse.ts` (rehearsal bots), `new-game.ts` and `new-game/template/` (the game scaffold), `verify-browser.mjs`, `verify-games.mjs`, `verify-hidden.ts`, `verify-rehearse.mjs`, `verify-party-start.ts`, `party-start.ts` (its captures), `lib/clients.ts` (socket clients), `lib/pages.mjs` and `lib/cdp.mjs` (headless browser), `lib/party-world.ts` (a server behind https with a public-looking name, and the steps of a party), `lib/qr-read.ts` (reads QR codes back). |
| `docs/graphic-profile.md` | The graphic profile (copied from the landing repository, game notes at the end). |
| `docs/adding-a-game.md` | Adding, trying, showing, hiding and deleting a game. |
| `docs/verification.md` | What was verified and what could not be. |
| `scripts/deploy.ts` | The two deploys; their rules in `scripts/lib/deploy-rules.ts`, their steps in `scripts/lib/deploy-run.ts`. |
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
| `npm run rehearse -- --room <CODE> --viewers 8` | Test bots in a Rehearsal room (dev only, see the README). |
| `npm run verify:party-start` | "Start a party" and the guard in real browsers (needs a build). |
| `npm run verify:hold-my-chalk` | Two whole Hold My Chalk parties against the production build (needs a build). |
| `npm run new-game -- <id>` | Scaffold a working game in `games/<id>/` (docs/adding-a-game.md). |
| `npm run deploy:dev` | Redeploy dev (`duncederby-dev`) from the pushed main and wait for its `/health`. `npm run deploy` is the same. `npm run deploy:dev dry-run` only checks. |
| `npm run deploy:play` | Show what would move play (`duncederby-prototype`) to the commit dev runs. Changes nothing without `yes`. |

On this Windows machine run Vitest from PowerShell after `Set-Location 'C:\Dev\duncederby'`
(a lowercase `c:\` working directory breaks Vitest 5).

## Deploying

Two environments from this repository: dev (dev.duncederby.com, builds `main`) and play
(play.duncederby.com, builds `release`). README, "Deploy", has the whole procedure.

```powershell
git push origin main            # then dev:
npm run deploy:dev
npm run deploy:play             # what play would get; changes nothing
npm run deploy:play yes         # go ahead
npm run deploy:play rollback <commit> yes
```

- **Play moves only when the person asks for it in that session.** `deploy:dev` needs a go-ahead too
  unless the task includes it. Never use `force` or `rollback` on your own judgement.
- Touch only these two stacks, and only through these commands. Credentials come from
  `PORTAINER_URL` and `PORTAINER_TOKEN` in the Windows user environment; never print them, the server's
  address or a host port.
- `APP_ENV` (`dev`; anything else is play) says which environment a server is. A developer feature is guarded on the
  server with `hasDevTools(config)`, never by the host name, the build or anything a client says, and its
  markup stands between `<!-- dev:start -->` and `<!-- dev:end -->`. `npm start` is play; set `APP_ENV=dev` to test.

## Hard rules

- **Graphic profile.** Fixed virtual pixel grid: phone stage 180 x 320, host stage 320 x 180.
  Whole-number nearest-neighbor scaling only. Exactly the 16 colors of the active palette
  (Chalkboard by default), nothing else on a canvas or in CSS: no alpha, no fades, no gradients.
  Font Jersey 10. No free rotation, no antialiasing. Sprites are grids of palette roles behind the
  asset manifest (`shared/src/profile/sprites/manifest.ts`), never loose image files drawn at runtime.
- **The painted studio is a narrow, opt-in exception** (decisions.md, "Polish round 1"). Only the
  Party TV stage (`/stage/<CODE>` in the Points format), only for a round or reveal of a game that
  opts in with the optional `studio` hook, may draw the approved painted art in full color at
  device resolution; so may the waiting TV (`/tv`) and a party's lobby, which belong to no game. QR codes are
  for cameras: plain squares, the join code black on white, in both looks. The 320 x 180 logical stage, the palette roles and the pixel renderer stay,
  and they are the fallback (art missing, failed or `?look=pixel`). Every new game must build and
  play with no generated art, no new character pose and no change to the shared studio; props
  belong to their game. The painted character is called Presenter in code (in Stream the Host is
  a real person). Reactions follow only what has been released to that surface. The masters stay
  outside the repository; `scripts/import-studio-art.ts` makes the committed derivatives offline,
  and no build, test or game ever needs a master or generates anything.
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
- **Two vocabularies.** Party screens never say chat, viewers, OBS, browser source, preset, advance, eliminated, survive,
  challenger, Rehearsal or Measured. Stream keeps its own words. `verify:party-start` reads every Party screen for them.
- **Credentials stay out of URLs and logs.** ORGANIZER_TOKEN and ADMIN_TOKEN only from the environment, sent in a form or a header; the control secret only in a link fragment; never logged.
- **Hosting a party.** The key becomes a grant in an HttpOnly `__Host-` cookie; the server keeps a verifier and an expiry. No
  secret in HTML, bundles, addresses, QR codes or browser storage. Every request and socket message that changes something is
  checked when it arrives: origin, CSRF token, grant, and that the room is the grant's own.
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
