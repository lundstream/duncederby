# Verification

What was checked for the internet-test version on 2026-12-11, on a Windows 11 workstation with
Node 22.14, Docker 29.9 and headless Microsoft Edge, and, separately, what could not be checked.

The work has two milestones. **Milestone 1: deployed and verified through the server port.**
**Milestone 2: a dress rehearsal through the public HTTPS address**, after the proxy is
configured; that one is not part of this record.

## Verified

### Tests, types, lint, build

| Check | Command | Result |
|-------|---------|--------|
| Unit, server, simulation and bot tests | `npm test` | 769 tests in 23 files pass (about 48 s). |
| Type check of all four workspaces | `npm run typecheck` | No errors. |
| Lint and format | `npm run lint` | No errors (one style warning about an optional chain). |
| Build | `npm run build` | Sprites, type check and the client build succeed. |
| Docker image | `docker compose build` | The build stage ran all 23 test files inside the image (all passing) and built the client. |

What the new tests cover:

- **The Host's credential** (`server/src/server.test.ts`, over real sockets): privileged actions
  are rejected from a socket without a controller session (a viewer, a stage, a socket that never
  said hello, a control hello without a secret); a secret for another room is rejected, and so is
  another room's session; after "Revoke", the old link and every other session are rejected, the
  other control pages are told and disconnected, and the caller's own session keeps working; a
  reconnecting controller keeps its session; the session is checked at every action, not only at
  the hello (a session removed while its socket stays open gets `revoked`); a device with the
  controls open cannot join as a viewer.
- **Recovery of a pending reveal** (same file): a control page that disconnects after the close and
  comes back gets the closed round back, while the control, the stage and the viewers show no
  reveal, no final, no new save, no change in who is left, and no viewer status change; a reveal
  repeated after a reconnect answers "already" and the log holds one `revealed`; a repeated
  "next" opens one round; the reconnected controls reveal and move on (the room is not stuck).
- **The phone's clock** (`server/src/room.test.ts`): a confirmation 499 ms and exactly 500 ms
  after zero counts; the round closes at 501 ms and refuses anything later; `too-late` even when the
  closing timer is late; an acknowledged cut stays final. Phone screens
  (`client/src/phone/view.test.ts`): the start cue "Cut now" on its band, "Time is up" with no
  Confirm at the visible zero, "Sending" and "Cut locked" kept, "Spectating · You play next game"
  for a late viewer.
- **Who is in a game** (`room.test.ts`): a round ends early only once the Host and every connected
  player have confirmed; a disconnected player never keeps it open and is recorded as missed; the
  last player without a cut disconnecting closes it; viewers gone less than 2 minutes are enrolled,
  longer are not; an enrolled viewer never connected during the game is logged absent; every
  round's duration and each eliminated viewer's wait for the final are logged; statuses, who is
  left and saves stay as they were until the reveal; bots only in Rehearsal rooms.
- **The privilege reveal** (`client/src/stage/privilege.test.ts`): the Host, then the last viewer
  in, then the stamp, then (first save only) the note; exact pixel margins when the rounded splits
  look the same (also mirrored splits); "Host missed the cut" with no number; "Challenger" in the
  deciding round.
- **Access** (`server.test.ts`): room creation refused without `ORGANIZER_TOKEN` (403), with a wrong
  or missing token (401), with a bad mode (400); wrong tokens limited (429 after the bucket is
  empty, even for the right one); `/api/stats`, `/api/stats?rehearsal=1` and `/api/log` refused
  without the admin token, with a wrong one, and always when `ADMIN_TOKEN` is unset, and served
  with the bearer header or the session cookie from the sign-in form; `/stats` serves the sign-in
  page (401) until then; `/stats.html` and `/admin.html` are 404; sign-out ends the session;
  rehearsal games are left out unless asked; a room without activity is removed and its clients
  are told.
- **Statistics** (`shared/src/stats.test.ts`): absent viewers left out of "still connected at the
  final" and rematch participation, both counts, N/A for a zero denominator, round durations, the
  time from elimination to the final without the absent, the room type.
- **Long polling**: a client forced to long polling only completes a confirmed cut (`server.test.ts`).
- **Bots** (`scripts/bots.test.ts`): refused by a Measured room with the reason; in the mixed and
  the clean scenario, a game and a rematch with a scripted Host: the numbers the bots expect equal
  the statistics computed from the server's own log; the mixed scenario's dropper, late joiner,
  leaver and half-cutting rematch all happen; bots are marked in the log.
- **Control page** (`client/src/control/view.test.ts`): one action per phase, nothing but "the cuts
  are in" before the reveal, the "8 viewers · 7 test bots" counts, the confirm step and the zero on
  the Host's pad.

### Hidden information

