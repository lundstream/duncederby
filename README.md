# Dunce Derby

A browser party game for streamers. The Host shares a link, viewers join on their phones,
everyone cuts the same cake at the same time, the result is revealed on stream, and the loser of
the final wears the dunce cap.

This is a playable prototype: one mini-game, **Half Baked** (split the cake 50/50 with one
vertical cut), elimination rounds with streamer privilege, a final between the Host and the last
viewer (the Challenger), an event log with a statistics page, and test bots for rehearsing alone.

Requirements: Node 22.6 or newer, npm 10. Docker is optional.

## Install and test

```sh
npm install
npm test            # unit tests, server tests over real sockets, short simulations
npm run typecheck   # type check every workspace
npm run lint        # Biome lint and format check (npm run format fixes)
```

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
| `PORT` | `8090` | Port the server listens on (inside the container: always 8090). |
| `HOST_PORT` | `8090` | Host port in `docker-compose.yml`. |
| `LOG_DIR` | `data` (`/data` in Docker) | Folder for `events.jsonl`. |
| `ORGANIZER_TOKEN` | unset | Needed to create a room (typed into the form on `/host`, never put in a URL). Unset: room creation is refused. At least 16 characters. |
| `ADMIN_TOKEN` | unset | Needed for `/stats`, `/api/stats` and `/api/log`. Unset: all of them are denied. At least 16 characters. |
| `PUBLIC_URL` | unset | The public https origin, for example `https://play.example.com`. When set, every address shown to anyone is built from it; it must be an https origin with no path, or the server does not start. Unset: addresses come from the page's own address (local use). |
| `ROUND_MS` | `15000` | Length of a round. Leave it alone for real games. |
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

`/stats` (sign in with the admin token) shows each game, newest first: N, absent viewers and test
bots, the share of connected viewers who cut and the duration of each round, the median time to
cut, privilege saves, the two connection measures ("Still connected at the final" and "Rematch
participation", both counts, N/A when there is nothing to count), and the time from elimination
to the final. Rehearsal games are hidden unless "Show rehearsal games" is on. "Download the event
log" saves `events.jsonl`. Scripts can send `Authorization: Bearer <ADMIN_TOKEN>` to `/api/stats`
and `/api/log` instead of signing in.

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
tests, builds the client and starts the server. The event log is kept in the `duncederby-data`
volume (`/data/events.jsonl` in the container). Health check: `GET /health`.

## Verification

See `docs/verification.md` for what was verified and how.

## More

- `CLAUDE.md`: how to work in this repository and the hard rules.
- `decisions.md`: every decision the prompts did not settle.
- `plan.md`: work items and status.
- `docs/graphic-profile.md`: the graphic profile.
