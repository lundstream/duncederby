# Dunce Derby

A browser party game for streamers. The Host shares a link, viewers join on their phones,
everyone cuts the same cake at the same time, the result is revealed on stream, and the loser of
the final wears the dunce cap.

One foundation for many mini-games, each a folder under `games/`: **Half Baked** (split the cake
50/50 with one vertical cut), **The Judge's Rule** (find the Judge's secret rule) and **Think Like
Everyone Else** (pick what most people will pick). Rooms come in two presets: **Stream**
(elimination rounds with streamer privilege, a final between the Host and the last viewer, the
Challenger) and **Party** (names, the stage on a TV, points for every round). A room plays a
playlist of games. Solo games have daily steps. An event log feeds a statistics page; test bots,
an admin Try page and `npm run new-game` make a new game quick to build and try. Adding, trying,
hiding and deleting a game: `docs/adding-a-game.md`.

Requirements: Node 22.6 or newer, npm 10. Docker is optional.

## Install and test

```sh
npm install
npm test            # unit tests, server tests over real sockets, short simulations
npm run typecheck   # type check every workspace
npm run lint        # Biome lint and format check (npm run format fixes)
npm run new-game -- <id>   # scaffold a new game in games/<id>/ (docs/adding-a-game.md)
```

**Windows PowerShell:** PowerShell drops the `--` that separates npm's options from a script's,
and npm then keeps the script's `--flags` for itself. Quote it, `npm run sim '--' 50 --rematch`,
or use `npm.cmd run sim -- 50 --rematch`. (`npm run rehearse` copes without: see below.)

## Run locally

```sh
npm run build       # sprites, type check, client build into client/dist/
ORGANIZER_TOKEN=<at least 16 characters> ADMIN_TOKEN=<at least 16 characters> npm start
```

(PowerShell: `$env:ORGANIZER_TOKEN='...'; $env:ADMIN_TOKEN='...'; npm start`.) The server listens
on http://localhost:8090. Without `ORGANIZER_TOKEN` nobody can create a room; without
`ADMIN_TOKEN` nobody can see the statistics.

## A room's three pages

Open `/host`, type the organizer token, choose **Rehearsal** or **Measured**, and create the
room. You get three things, in this order:

1. **Copy player link** (`/<CODE>`, safe to share): post it in chat. Viewers open it on their
   phones; nothing to type.
2. **Open private controls** (`/control/<CODE>#k=<secret>`): your controls. Start, your own cut
   (drag or click to place the knife, then Confirm), Reveal (button, or the space bar on a
   desktop), the next round, Play again, and a small copy of the stage. It works on a phone and in
   a desktop window. Anyone with this link controls the room: keep it off stream. The page swaps
   the secret for a session kept in the browser and removes it from the address bar; the link
   still works on another device until you press **Revoke this link and make a new one** (under
   "Links and access"), which also closes the controls on every other device.
3. **Copy stage URL for OBS** (`/stage/<CODE>`): add it as a browser source (1280 x 720) in your
   streaming software. It shows the game, takes no input, and never shows where you cut before
   the reveal.

Capturing a whole display or a whole browser window would broadcast your controls. Use the stage
URL as a browser source instead.

**Rehearsal** rooms are logged but left out of the statistics (a switch shows them) and admit
test bots. **Measured** rooms are the real test and refuse bots.

### Phones on the same network

When `PUBLIC_URL` is not set, every address is built from the page's own address, so open `/host`
with the computer's network address instead of `localhost`:

1. Find the computer's address on the local network (Windows: `ipconfig`, the "IPv4 Address";
   macOS: `ipconfig getifaddr en0`; Linux: `hostname -I`). Below it is written `<computer>`.
2. Open `http://<computer>:8090/host` and create the room. The player link is then
   `http://<computer>:8090/<CODE>`.

If a phone cannot connect, allow Node (or Docker) through the computer's firewall for private
networks. Each phone needs its own browser: two tabs in one browser are the same player (the
newest tab wins). On plain http the copy buttons may fall back to selecting the link; the links
are also shown in fields you can copy from.

### Development

```sh
npm run dev         # server on :8090 with restart on change, Vite on :5173 with hot reload
```

Vite forwards the socket, the API and `/stats` to the server (`/stats` needs a built client).

## Environment variables

