# Dunce Derby

A browser party game for streamers. The Host shares a link, viewers join on their phones,
everyone cuts the same cake at the same time, the result is revealed on the Host's big screen, and
the loser of the final wears the dunce cap.

This is the first playable prototype: one mini-game, **Half Baked** (split the cake 50/50 with one
vertical cut), elimination rounds with streamer privilege, a final between the Host and the last
viewer (the Challenger), and an event log with a statistics page.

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
npm start           # http://localhost:8090 (set PORT to change it)
```

Open `http://localhost:8090/`, choose **Host a game**, and the host screen shows a join address
and a room code. The event log is written to `data/events.jsonl` (set `LOG_DIR` to change it);
the statistics page is at `/stats`, every sprite at `/specimen`.

### Join from a phone on the same network

The join address on the host screen is the address the host screen was opened with, so open the
host screen with the computer's network address instead of `localhost`:

1. Find the computer's address on the local network (Windows: `ipconfig`, macOS: `ipconfig getifaddr en0`, Linux: `hostname -I`), for example `192.0.2.10` (a placeholder).
2. On the computer: open `http://192.0.2.10:8090/` and choose **Host a game**.
3. On the phone (same Wi-Fi): open the join address shown on the host screen, for example `http://192.0.2.10:8090/BCDF`. Nothing has to be typed after that; the phone keeps its place if the page reloads.

If the phone cannot connect, allow Node through the computer's firewall for private networks.

### Development

```sh
npm run dev         # server on :8090 with restart on change, Vite on :5173 with hot reload
```

Open `http://localhost:5173/` (or the network address on port 5173 from a phone); Vite forwards
the socket and the API to the server.

## Simulation

```sh
npm run sim -- 50                # one full game and a rematch with 50 simulated viewers
npm run sim -- 1000 --round-ms 4000
npm run sim -- 8 --scenario one-confirms     # also: three-confirm, nobody-confirms
```

The simulation starts a real server on a free port, connects a simulated Host and N simulated
viewers over real sockets (random skill, some missed cuts, some disconnects before and after a
confirmed cut), plays every round including the final, and prints the round table and the final
result. Rounds are shorter than the real 15 seconds by default (`--round-ms`).

## Docker

```sh
docker compose up -d --build     # http://localhost:8090 (set HOST_PORT to change the host port)
docker compose logs -f
docker compose down
```

The image runs the tests, builds the client and starts the server, which serves the built
client. The event log is kept in the `duncederby-data` volume (`/data/events.jsonl` in the
container). Health check: `GET /health`.

Environment variables (all optional):

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | `8090` | Port the server listens on inside the container or process. |
| `HOST_PORT` | `8090` | Host port in `docker-compose.yml`. |
| `LOG_DIR` | `data` (`/data` in Docker) | Folder for `events.jsonl`. |
| `ROUND_MS` | `15000` | Length of a round. Leave it alone for real games. |
| `MAX_ROOMS` | `100` | Rooms that can exist at once. |
| `MAX_ROOM_PLAYERS` | `5001` | Players in one room, the Host included. |

## Verification

```sh
npm run verify:browser -- http://localhost:8090
```

Plays one whole game and one rematch in headless Edge or Chrome with one host page and three
phone pages at 360 x 800, saves a screenshot of every state to `.verify/` (git-ignored) and checks
that every pixel drawn on the host screen is a palette color. See `docs/verification.md`.

## More

- `CLAUDE.md`: how to work in this repository and the hard rules.
- `decisions.md`: every decision the prompts did not settle.
- `plan.md`: work items and status.
- `docs/graphic-profile.md`: the graphic profile.