- **Every message** (`server/src/hidden-info.test.ts`): two runs over real sockets with the same
  seeded randomness and an injected clock, differing only in the Host's cut (on the best boundary,
  or 30 columns off). Everything the stage, a reloaded stage, four viewers and a reconnected
  viewer received before the reveal is identical in both runs, byte for byte; the reveal differs
  (not saved, then saved), so the comparison can see a difference; nothing sent before the reveal
  contains a pixel count, the spread, a save or the last viewer in.
- **Stage renders** (`npm run verify:hidden`): the same two runs with the built client in headless
  Edge; the stage canvas is identical at four checkpoints (the open round right after the Host's
  cut with the clock digits masked, the closed round, after a stage reload, after a viewer
  reconnect), and differs at the reveal.

### Simulation (by hand)

`npm run sim -- N`; every run checks every logged score against the cake's pixel counts, advancing
= min(places, confirmed cuts), the places, the final's rule and that confirmed cuts survive
disconnects. The simulated Host now plays through the control credential.

| Run | Result |
|-----|--------|
| `8 --round-ms 1500 --seed 2` | Pass in 12 s. |
| `50 --rematch` | Pass in 37 s; still connected at the final 39 / 49, rematch participation 35 / 49; in the rematch 39 / 39 (viewers who left for good are absent there). |
| `1000 --round-ms 4000 --rematch --seed 5` | Pass in 44 s; still connected at the final 754 / 999, rematch participation 647 / 999. |

### The acceptance pass in the browser (against the container)

`npm run verify:browser -- http://localhost:8090` against `docker compose up` with tokens in a
git-ignored `.env`: one stage page (1280 x 720), one control page (360 x 800, touch), eight phone
pages (360 x 800, touch), and a ninth that joins late, each its own browser profile.
**93 checks pass** (about 3 minutes):

- `/host`: the organizer token typed into the form creates a Measured room; three separate
  actions in order ("Copy player link" with "Safe to share", "Open private controls", "Copy stage
  URL for OBS"); the warning about capturing a display; the token field is emptied; the links.
- The control page swaps the secret for a stored session and removes it from the address bar.
- The stage lobby shows the join address and the code; eight phones join by link.
- Game 1, scripted cuts from the pixel counts, every viewer's deviation different:
  - round 1 (8 viewers, 4 advance): every phone gives its own start cue; eight touch cuts confirmed
    only after the server's acknowledgement; the stage says "8 of 9 cut. Host: cutting." and nothing
    more; the round closes early once the Host has cut too; the privilege reveal, captured at
    0.3, 1.8, 3.3 and 4.8 s, shows the Host's split, then the last viewer in, then the stamp, then
    "A tie in the final now goes to the Challenger."; four phones advance, four are out;
  - round 2 (4 viewers, 2 advance): an eliminated phone reloads and comes back as a spectator; a
    late phone sees "Spectating · You play next game" at once; the Host is saved again with the
    same rounded split as the last viewer in, so the stage shows the exact pixel margins
    ("Host Off by 155 px", "Last in Off by 137 px" in the recorded run), without the first-save note;
  - round 3 (2 viewers): the Host does not cut, the round runs its clock, the stage shows "Host
    missed the cut" with no split and the Challenger's cut;
  - the final: the Host cuts exactly where the Challenger cut. The stage says "Final: Challenger
    wins. Exact tie · the Host was saved before. The Host wears the cap." (the cap drawn on the Host
    only, checked by eye in the screenshot); the Challenger's phone "You win" and "The Host wears
    the cap."; all seven eliminated phones "Challenger wins" and "The Host wears the cap."; the
    controls "You wear the cap.".
- Game 2: Play again enrolls every phone, the eliminated and the late one; the rematch is played
  to its result.
- A client forced to long polling completes a confirmed cut against the container.
- Statistics with known answers: a Rehearsal room played by the bots (mixed, seed 7) and a scripted
  Host, two games; `/stats` asks for the admin token, hides rehearsal games until "Show rehearsal
  games", and shows game 1 of the acceptance room as N 8, still connected at the final 7 / 7,
  rematch participation 7 / 7, each round's duration and the time from elimination to the final,
  under "Connection measures"; for both bot games every numerator and denominator on the page is
  the one the bots know (4 / 6 and 2 / 6, then 5 / 5 and N/A), with 7 enrolled bots, 1 late joiner,
  nobody absent and the two bots that left away at the final; the log downloads with the session;
  `/api/stats` and `/api/log` refuse a request without the token.
- Palette: every pixel of the stage canvas and of the stage screenshot in each captured state is
  one of the 16 Chalkboard colors (921 600 pixels each time, 4x), and so is every pixel of the
  control's and the phones' canvases; `/specimen` too.