| Variable | Default | Meaning |
|----------|---------|---------|
| `APP_ENV` | `play` | Which environment the server is: `dev` or `play`. `/health` reports it; on dev every page carries a "DEV" marker and every answer a `noindex` header. No feature depends on it yet. Any other value stops the server at start. |
| `PORT` | `8090` | Port the server listens on (inside the container: always 8090). |
| `HOST_PORT` | `8090` | Host port in `docker-compose.yml`. |
| `LOG_DIR` | `data` (`/data` in Docker) | Folder for `events.jsonl`, `solo.jsonl` (solo progress) and `visibility.json` (the games ordinary visitors see). |
| `ORGANIZER_TOKEN` | unset | Needed to create a room (typed into the form on `/host`, never put in a URL). Unset: room creation is refused. At least 16 characters. |
| `ADMIN_TOKEN` | unset | Needed for `/stats`, `/try`, `/api/stats`, `/api/log` and `/api/admin/...`. Unset: all of them are denied. At least 16 characters. |
| `PUBLIC_URL` | unset | The public https origin, for example `https://play.example.com`. When set, every address shown to anyone is built from it; it must be an https origin with no path, or the server does not start. Unset: addresses come from the page's own address (local use). |
| `ROUND_MS` | unset | Overrides the length of every round (each game declares its own, Half Baked 15 s). Leave it unset for real games. |
| `TIME_ZONE` | `Europe/Stockholm` | Solo steps open on calendar dates in this IANA time zone. |
| `GAMES_DIR` | `games` | The folder the games are read from. |
| `ALLOW_TEST_CLOCK` | unset | `1` lets the admin move the solo clock by whole days (`POST /api/admin/clock`), for verification only. Never set it on a real server. |
| `MAX_ROOMS` | `100` | Rooms that can exist at once. |
| `MAX_ROOM_PLAYERS` | `5001` | Players in one room, the Host included. |

Generate a token with, for example, `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

## Limits

| Limit | Value |
|-------|-------|
| Rooms per server | 100 (`MAX_ROOMS`) |
| Players per room | 5001, the Host included (`MAX_ROOM_PLAYERS`); a known device always gets back in |
| Stage pages per room at once | 4 |
| Control pages per room at once | 4 |
| Controller sessions per room | 16 (the oldest is dropped) |
| Messages per connection | 10 per second on average, bursts of 20; after 100 refused messages the connection is closed |
| Message size | 4 KB (socket), 1 KB (room creation), 2 KB (forms) |
| Wrong organizer or admin tokens | 10 per minute for all clients together, then every attempt waits (no IP addresses are kept) |
| Room expiry | 6 hours without activity (a message, a connection or a disconnection; an open stage alone is not activity) |

## Behind a reverse proxy (HTTPS)

The server speaks plain HTTP on one port; put a TLS-terminating proxy in front of it and set
`PUBLIC_URL` to the public https origin.

- **Socket path:** `/socket.io/`. The proxy must pass `GET` and `POST` on it (long polling) and
  the WebSocket upgrade (`Upgrade` and `Connection` headers, HTTP/1.1). Clients start with long
  polling and upgrade to WebSocket; if the upgrade is blocked they stay on long polling, slower
  but working.
- **Heartbeat:** the server pings every **10 s** and waits **10 s** for the answer. A connection
  can therefore be silent for up to 20 s, so the proxy's read timeout (idle timeout) must be
  **more than 20 s**; use **60 s** (the nginx default) or more.
- Everything else is ordinary HTTP on the same origin: the pages, `/assets/`, `/api/`, `/stats`,
  `/health`. No sticky sessions are needed (one process). The server ignores `X-Forwarded-*`
  headers and stores no IP addresses.
- The admin cookie is marked `Secure` when `PUBLIC_URL` is set: sign in to `/stats` through the
  https address then.

## Event log and statistics

Every event is one JSON line in `events.jsonl` with `t` (time) and `type`: `room_created` (with
the mode), `viewer_joined` (with `late` and `bot`), `connection`, `game_started` (N, the plan, the
enrolled and connected players, the bots, `rematchOf`), `round_opened`, `cut` (position, pixel
counts, deviation, time used), `round_closed` (with `durationMs`), `tie` or `draw`,
`privilege_save`, `eliminated`, `nobody_cut`, `connections` (at every later round and at the
final), `elimination_to_final`, `revealed`, `final_result`, `game_ended` (the absent viewers),
`play_again`, `room_closed`. Player ids are random per room; nothing personal, no token, secret,
session or IP address is logged.

The mini-game of each round is in `round_opened`, `entry` and `round_closed` (`minigame`); Party
rounds add `points_round` and the end `party_result`; solo play logs `solo_visit`,
`solo_started`, `solo_finished` and `solo_action` with a one-way digest of the player id and the
calendar date; the Try page logs `try_started` and `try_finished`, which no statistic reads.

`/stats` (sign in with the admin token) reads that one log in three views (definitions in
`shared/src/stats.ts`):

- **Rounds per game**: per mini-game, across sessions: rounds, sessions, entries out of connected
  viewers, the median time to an entry and round length, rounds replayed because nobody entered
  (Elimination) and rounds that gave no points (Points).
- **Solo**: per mini-game and step, who started and who finished it, and among those who finished
  it, who came back on a later date, who started the next step and who finished it.
- **Sessions**, newest first: one run of a room's playlist. N, absent viewers and test bots, the
  share of connected viewers who entered and the duration of each round, the median time to an
  entry, privilege saves, the result (the final, or the final standings in Party), the two
  connection measures ("Still connected at the final" or "at the final standings", and "Rematch
  participation", both counts, N/A when there is nothing to count), and the time from elimination
  to the final. A mixed playlist has one result and one rematch: they belong to the session.

Rehearsal rooms (Try rooms and every test bot with them) are hidden unless "Show rehearsal games"
is on. "Download the event log" saves `events.jsonl`. Scripts can send
`Authorization: Bearer <ADMIN_TOKEN>` to `/api/stats` and `/api/log` instead of signing in.

## Try a game, add a game

`/try` (sign in with the admin token) lists every game on the server, hidden ones too, with a
**Visible to everyone** switch. Pick a solo step or type a seed, then **Try solo** (on that page,
with **Play this round again**) or **Try in a room** (a private Rehearsal room on that seed with
server-run bots; its controls offer **Play this round again**: the same task, your moves cleared,
the bots choosing as before). A Try is left out of the statistics.

`npm run new-game <id>` scaffolds a working minimal game in `games/<id>/` and changes nothing
else. A game added to a server with a data folder starts hidden until it is made visible on
`/try`; hiding a game stops new sessions at once and lets running ones finish. The whole guide:
`docs/adding-a-game.md`.

## Test bots inside the server

In any **Rehearsal** room the control page has **Add test bots** with a number: bots that run
inside the server and play every round they are in with that round's game bot, labelled "Bot 1",
"Bot 2" and so on. Bots added during a game play from the next one. Measured rooms refuse them.
To rehearse with bots that join over real sockets, from another machine, use `npm run rehearse`:

## Rehearse alone with bots

```sh
npm run rehearse -- --room <CODE> --viewers 8 --url <base address>
```

The command works as written in PowerShell too: when the flag names do not arrive, it recognizes
the code, the address, the scenario and a single number (the bots) by their shape. With more than
one number (`--seed`, `--games`), quote the separator: `npm run rehearse '--' --room ...`.

Joins an existing **Rehearsal** room as test viewers over real sockets (the simulation's client
code). It needs no organizer or admin token; `--url` defaults to `http://localhost:8090`. It
refuses a Measured room and says why, and the server refuses any client that says it is a bot in
a Measured room too, so bots never count in the real statistics.

- The bots act only on what an ordinary viewer receives; they never see the Host's cut, other
  viewers' cuts or anything before a reveal.
- Each waits a different share of its own clock before cutting and aims with a different skill,
  from near perfect to poor (both from `--seed`, default 1, so a run is repeatable).
- `--scenario mixed` (the default): one bot disconnects after its first confirmed cut and stays
  away, one joins late during the second round (it spectates, then plays the rematch), the first
  other bot to be eliminated leaves before the final, and in the rematch about half of the
  eliminated bots cut again in the opening round while the rest stay connected without cutting.
  With `--viewers 8`, seven bots play the first game and the eighth is the late one.
- `--scenario clean`: every bot joins at once, stays, and cuts every round.
- The bots play every game with that game's own bot (`games/<id>/bot.ts`), in Stream and Party
  rooms alike; in a Party room they print each round's place and points, and the final standings.
- The stage and the controls say how many viewers are test bots, for example
  "8 viewers · 7 test bots", so a real person playing among them is never misled. The log marks
  bots (`viewer_joined` with `bot: true`, `game_started.bots`).
- The command prints what each bot did in each round, and after each game the numbers it expects
  on `/stats` for that game ("Still connected at the final" and "Rematch participation", as
  counts). `--games N` stops it after N finished games; otherwise Ctrl+C disconnects the bots
  cleanly and prints the expected numbers once more.

### A solo rehearsal, step by step