- No console errors or exceptions and no request to another origin on any of the eleven pages;
  `docs/reference/...` is 404.

### The rehearse command (against the container)

- `npm run verify:rehearse -- http://localhost:8090`: **17 checks pass**: the command refuses a
  Measured room, says why and exits 1; in the mixed and the clean scenario (8 bots, a game and a
  rematch with a scripted Host) it stops by itself, the controls count the bots, it prints what each
  bot did per round, and the numbers it prints are the ones `/api/stats` shows (mixed: 4 / 6 and
  2 / 6, then 5 / 5 and N/A; clean: 7 / 7 and 7 / 7, then 7 / 7 and N/A).
- `npm run verify:rehearse -- http://localhost:8090 pages`: **11 checks pass**: one whole Rehearsal
  game with a stage page and a control page (touch) and the bots from the command; the stage and the
  controls say "7 viewers · 7 test bots"; at least one privilege save; the game reaches its result;
  the printed numbers match the page; no console errors.
- From PowerShell, the documented command `npm run rehearse -- --room <CODE> --viewers 8 --url <base>`
  works (PowerShell drops the `--` and npm keeps the flag names; the command recognizes the values).

### Docker

- The image builds and its build stage runs the whole test suite; the container becomes healthy;
  it runs as the `node` user; `/app/docs` does not exist in it; the event log is written to
  `/data/events.jsonl` on the volume.

### Deployment through the server port (milestone 1)

Before pushing, the working tree and every commit of the history were searched for the Portainer
server's address and token, the generated tokens, private and other IPv4 addresses, internal host
names, API keys and private keys, and for committed screenshots, traces, logs, event logs and
`.env` files. No secret or infrastructure detail was found (the only hits: the product name
"Portainer" in the plan, and RFC 5737 documentation addresses in an old README). `main` was pushed
at 3e1cc60.

The Git stack `duncederby-prototype` on the Portainer server builds from `main` (the build ran the
whole test suite on the server, 81 s), publishes host port 8097, keeps the event log in the named
volume `duncederby-prototype_duncederby-data`, has `ORGANIZER_TOKEN` and `ADMIN_TOKEN` generated
and set only in the stack's environment, `PUBLIC_URL` empty, and automatic updates off. The
container became healthy.

Through the server port (the tokens read from the stack's environment in memory, never printed):

- `npm run verify:rehearse -- pages`: **11 checks pass**. One whole Rehearsal game with a stage
  page (1280 x 720) and a control page (360 x 800, touch) in headless Edge and the bots from
  `npm run rehearse`: the control page swaps the secret and clears the address bar; the stage and
  the controls say "7 viewers · 7 test bots"; a privilege save plays in sequence; the final ("Final:
  Challenger wins. Exact tie · the Host was saved before. The Host wears the cap."); the command
  stops by itself and the numbers it printed (4 / 6, N/A) are the page's; no console errors;
  `/api/stats` and `/api/log` refuse a request without the token.
- Direct requests: `/health` answers; room creation with a wrong organizer token is refused (401);
  `/stats` shows the sign-in form (401); `/stats.html` is 404; `/api/stats` with the admin token
  lists the rehearsal game; pages carry the Content-Security-Policy; `/socket.io/` answers long
  polling with the 10 s ping interval.

## Not verified

- **The public HTTPS address behind the proxy** (milestone 2): TLS termination, the WebSocket
  upgrade through the proxy, its read timeout, `PUBLIC_URL` set on the deployment (only tested in
  code: the start-up validation, and that the hello and room-creation replies carry it), the
  `Secure` admin cookie, and long polling through a proxy (long polling was forced only against
  the server directly).
- **Real phones on real networks**: iOS Safari, Android Chrome, real pixel ratios, a phone that
  locks its screen mid-round, mobile data. Vibration was never felt: headless browsers have none,
  and a phone only vibrates after it has been tapped once, so the first round's cue on an untouched
  phone is the band alone.
- **Streaming software**: the stage was never loaded as an OBS browser source, never put through
  stream compression, and the stream delay was never measured. The stage was judged in
  screenshots at 1280 x 720.
- **The clipboard on plain http**: the copy buttons fall back to the old copy command there;
  headless checks read the links from their fields, not from a clipboard.
- **Thousands of real clients**: the 1000-viewer simulation runs every socket in one process on
  one machine; CPU and memory under load were not measured.
- **Time-based limits over real time**: the 6 hour expiry was tested by sweeping with a zero
  timeout, the 12 hour admin session not at all; rate limits only against small bursts.
- **Assistive technology**: the live regions are filled (the checks read them), but no screen
  reader was used. The other two palettes were not checked in the browser.
- **The live test itself**: whether viewers care, stay and come back is what the log is for.