You need a computer, a phone, the organizer token and the admin token. Below, `<base>` is the
game's address: `http://localhost:8090` locally, `http://<computer>:8090` on your network, or the
public `https://` address.

1. **Create a Rehearsal room.** Open `<base>/host`, type the organizer token, keep **Rehearsal**
   selected, press **Create room**. Note the four-letter code (below: `BCDF`).
2. **Open the stage.** Press **Copy stage URL for OBS** and add it in OBS as a browser source,
   1280 x 720 (or just open it in a browser window). It shows the lobby with the join address
   and "0 joined".
3. **Open the controls on your phone.** Press **Open private controls** while the page is on
   your phone, or long-press the button to copy its link and open it on the phone. The controls
   show "Rehearsal" and the lobby.
4. **Start the bots** on the computer:
   `npm run rehearse -- --room BCDF --viewers 8 --url <base>`
   The stage shows "7 joined" and "7 test bots"; the controls show
   "Connected: 7 viewers · 7 test bots". (You can also join from another phone with the player
   link: the stage then says "8 joined" and "7 test bots".)
5. **Play a game.** On the phone press **Start**. Cut on the pad: drag to aim, let go, tap
   **Confirm cut**. When the cuts are in, press **Reveal**, watch the stage, then **Next round**.
   Cut badly once to see the privilege reveal: your cut, the last viewer in, the stamp, and on the
   first save "A tie in the final now goes to the Challenger." Play through the final.
6. **Play the rematch.** Press **Play again**. The late bot plays this time; about half of the
   eliminated bots cut in the opening round. Play it to the end.
7. **Compare the statistics.** Stop the bots with Ctrl+C (or let `--games 2` stop them) and note
   the expected numbers they print for each game. Open `<base>/stats`, sign in with the admin
   token, turn on **Show rehearsal games**, and compare "Still connected at the final" and
   "Rematch participation" for the two games with what the bots printed.

## Simulation

```sh
npm run sim -- 50                # one full game with 50 simulated viewers
npm run sim -- 50 --rematch      # the game and a rematch
npm run sim -- 1000 --round-ms 4000
npm run sim -- 8 --scenario one-confirms     # also: three-confirm, nobody-confirms
```

The simulation starts its own server on a free port, creates a room, connects a simulated Host
(over the control credential) and N simulated viewers over real sockets, plays every round
including the final, and prints the round table and the final result.

## Docker

```sh
docker compose up -d --build     # http://localhost:8090 (set HOST_PORT to change the host port)
docker compose logs -f
docker compose down
```

The compose file passes `ORGANIZER_TOKEN`, `ADMIN_TOKEN` and `PUBLIC_URL` from the environment
(an `.env` file next to it, never committed, or the stack's environment). The image runs the
tests, builds the client and starts the server. The event log, the solo store and the visibility
setting are kept in the `duncederby-data` volume (`/data` in the container). Health check:
`GET /health`, which also reports the environment (`environment`) and the commit the image was built from (`commit`): the build reads
it from the repository's `.git/HEAD` and refs (the only part of `.git` the build context lets
through), or from the `BUILD_COMMIT` build argument when there is no `.git`.

## Deploy

There are two environments, both built from this repository by Portainer, each as its own stack:

| | dev | play |
|---|---|---|
| Address | https://dev.duncederby.com | https://play.duncederby.com |
| What it is for | Testing, with server-run bots. Every page carries a "DEV" marker. | The product. |
| Stack | `duncederby-dev` | `duncederby-prototype` |
| Builds the branch | `main` | `release` |
| Moves | With every `npm run deploy:dev` | Only with `npm run deploy:play` and `--yes` |
| `APP_ENV` | `dev` | `play` |

Each stack has its own tokens, its own log volume and its own image. Automatic updates are off on
both, on purpose: rooms live in memory, so a redeploy ends the rooms that are open.

### Once, on the computer that deploys

The commands talk to Portainer with two variables from the Windows user environment (on other
systems: the process environment). They are never read from a file and never printed. In PowerShell,
with your own values:

```powershell
[Environment]::SetEnvironmentVariable('PORTAINER_URL', 'https://portainer.example.com', 'User')
[Environment]::SetEnvironmentVariable('PORTAINER_TOKEN', '<an access token from Portainer, My account>', 'User')
```

### Dev

Commit, push, deploy:

```powershell
git push origin main
npm run deploy:dev
```

The command checks that HEAD is `main`, committed and pushed, redeploys `duncederby-dev`, and waits until
`/health` there reports the pushed commit and the environment `dev`. The image build runs every test
first, so it takes a minute or two. To see every check without a deploy:

```powershell
npm run deploy:dev dry-run
```

`npm run deploy` does the same as `npm run deploy:dev` and says so.

### Play

Play gets the commit that dev runs, once you have tried it there. First look:

```powershell
npm run deploy:play
```

This changes nothing. It prints `play: <old commit> to <new commit>`, the commits that are new to
play, and everything that stands in the way. Then, to go ahead:

```powershell
npm run deploy:play yes
```

It moves the branch `release` forward to that commit, redeploys `duncederby-prototype` and waits
until `/health` there reports the commit and the environment `play`. It refuses when

- the working tree has uncommitted changes,
- the commit is not on `main`,
- dev does not report that commit as healthy right now,
- `release` would move backwards,
- rooms are open on play. Wait for them, or end them on purpose with `npm run deploy:play yes force`.
  A room that everyone has left still counts until it expires, after 6 hours without activity.

A commit can be named, `npm run deploy:play <commit>`; it must still be the one dev reports. If a
deploy stops after `release` has moved, run the same command again: it finishes the redeploy.

**Going back.** Name the commit to return to. It must be one `release` has already passed; dev is not
asked, so this works even when dev is down:

```powershell
git log --oneline origin/release
npm run deploy:play rollback <commit>
npm run deploy:play rollback <commit> yes
```

The options are written as words here because npm in PowerShell keeps dashed flags for itself. In
other shells the usual form works too: `npm run deploy:play -- --yes`, `--force`,
`--rollback <commit>`, and `npm run deploy:dev -- --dry-run`.

### What the commands do and do not touch

They find a stack by this repository's git URL **and** its exact name, and stop unless it builds the
branch above, has automatic updates off and has the right `APP_ENV`. No other stack is ever changed.
Every variable goes back exactly as it was, except `BUILD_COMMIT`, which they set to the commit they
deploy (Portainer's checkout has no `.git`, so this is how the image learns its commit). They stop
if a stack sets `ROUND_MS`, which would override every game's round length. Messages never name the
server, a host port or a token.

Variables are changed in Portainer, on the stack. A saved variable takes effect with that stack's
next deploy, not before.

## Verification

```sh
npm run build
npm run verify:hidden            # stage renders identical whatever anyone cut, until the reveal (Stream and Party TV)
npm run verify:painted           # the painted cake's pixels equal the scored cells; the reveal of synthetic rare rounds
npm run verify:party-tv          # the painted Party TV over sockets: which pages load it, fallbacks, the reveal, reloads, bytes
docker compose up -d --build     # with ORGANIZER_TOKEN and ADMIN_TOKEN in .env
VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:browser -- http://localhost:8090
VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:rehearse -- http://localhost:8090
VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:rehearse -- http://localhost:8090 pages
VERIFY_ORGANIZER_TOKEN=... VERIFY_ADMIN_TOKEN=... npm run verify:games -- http://localhost:8090 --data <LOG_DIR>
```

`verify:games` plays every game: a Party session with a duplicate name, a tie and a "No entry";
a Stream game with eight server-run bots; each solo game across three dates (the server needs
`ALLOW_TEST_CLOCK=1`); the Try page replaying one seed with a different own input; a game hidden
during a session; and, with `--data` (the local server's data folder, read only), the history after
the game's folder is removed in a temporary copy.

A Party TV shows Half Baked in a painted studio when the art has loaded. Add `?look=pixel` to the
stage's address for the pixel stage, with no painted file loaded. `scripts/party-tv.ts` captures
both at every phase into `.captures/party-tv/`. `verify:painted` saves its synthetic rounds in
`.verify/fixtures/`.

`verify:browser` is the acceptance pass: a stage page, a control page and eight phone pages at
360 x 800 (each its own browser profile) play a scripted game through 8, 4, 2, 1 with three
privilege saves and an exact tie in the final, a rematch, a late joiner and a spectator who
reloads; then the statistics page is checked against a bot game with known answers.
`verify:rehearse` runs `npm run rehearse` itself: the Measured refusal and both scenarios, or with
`pages` one whole game with a stage page and a control page. Screenshots and logs go to `.verify/`
(git-ignored). The tokens are read from the environment and never printed. See
`docs/verification.md` for what was verified and what was not.

## More

- `CLAUDE.md`: how to work in this repository and the hard rules.
- `decisions.md`: every decision the prompts did not settle.
- `plan.md`: work items and status.
- `docs/graphic-profile.md`: the graphic profile.
