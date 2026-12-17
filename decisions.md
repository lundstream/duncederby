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

## Server

- **Phases `lobby`, `round-open`, `round-closed`, `revealed`, `final-open`, `final-closed`, `finished`.** The prompt's "final" is split into open and closed so the final also waits for the space bar before its reveal; the final's reveal is `finished`.
- **The round lasts 15 s on every clock; the server accepts cuts for another 500 ms (`GRACE_MS`) and then closes the round.** A phone's clock starts when the round reaches it, so a cut made at its last moment arrives up to two network delays after the server's deadline; the allowance keeps such a cut from being recorded as missed. *Superseded: see "Internet test with one invited streamer" below.*
- **A round closes early once every player in it, the Host included, has a confirmed cut.** Nothing is left to wait for, and small test games move faster; the clock still runs its 15 s when anyone is missing. *Superseded: see "Internet test with one invited streamer" below.*
- **The space bar is ignored for 800 ms after any phase change (`ADVANCE_COOLDOWN_MS`).** A double press would otherwise skip straight past a reveal, which is the streamer's moment.
- **Who plays: viewers connected at the start, or disconnected for less than two minutes (`ABSENT_DROP_MS`); the same for "Play again".** Phones lock their screens while the streamer talks; dropping every viewer whose socket slept at the moment of the start would turn real players into spectators. A viewer gone longer is not counted in N.
- **One device token per browser (`localStorage`), 32 hex characters, sent only in the hello message; the same token in the same room is the same player.** The prompt asks for a reconnect token in browser storage. The landing page's "no localStorage" rule was for a static page without players. Tokens are never logged or shown to anyone.
- **The newest tab of a device wins; the older one is told ("replaced") and disconnected.** Two live tabs for one player would race their cuts.
- **A confirmed cut is final: a second cut message for the same round returns the first cut's position.** That makes a resend after a reconnect safe, and a slip after confirming harmless.
- **Player ids are random per room (`p` + 8 hex), game ids `g` + 8 hex, room codes four consonants.** The ids link a player's events within a room (needed for rematch participation) without any personal data.
- **The host device cannot join its own room as a viewer (`host-device`).** One browser has one token; letting it be both would make the Host a viewer of themselves. *Superseded: see "Internet test with one invited streamer" below.*
- **Snapshots are personal and batched: the room marks who needs one, and one flush per tick sends each of them a single snapshot; the Host's cut counter is a separate `progress` message at most every 200 ms.** With thousands of viewers, a snapshot per cut to everyone would be millions of messages per round.
- **Late joiners see the round but cannot cut (`not-playing`), and are counted apart (`lateViewers`, `late` in the log).** Addition 2.

### Limits

- **Message rate: a token bucket per connection, 10 messages per second with a burst of 20; a message over the limit is answered `rate-limited`, and after 100 such messages the connection is closed.** A phone sends a handful of messages per round; the burst covers a reconnect with a resent cut.
- **Largest message 4 KB (`maxHttpBufferSize`).** The biggest legitimate message (hello) is under 100 bytes.
- **At most 100 rooms per server (`MAX_ROOMS`), 3 room creations per connection (refilled one per minute).** A prototype server for a live test; one streamer needs one room. *Superseded: see "Internet test with one invited streamer" below.*
- **At most 5001 players per room, the Host included (`MAX_ROOM_PLAYERS`).** Large enough for the 5000-viewer example; a known device always gets back in, even into a full room.
- **A room nobody has been connected to for 30 minutes is removed.** State is in memory only; abandoned rooms should not pile up. *Superseded: see "Internet test with one invited streamer" below.*
- **No limit per IP address.** Viewers of one stream can share an address (mobile carriers, households), and the simulation runs every viewer from one address; the room size and message limits bound the damage instead.
- **Socket.io pings every 10 s with a 10 s timeout.** A phone that vanishes without closing is seen as disconnected within about 20 s, which keeps the connection counts in the log honest.
- **Security headers on every response: a strict Content-Security-Policy (`'self'` only, nothing inline), `nosniff`, `no-referrer`.** The pages need nothing from elsewhere.

## Host screen

- **The stage sits at the top of the page at the largest whole-number scale that fits above a control bar; the bar (hint and one action button) is HTML outside the stage.** Streaming software captures or crops the stage alone; the Host's own prompts stay off stream. At 1280 x 800 the stage is 4x (exactly 1280 x 720). *Superseded: see "Internet test with one invited streamer" below.*
- **Columns: the Host and the round on the left (0 to 100), the cake in the middle, Chat, the clock and the Judge on the right (220 to 320).** The Host and Chat face each other across the cake, and the largest cake (112 px) fits between the columns.
- **The space bar reveals a closed round, opens the next round (or the replay, or the final) and reveals the final; Enter starts the game and plays again; every action is also the button in the bar.** The prompt fixes the space bar for reveals; one key for the whole show is easiest to remember, and a button covers a Host who uses the mouse. *Superseded: see "Internet test with one invited streamer" below.*
- **The Host cuts with one click, without a confirm step; the cut counts once the server acknowledges it ("Sending", then "Locked in").** A mouse click on a large stage is a deliberate act; the confirm step is the phone's answer to a slipping thumb (item 6). *Superseded: see "Internet test with one invited streamer" below.*
- **The Host's aim and knife are visible on the stage while the round is open, so on stream too.** The Host is the one person Chat can watch; copying the Host only gets you the Host's score, and the delay of a stream makes it hard anyway. Hiding it would need a second, private view. *Superseded: see "Internet test with one invited streamer" below.*
- **After a round closes the stage says "Cuts are in" and "Reveal next", with the cut count but no result.** Nothing is revealed before the space bar, as the prompt requires; the count was already visible during the round.
- **The reveal shows the cake without its plate, under a centered headline ("4 advance", "Challenger found", "Nobody cut · new cake"); the Host's split over the Host; Chat's out, missed and best cut over the Judge; the tie line under the cake.** The headline is the one thing a thumbnail must carry; the plate added 12 px around the cake that the spread and the tie line need.
- **Cut lines in a reveal are device-resolution marks with a dark core and colored edges (Chat blue, advancing green and twice as wide, the Host yellow), each with a small arrow above the cake; the Challenger's line gets a "Challenger" label under the cake (addition 3).** A boundary has no width in virtual pixels (profile section 11); colored edges keep lines apart on icing and crust alike, and the label says why that viewer meets the Host.
- **With more than 8 viewers cutting (and not the deciding round), the spread is a bar per column boundary above the cake, as high as the number of cuts there, drawn at device resolution.** It shows where Chat cut, on the same axis as the cake, from one to thousands of cuts.
- **"Saved by streamer privilege" is a red stamp in three lines ("Saved by", "streamer", "privilege") across the Host, in the style of the landing page's stamp.** It must fit the Host's column at 1x; it is shown only when the rules say the Host was saved.
- **The final reveal: "Host wins", "Challenger wins" or "Shared win" as the headline, the reason under the cake ("Closer to 50/50", "Exact tie · the Host was saved before", "Exact tie", "Both missed", "The Host missed", "The Challenger missed"), both splits over the two figures.** The winner is the headline; the reason is what Chat will argue about.
- **A missed cut is shown as "Missed" in red, never as a split or zero.** The prompt.
- **Vite loads its config with the `native` loader under Node's type stripping (`client/package.json`).** The default loader leaves workspace packages to Node, which cannot run their TypeScript without the flag; the `runner` loader works but is deprecated in Vite 8.
- **No `data:` URLs in the build (`assetsInlineLimit: 0`).** The Content-Security-Policy allows files from the same origin only.

## Phone screen

- **The phone is one 180 x 320 stage that fills the screen at the largest whole-number scale (2x on a 360 x 800 phone), with `touch-action: none` and nothing to scroll.** Touch first: a drag on the cake must never scroll or zoom the page.
- **Cutting is two steps: drag to aim (the cut line follows the finger and is drawn wider just above the fingertip, as on the landing page), release to place the knife, then tap "Confirm cut". Dragging again moves the knife. A tap on Confirm within 250 ms of releasing the aim is ignored, and Confirm counts only if the finger goes down and up inside the button.** The prompt's "slip of the thumb is not a cut": a release alone never cuts, and a bounce of the same thumb does not confirm.
- **"Cut locked" appears only after the server's acknowledgement (or a snapshot that holds the cut); until then the headline is "Sending your cut", and the cut is resent every 1.5 s without an answer and after every reconnect.** The prompt; a resend is safe because the server returns the cut it already has.
- **The headline (2x, primary color) is always the largest text; every other text on the phone is 1x, and the clock is a bar that empties (red for the last five seconds) instead of a number.** The prompt's "the largest text says what to do or what just happened"; a big number would compete with it. The headlines are tested in `client/src/phone/view.test.ts`.
- **Headlines: "You're in", "Drag to aim", "Tap Confirm", "Sending your cut", "Cut locked", "Too late", "Wait for the reveal", "You advance", "You are out", "Nobody cut · new cake", "Spectating · You play next game", "Final", "You win", "You wear the cap", "Shared win", "Host wins", "Challenger wins".** Short, neutral, and each says what happened or what to do.
- **Eliminated viewers see the same reveal in a simple form: the cake with the Host's line and their own (and every line when the host screen shows them), the Host's split, "Spectating · N left" and their last cut.** The prompt; the host screen's lines are the evidence, so the phone shows the same evidence.
- **A Challenger who loses sees the landing page's 32 px dunce cap at 3x under "You wear the cap".** The cap is the identity moment; on the phone it is the whole screen.
- **The view model (`phone/view.ts`) is a pure function from the snapshot and the phone's own state to the headline, the lines and the scene.** The screen rules can be tested without a browser; the renderer only draws.
- **Keyboard on the phone page: arrow keys aim, Enter places the knife, Enter again confirms.** Desktop testing and keyboard users; the same two steps as touch.

## Cast sprites

- **The reference PNGs are converted by `scripts/build-sprites.ts` with the copied PNG validation (`gridFromSourcePng`, Chalkboard as the source palette) into a committed `cast.generated.ts`; `npm run build` runs it first.** The build stops on any pixel that is not an exact Chalkboard color, as the prompt requires, and a fresh clone or the Docker build (no `docs/reference/`) still builds from the committed grids. A test keeps the committed grids identical to the PNGs whenever the PNGs are present.
- **The Judge keeps the `ink` pixels of his shirt and sign.** The PNG uses Chalkboard's chalk white, which is `ink`; the profile discourages `ink` in sprites because it turns dark in Party Paper, but the game runs in Chalkboard and the art is finished.
- **The cap overlay is a 17 x 21 cone: outline, `paper` lit side, `paper-shade` right side, an outline D as on the landing page's cap, and two `paper-shade` rows at the bottom where it meets the head.** The prompt's paper-shade edge; the D keeps it a dunce cap and not a party hat at 48 px.
- **The cap sits with its brim center on a head anchor: Host (14, 3), Chat (11, 2); tested to cover the figure's top and to rest on its head pixels.** Anchors are named constants next to the art, as the profile asks; the test catches a cap that floats.
- **The plain Chat figure (22 x 46): a bald, round head with two eyes and a mouth, a `secondary` shirt (Chat's color), `muted` trousers, outline shoes.** The prompt asks for a plain capped Chat figure and no new characters: it has no hair, no clothes detail and no props, and it is only ever "Chat" or "Challenger".
- **On the host screen the Chat figure stands for the Challenger in the final (during the round and at the reveal), next to the Judge.** The final is Host against one viewer; the host screen needs someone to put the cap on when Chat loses.
- **In a reveal the Host stands at the left edge with the "Saved by streamer privilege" stamp beside him; the tie line is two lines right of center ("6 tied for 2 spots", "random draw").** Stamp, tie line and Challenger label otherwise collide at 1x in 320 x 180; this way the Host's face stays visible and the stamp is read with him.
- **The spread bars are capped so they never reach the headline.** A tall cake leaves only a few rows between the headline and the cake.

## Event log and statistics

- **One JSON object per line in `<LOG_DIR>/events.jsonl` (`/data` on the Docker volume), each with `t` and `type`: `room_created`, `viewer_joined` (with `late`), `connection` (every connect and disconnect), `game_started` (N, plan, players, seed, `rematchOf`), `round_opened` (cake seed, places, connected), `cut` (position, pixel counts, deviation, share, time used), `round_closed`, `tie` or `draw`, `privilege_save`, `eliminated`, `nobody_cut`, `connections` (at every later round and at the final), `revealed`, `final_result`, `play_again`, `room_closed`.** The prompt's list, plus connects and disconnects (the raw material for any later question about attention) and the reveals (how long the Host held the moment).
- **No personal data: random per-room player ids, no names, IP addresses, tokens or user agents; a test checks every logged key and that no token appears.** The prompt.
- **"Share of connected players who cut" counts viewers only: viewers in the round with a confirmed cut, out of the viewers in the round who were connected when it opened or cut anyway.** The question is about Chat; a viewer who reconnected and cut was evidently there, so the share never exceeds 100 %.
- **"Median time to cut" is over every confirmed viewer cut in the game, the final included, measured by the server from the round's opening.** One number per game, from the server's clock, which every player shares.
- **"Eliminated" means knocked out in a qualifying round (ranked out or missed); the loser of the final is not counted.** The Challenger was never eliminated; "still connected at the final" is about viewers already out when the final starts.
- **Late joiners are logged with `late: true` and in their own `late` count in `connections`, and never enter "still connected at the final" or rematch participation (addition 2).** They were never eliminated; their experience is a different question.
- **Rematch participation counts a valid cut in the rematch's first round: round 1 or any replay of it, or the final when the rematch starts there (N = 1); the denominator is everyone eliminated in the previous game, connected or not.** If nobody cut the rematch's round 1, the replay is the first round anyone actually played; counting only the very first round would report 0 although the eliminated viewers came back (found while writing the browser pass). *Superseded: see "Internet test with one invited streamer" below.*
- **The statistics are computed on request from the whole log, newest game first, at `/api/stats`; the page `/stats` renders them with DOM text only.** The log is small (thousands of lines per game at most) and stays the single source of truth.

## Simulation

- **`scripts/sim.ts` starts the real server in the same process on a free port (memory log only) and drives it with socket.io clients, one per viewer plus the Host; `runSimulation` is also what the tests call.** Real sockets and the real server code, no mocks, and no ports or files left behind.
- **Rounds last 3 s in the simulation by default (`--round-ms`) and 0.9 s in the tests; the server's 15 s stays the default everywhere else.** A 1000-viewer game with 15 s rounds would take minutes and prove nothing more.
- **Simulated viewers: aim errors drawn from a normal distribution with a standard deviation of 1 to 19 columns, a miss rate of 0 to 25 %, 15 % of them drop the connection after a confirmed cut in half their rounds, 10 % drop before cutting in 40 % of rounds (both come back with their device token after the round), and 25 % close the tab for good once eliminated. The Host misses 10 % of rounds.** Enough variety to hit ties, draws, saves, missed finals, replayed rounds and both statistics denominators.
- **The simulation checks the server against the rules as it goes: every logged score equals the pixel count of the seeded cake, advancing = min(places, confirmed cuts), places match the plan, the final's winner follows the rules, and a confirmed cut survives its owner's disconnect.** A simulation that only prints could hide a wrong result; these checks fail the run (exit code 1).
- **The three cases of addition 1 are scenarios (`--scenario one-confirms`, `three-confirm`, `nobody-confirms`) with fixed viewers cutting and no random misses or drops.** The message asks for the same cases in the simulation; fixed behaviour makes their outcome exact.
- **The test suite runs N = 1, 2, 3, 7 and 8 and the three scenarios (about 26 s); N = 50 and 1000 are run by hand and recorded in docs/verification.md.** The large sizes take 40 s or more each, too slow for every test run.

## Docker

- **Two stages: the build stage installs everything, runs `npm test` and `npm run build`; the run stage has the production dependencies, `shared/src`, `server/src` and `client/dist` only.** A broken rule or test never reaches an image, and the image carries no dev tooling, tests' fixtures or `docs/`.
- **`node:22-alpine`, the server started with `--experimental-strip-types`.** The same way it runs locally; no compiled copy of the server can drift from the source.
- **Runs as the image's `node` user; the log lives on the `/data` volume (`duncederby-data` in compose).** No root in the container, and the log, the purpose of the test, survives rebuilds and restarts.
- **Health check: `wget` on `/health` (busybox, already in alpine).** No extra packages.
- **`docker-compose.yml`: `pull_policy: build`, the host port from `HOST_PORT` (default 8090), `ROUND_MS` passed through.** The prompt; the image exists only locally, so a pull would fail (the landing repository has the same setting for the same reason).
- **`.dockerignore` leaves out `docs/reference/`, `node_modules`, build output, `.verify` and `data`; checked in the running container (`/app/docs` does not exist) and over HTTP (`/docs/reference/...` is 404).** The prompt.

## Verification

- **The browser pass runs against the Docker container, the delivered artifact, not the dev server.** It also proves the image serves the client, the socket and the statistics.
- **Every phone page is its own headless browser with its own profile.** Each needs its own device token, exactly like separate phones.
- **The palette is checked twice per host frame: every pixel of the canvas (read back with `getImageData`), and every pixel of a screenshot inside the stage.** The first proves what was drawn, the second what the browser actually showed, overlay lines included.
- **The rematch in the browser pass lets nobody cut its first round, so the replay ("Nobody cut · new cake") is exercised end to end; that round runs out its 15 seconds, so the pass takes about a minute.** It is the one path of the second message that only a waiting clock reaches.

## Internet test with one invited streamer (third prompt)

Two milestones: this work reaches the first (deployed and verified through the server port); the
second (a dress rehearsal through the public HTTPS address) is Fredrik's, after the proxy.

### Roles: stage, controls, viewer

- **Three pages per room: `/stage/<CODE>` (the browser source), `/control/<CODE>` (the Host's private controls), `/<CODE>` (the phone, unchanged).** The old `/host/<CODE>` screen is gone; `/host` is now the organizer's page that creates a room. Separate pages are the only way to keep the Host's controls off stream when the stage is captured.
- **The stage URL carries no secret.** It shows only what is on stream anyway (the server never sends it anything hidden), so a leaked stage URL reveals nothing; a secret there would only make the OBS setup harder.
- **The stage takes no input and has no cursor; it fills the browser source at the largest whole-number scale (1280 x 720 is 4x).** The browser source size is the streamer's choice; the profile's integer scaling still applies.
- **The stage never draws the Host's aim, knife or cut line during a round; it says "Host: Cutting", "Cut locked" or "No cut" (after the close).** The prompt: the Host's cut is a state only. "No cut" after the close is the same state (has not cut), not a result.
- **The Host's cut on the control page uses the phone's two steps (drag or click to place, then Confirm) with mouse and touch alike; keyboard: arrows, Enter, Enter.** The prompt asks for a confirm step on touch; one path for both is less code and the same muscle memory. The aiming code moved to `client/src/common/aim-pad.ts`, shared with the phone (behaviour unchanged).
- **The control page shows, in order: the state in one line, the viewer and bot counts, the cut pad (only while a round is open), the one action button, a small copy of the stage (the same renderer at 1x or 2x), then "Links and access" (copy player link, copy stage URL, revoke).** It fits a 360 x 800 phone with the pad at 2x; the copy of the stage is what the Host checks against the stream.
- **Actions: Start and Play again (button and Enter), Reveal and the next round (button and the space bar on desktop).** The space bar never scrolls the control page or presses a focused button; it is the reveal key.
- **After creating a room, `/host` shows three actions in this order: "Copy player link" (the primary button, a "Safe to share" badge), "Open private controls" (a link that opens a new tab), "Copy stage URL for OBS", each with one sentence, plus a warning that capturing a whole display or window broadcasts the controls.** The prompt's order and wording. The links are also shown in read-only fields, because the Clipboard API needs https or localhost and the first milestone is plain http.
- **A device that has opened the controls cannot join its own room as a viewer (`host-device`).** The old rule, now keyed on the device token the control page sends.

### The Host's credential

- **The control secret is 32 random bytes (base64url, 43 characters) from `crypto.randomBytes`, made per room; only its SHA-256 digest is kept, compared with `timingSafeEqual`.** Strong and room-scoped; a secret for another room has another digest.
- **The control page reads the secret from the fragment (`#k=`), removes it from the address bar at once (`history.replaceState`), and sends it in the socket hello; the server answers with a controller session (also 32 random bytes) that the page keeps in `localStorage` under the room code.** Fragments never reach the server in a request; the secret is gone from the address bar before anything is drawn, so a screenshot or a shared screen afterwards does not show it.
- **The link stays valid until revoked; any number of devices can exchange it, up to 16 sessions per room (the oldest is dropped) and 4 open control pages at once.** The prompt wants the Host to reopen the controls on another device; the limits keep a leaked link from piling up sessions.
- **"Revoke this link and make a new one" asks twice (a second press within 5 s), makes a new secret, ends every other session at once (their pages are told and disconnected) and shows the new link in a field with a copy button.** A dialog would need the page's focus; two presses are enough against a slip.
- **Every privileged message (start, reveal, next, play again, revoke, the Host's cut) checks the socket's session against the room at the moment it arrives.** The prompt: not only the page load. A revoked session fails with `revoked` even on a socket that is still open.
- **Secrets and sessions never go into the log; `secret` and `session` joined the forbidden log keys.**

### Hidden information and recovery

- **When a round closes, the rules engine moves on (as before), but every snapshot is built from the game state as of the last reveal (`shown`).** Found while writing the hidden-information test: the previous server sent `hostSaves`, `remaining` and every viewer's new status (out, challenger) at the close, before the reveal. Now nothing about the result, the Host's included, leaves the server before the Host reveals it.
- **Reveal and next name the round they mean (`{ game, played }`); a repeat of either for a round already handled answers `{ ok: true, already: true }` and changes nothing; Play again names the game.** A control page that lost its acknowledgement while sleeping can press again without skipping the next reveal. The 800 ms cooldown after a phase change stays.
- **The stage plays a reveal from the moment the server showed it: snapshots carry `revealAgeMs`.** A stage that reloads during the privilege sequence continues it; one that loads afterwards shows it settled. Nothing plays twice.

### The phone's clock

- **Zero on every clock is the server's deadline (`openedAt + 15 s`); a phone counts down from the snapshot's `endsInMs` minus half the measured round trip (at most 400 ms), so its visible zero falls on the server's.** The round trip is measured on the hello and on every cut acknowledgement.
- **The server accepts a confirmation that arrives within 500 ms after zero (at 500 ms exactly, still), refuses anything later with `too-late`, and closes the round 1 ms after the allowance.** The prompt's boundary, tested on both sides; the deadline check does not depend on the closing timer.
- **The start cue: for 1.5 s after a round reaches a phone that plays it, the headline "Cut now" sits on a bright primary band across the top, and the phone vibrates for 120 ms where the browser allows it.** Unmistakable without sound (no sound in this prototype). A phone that gets the round with less than a second left gets no cue.
- **The countdown: the bar empties and the seconds stand next to it at 1x; at the visible zero the phone shows "Time is up", hides Confirm and stops aiming.** The headline stays the largest text. A cut already sending keeps "Sending your cut".

### Who is in a game

- **Enrolled players: viewers connected at the start or Play again, plus viewers who disconnected less than 2 minutes earlier (unchanged); stage and control pages are never players (they are not in the room's player list at all, the Host aside).**
- **A round ends early only when the Host has confirmed and every enrolled player in the round who is connected right now has confirmed; the check runs on every cut and on every disconnect.** A player who drops is never waited for, and is missed if no confirmed cut exists at the close. With nobody connected, the Host's cut alone ends the round, which follows the rule as written.
- **Absent: an enrolled viewer who was never connected while the game ran (not at its start, no connection event in a running phase, no cut). The server logs `game_ended` with the absent list; the statistics compute the same from the events, so unfinished games work too.**
- **Every `round_closed` logs `durationMs` (open to close) and whether it closed early; at the final's opening `elimination_to_final` logs, per eliminated viewer, the time since the reveal that put them out.** Elimination is the reveal (when the viewer learns it), not the close.

### Access and limits

- **`POST /api/rooms` with `{ organizerToken, mode }` in a JSON body, typed into a password field on `/host` and never stored; `ORGANIZER_TOKEN` unset refuses creation (403).** Never in a URL. The page clears the field after creating.
- **Tokens shorter than 16 characters stop the server at start, with the reason and never the value.** A short token is guessable; the generated ones are 43 characters.
- **Wrong organizer or admin tokens are counted for all clients together: 10 per minute, then every attempt waits (429).** No IP addresses are kept (the prompt), so the limit cannot be per client. With long random tokens guessing is hopeless anyway; the limit only stops hammering, at the cost that someone hammering also delays the organizer for a minute.
- **Rehearsal or Measured is chosen at creation, logged in `room_created` and `game_started`; `/api/stats` leaves rehearsal games out unless `?rehearsal=1`, and the page has a "Show rehearsal games" switch.** A query flag is not a secret.
- **Rooms expire after 6 hours without activity: any accepted message, connection or disconnection counts; a stage left open is not activity. Their clients are told (`no-room`) and disconnected.** The prompt's rule; a stage source left on overnight must not keep a room alive forever.
- **Limits, documented in the README: 100 rooms, 5001 players per room, 4 stage pages and 4 control pages per room, 16 controller sessions, 10 messages per second per connection (burst 20), 4 KB per message, 2 KB form bodies, 1 KB room creation bodies.** The old per-connection room creation limit is gone: creation is HTTP now and needs the token.
- **The statistics need `ADMIN_TOKEN`: `/stats` serves a sign-in form (401) until a form post to `/stats/login` sets an HttpOnly, SameSite=Strict session cookie (12 hours; Secure when PUBLIC_URL is set); `/api/stats` and `/api/log` accept that cookie or `Authorization: Bearer <token>`. Unset, everything is denied. Page files are never served by name (`/stats.html` is 404).** The page itself is protected, not only its data; the cookie makes the log a plain download link; the header serves scripts and tests. There is no live feed.

### Statistics

- **"Still connected at the final": eliminated enrolled viewers connected when the final opens, out of eliminated enrolled viewers who were not absent; "Rematch participation": viewers eliminated in this game with an acknowledged cut in the next game's opening round (replays count once), out of viewers eliminated in this game who were not absent. Both show both counts; N/A when the denominator is zero or there was no rematch.** The prompt's definitions. The server now logs the ids at the final's opening so absent viewers can be taken out.
- **Both are shown under the heading "Connection measures", with one sentence saying they count connections and cuts, not whether anyone watched or cared.**
- **Shown per game: N, absent, test bots, round durations (with "everyone cut" for early closes), and the time from elimination to the final as median, range and count.** The raw values stay in the log.

### Public address and the proxy

- **`PUBLIC_URL` must be an https origin (no path, query or fragment) or empty; anything else stops the server at start. When set, every address shown (the join address on the stage, the three links on `/host`, the links on the control page) is built from it; when empty, from the page's own address. Fastify's `trustProxy` is off and no forwarded header is read.**
- **Socket.io on `/socket.io/`, long polling first with an upgrade to WebSocket (the client's default order; the server allows both).** A proxy that does not pass the upgrade leaves a working, slower connection instead of none. The earlier `['websocket', 'polling']` would have failed outright behind such a proxy (socket.io 4.8 does not fall back without `tryAllTransports`).
- **Heartbeat: ping every 10 s, 10 s timeout (unchanged). A proxy must keep an idle connection open for more than 20 s; 60 s is recommended.** See the README.

### Rehearsal bots (fourth message)

- **`npm run rehearse` is `scripts/rehearse.ts` over `scripts/bots.ts`, which uses the simulation's socket clients (`scripts/lib/clients.ts`).** One client code for the simulation, the bots, the tests and the browser pass.
- **A bot says so in its hello (`bot: true`); the server refuses it in a Measured room (`measured-room`), marks it in `viewer_joined` and `game_started.bots`, and counts bots for the stage and the controls ("7 test bots", "8 viewers · 7 test bots").** The command checks nothing itself: the first bot's refusal is the answer, and the message says why and what to do.
- **With `--viewers 8` in the mixed scenario, seven bots join at once and the eighth is the late joiner.** The number is the bots in all; the late one is part of the scenario.
- **Skills spread evenly from 0.3 to 15 columns (the standard deviation of the aim) and waits from 10 % to 75 % of the bot's own clock, both in a seeded order; device tokens are random per run.** Different from each other and repeatable with `--seed`, while a second run in the same room does not take over the first run's players.
- **The dropper is the bot with the poorest aim, and it leaves right after its first confirmed cut; the leaver is the first other bot that sees itself out in the first game, and it leaves at once, before the Host can open the final; in the rematch's opening round every second eliminated bot (by number) still connected skips the cut; from the third game on every connected bot cuts.** Each part of the scenario happens exactly once and early, whatever the Host does.
- **The expected numbers come from what the bots saw: who was enrolled (got a snapshot of the game), who was told "out", who was connected when the first bot saw the final open, who had a cut acknowledged in the rematch's opening round. The away dropper counts as eliminated unless no bot is the Challenger and no real viewer is in the game.** A bot never sees anything a viewer does not. When real viewers played (the game's N minus the server's bot count), the command says the page counts them too.
- **The command prints the expected numbers after each finished game, again when the rematch's opening round makes rematch participation known, and once more when it stops.**

### Found and decided during verification

- **The final's reason ("Exact tie · the Host was saved before") moved from under the cake to the caption band across the bottom, drawn in front of the figures; the privilege note uses the same band.** In the browser pass the old position put the reason behind the Host and the Judge ("act tie · the Host was saved fore"). One band for both lines keeps the stage consistent.
- **The privilege stamp sits between the figures at rows 124 to 160; the cut lines stop above it once it shows.** The device-resolution lines are drawn after the frame, so they crossed the stamp and the first version of the note.
- **The phone vibrates only once the page has had a tap (`navigator.userActivation.hasBeenActive`).** Asking earlier logs an intervention error in Chrome and Edge, and does nothing anyway.
- **`npm run rehearse` recognizes bare values by their shape (a room code, an address, a scenario word, one number for the bots) when no flag names arrive.** PowerShell drops the `--` before npm, and npm 10 then keeps `--room` and friends for itself and passes only the values; the documented command must work in the shell Fredrik uses. With several numbers the command says how to quote the separator. `verify:rehearse` takes the plain word `pages` for the same reason.
- **The browser acceptance pass uses eight phone pages in eight browser profiles (plus a ninth for the late joiner), not three phones and five sockets.** "Eight isolated viewers" whose phones must show the right message; eleven headless browsers fit this workstation.
- **The pass picks round 2's cuts so the Host's split looks the same as the last viewer in's (exact margins), and lets the Host miss round 3.** All three forms of the privilege reveal then appear in one game, whatever the cakes.
- **The statistics with known answers are checked with the rehearsal bots (mixed scenario) and a scripted Host, on the real page, by numerator and denominator (`data-count`, `data-of`).** The bots' scenario is the prompt's (a viewer leaving after a confirmed cut, a late joiner, a leaver before the final, a rematch where some cut again and some only stay), and the bots know exactly who did what.
- **The secondary hidden-information check hashes the stage canvas in two in-process servers with the same seeded randomness; the open-round checkpoint masks the clock's digits.** The two runs share no clock, everything else on the stage must be identical.

## One foundation for many mini-games (fifth prompt)

Sources read for this work: the lab repository (`duncederby-lab`) at commit
**3254018f97eca058e115388db8805d520ab27a85** ("Browser scripts redact what they print; deployed
checks recorded"), the source of The Judge's Rule and Think Like Everyone Else; the landing
repository at c7fb212 for the graphic profile (no profile change was needed: its changes since the
copy concern the landing page). Neither repository was changed.

### Item 1: Half Baked on the game contract

The contract as Half Baked alone required it (shared/src/game/contract.ts for the server half,
client/src/kit/contract.ts for the browser half):

- **Facts** (`games/<id>/game.ts`, imported by every entry point): id, title, a one-line
  instruction, modes, room formats, the smallest number of valid entries for a room result, the
  round length.
- **Server** (`server.ts`, `defineGame`): `task(seed)`; `publicTask`; `submission(task, input)`
  checks the one locked submission (throws `PlayerError` to refuse); `resolve(task, subs)` gives
  every participant an outcome, an entry `{ rank, measure }` or null for "No entry"; `lockedView`
  (what the owner sees before the reveal, never the outcome); `entryView` (the reveal's view of an
  entry); `show` (the game's picture of the whole round); `logEntry` (plain log fields); `steps`
  for solo.
- **Browser** (`client.ts`, `defineClient`): `mountInput` (the phone input, also on the Host's pad
  and in solo), `phonePicture` and `stagePicture` (the result on the phone, the stage during play and
  at the reveal), overlays for lines at device resolution, the entry as text in three forms
  (`entryText`, `entryShort`, `entryLines`), `compare` (two entries side by side for the privilege
  reveal), `feedback` (solo), and eight words a format needs ("Nobody cut · new cake", "cuts", "Cut
  locked", "Closer to 50/50" ...).
- **Bot** (`bot.ts`): `submission({ task, seed, skill })` from the public task only, the same seed
  giving the same choice; `describe(entry)` for the rehearsal log.

Decisions:

- **An outcome's rank need not be dense: lower is better, equal is a tie.** Half Baked's rank is the
  deviation in pixels and its measure the exact share, so the Elimination rules (`advanceGame`,
  ranking, privilege, the final) rank generic entries and decide exactly as before; the rules'
  tests changed only their helper that builds a cut.
- **The game resolves every participant together, the Stream Host included.** The privilege save
  and the final compare the Host with viewers, so they need one scale; games whose outcome depends
  on the others (Think Like Everyone Else) need it too.
- **`lockedView` and `entryView` are separate.** Found by the hidden-information test: the owner's
  view of their own locked cut carried its pixel counts before the reveal, which the old protocol
  never sent ("Scores come with the reveal").
- **The protocol's `cut` became `submit { played, submission }`; snapshots carry the game id, the
  seed and the game's task view instead of the cake seed.** The Elimination format keeps its fields
  (`host`, `lastAdvancing`, `best`, `lines`) with the game's entry views in them. The event log keeps
  its names and fields where the statistics read them; the per-entry event is now `entry` (the
  statistics read `cut` and `entry`), and round, entry and final events carry `minigame`.
- **The format keeps the replay rule: fewer valid viewer entries than the game needs (Half Baked:
  none) replays the round on a new task, nobody out, after the Host presses on.** The Stream rules
  are unchanged; "never replay automatically" holds (the Host presses).
- **Games are found by folder: the server imports `games/*/server.ts` at start (a broken game stops
  the server with its problems), the client build globs `games/*/client.ts` as lazy chunks.** A
  removed folder removes the game; nothing lists games by name.
- **A Vite plugin fails the build if a game's `server.ts` or any `*.server.ts` file reaches the
  bundle**, and the boundary test (`scripts/boundary.test.ts`) checks that no foundation runtime
  file names a game (id, title or path), that games never import each other, and that a game's
  browser part never reaches its server part. Foundation comments use neutral examples for that.
- **Games import the foundation by relative paths** (`../../client/src/...`,
  `@duncederby/shared/...`); `games/tsconfig.json` type-checks them with the DOM (their browser
  parts need it) and `npm run typecheck` includes it.
- **The rehearsal bots ask the round's game for each entry (`scripts/lib/game-bots.ts` loads
  `games/<id>/bot.ts` by the id in the snapshot).** Skills are 0 to 1 now; Half Baked maps them to
  the old aim spread (0.3 to 15 columns). The scenarios (dropper, late joiner, leaver, rematch) are
  unchanged.
- **`ROUND_MS` overrides every game's round length when set, and is empty by default (compose too);
  each game declares its own.** A fixed 15 000 in compose would have cut every other game's clock.
- **The aim-and-confirm headlines moved with Half Baked** (`games/half-baked/phone-view.ts`); the
  four phone tests and the pad test that checked them moved to its `phone-view.test.ts` with the
  same assertions. The phone's view model returns `input` while the player's round is open and the
  game's input takes the screen (`#input`); the browser pass taps that canvas now.

The three stage fixes from the rehearsal through the public address:

- **The final's two sides use the same lines: the split ("52 / 48"), under it "Off by N px", and
  "Almost 50/50" only as a third line when it applies** (`entryLines`, tested in
  `client/src/stage/render.test.ts`). The phone writes every split the same way in one line ("52 /
  48, off by 208 px"), and the qualifying reveal's Host column shows the split, not "Almost 50/50".
- **Two named cuts closer than four stage pixels are drawn side by side: a one-pixel bar in each
  color, a dark one-pixel gap, the left one labelled above the cake and the right one below it.** The
  side-by-side drawing moves each line by at most two pixels; the labels and the "Off by" figures
  carry the exact story. Unpaired marks are drawn as before. The empty spread baseline is no longer
  drawn in the final (found in the screenshot).
- **The lobby's right column moved up: "N joined" (2x) at row 120, "N test bots" at row 155**, which
  leaves a free row between their visible pixels and keeps the bots line above the floor; a test
  checks the boxes from the font's metrics.

Solo:

- **Solo uses the same game functions as a room, with one participant and no clock.** Opening a
  step creates the attempt; locking the submission finishes it and returns the result: the entry,
  the game's picture with its own feedback (Half Baked: your cut and the best possible cut, both as
  "split, off by N px"), and the next step's state.
- **Rolling steps: the first is open; finishing one opens the next on the next calendar date in
  `TIME_ZONE` (default Europe/Stockholm); a practice step opens the next at once; an unfinished step
  can always be resumed** (shared/src/solo.ts, tested with a daylight-saving date).
- **Half Baked's steps are ten cakes from fixed seeds (`solo|1` to `solo|10`), "Cake 1" to "Cake 10".**
- **The anonymous player id is made by the server (128 random bits), kept in the browser's storage
  and sent in an `X-Solo-Player` header; the log gets a one-way digest (`playerKey`), never the id.**
  The id works as a credential, so it must not be readable from the log.
- **Attempts live in `<LOG_DIR>/solo.jsonl` (append-only snapshots, the last line per key wins at
  start); the event log gets `solo_visit` (once per player and date), `solo_started` and
  `solo_finished`.** The statistics will come from the event log alone (item 5).
- **For verification only, `ALLOW_TEST_CLOCK=1` lets the admin move the solo clock by whole days
  (`POST /api/admin/clock` with the admin token); off by default, 404 when off.** The browser pass
  must play solo across three dates; nothing else may move the clock.
- **Solo pages: the home page lists each solo game's steps ("Play", "Resume", "Result", "Opens
  tomorrow"); `/solo/<game>/<step>` mounts the game's input, then shows the result on the phone
  canvas with what comes next.** Long lines on the phone break after a comma, then between words,
  never inside a figure.

### Item 2: The Judge's Rule

How the contract changed for it (Half Baked needed none of this; its parts are optional):

- **A participant's private state and actions.** `start` makes the state, `act(task, state, action,
  ctx)` changes it and may answer privately (`reply`, to the sender only) and log plain fields;
  `privateView` is what the participant sees of their own state (sent to them only, in
  `RoundView.mine` and the control's `mine`). `submission` now gets the state too, and `afterLock`
  gives the state after the lock. Protocol: an `act` message (`{ played, action }`).
- **Entries decided at the close: `closeEntry(task, state)`** for a participant who did not lock
  (a valid entry from their state, or null for "No entry").
- **Timed changes: `checkpoints`** (The Judge's Rule's call at 60 s), scheduled by the room and
  scaled with the round when `ROUND_MS` overrides it; the phones get `checkpointsMs`.
- **A public progress word per participant: `progress(task, state)`**, collected by the room into
  `PublicRound.progress` (counts by word, the first 24 participants with their labels, "locked"
  once locked). The stage shows who is investigating and who has called.
- **`PlayContext { solo }`** tells the game whether it plays in a room or alone.
- **Solo: `resultReady(task, state)`** holds the result (the entry and the game's picture) back
  until the game allows it; the solo view says `finished` separately. Found while porting: the
  foundation-built result would have shown the rule before the reason question.
- **The bot became a player: `play({ task, seed, skill, view(), act() })` resolves with the input to
  lock**, instead of returning one submission. Half Baked's bot only moved to the new form.
- **Browser half:** the input context gives `mine()`, `act()` and `checkpointsMs`; a game may bring
  its own solo result screen (`mountResult`, with `fresh` when it was locked just now); the round
  picture carries `ageMs` (for a reveal in steps) and `progress`; four more phrases in the words
  ("Your cut is in.", "Your last cut", "You missed the cut.", "Missed the cut"); `entryShort`.
- **Generated labels: every viewer gets "Lurker #N" in join order (the Host is "Host").** Stream
  rooms show no free-text names; the labels let an audience follow a player and are never logged.

The game:

- **Ported from the lab at 3254018 with its cards, rules, puzzles (unchanged), analysis, card art,
  result words and tests.** The lab's checks run here (`puzzles.test.ts`, `card-art.test.ts`) and
  its logic cases are ported to the contract's functions (`logic.test.ts`, the same sentences).
- **Solo steps: Practice, Puzzle 1, Puzzle 2, Puzzle 3 (the lab's days 1 to 3).** The practice
  opens Puzzle 1 at once; the rest roll one per calendar date. The share line says "puzzle 2"
  where the lab said "day 2". The solo flow is the lab's: investigate, theory, predict, the reason
  question, then the verdicts and the result, the useful card on request.
- **The theory's words stay in the player's solo attempt (`solo.jsonl`); the event log gets only
  whether it was skipped and its length.** The log carries no free text.
- **Rooms play the three scored puzzles, chosen by the round's seed (seed mod 3); solo step seeds
  are set apart (0x4A520000 and up).** The same seed always gives the same puzzle and card order.
- **In a room there is no theory step; every YES or NO is sent at once (an `answer` action), so it
  counts at the close even without a lock.** "Lock my answers" needs at least one answer in a room
  (all three in solo, as in the lab); after a lock nothing changes.
- **Outcome rank = (3 - correct) x 8 + cards asked (at most 7 cards, so the order is exactly "more
  correct, then fewer cards"); measure = rank / 31 for the earlier-rounds tie-break.** No time ever
  enters it.
- **The reveal counts every entry's answers, the Stream Host's included ("the room"); the focus
  card is the one with the highest smaller count, ties by card order.** On the stage it plays in
  steps: the card and the split (or "The room agreed on every card."), then the Judge's verdict at
  1.5 s, then the rule at 3 s; the card is drawn at 1x so a two-line rule stays above the privilege
  stamp (found in the screenshot).
- **During a round the stage shows the two start cards, each participant's label coloured by
  progress (investigating, called, locked) and the counts.** No card a player asked about, no
  answer.
- **The phone result: the three final cards with the Judge's verdicts and, for the player, "Right",
  "Wrong" or "No answer".**
- **The answer strings in the puzzle file (`answer`, "Striped squares. G YES, H NO, J NO.") are the
  recognisable test answers.** `hidden.test.ts` builds the client and checks that no answer and no
  stated rule is in the bundle (the game's screens are, so the search is meaningful), and plays a
  room over sockets checking that nothing before the reveal holds the rule, a verdict or another
  player's cards, and that the rule appears after it.
- **The bot keeps the rules that fit what it has seen, asks the cards that split them best (0 to 4
  by skill), calls, and answers with the majority of its rules (slipping more at low skill).**
- **Not ported: the lab's own statistics section for this game.** The fifth prompt's statistics are
  the foundation's (item 5); the actions are in the log (`action` events) for a later analysis.

### Item 3: Party, the Points format, playlists, names, Think Like Everyone Else

How the contract changed for it:

- **`entryView(task, sub, all)`: the reveal's view of an entry gets every submission of the round,
  and the room makes the views at the close.** Think Like Everyone Else's entry says how many others
  picked the same picture, which only the whole room knows. Nothing else changed: Points needed no
  game function, only the outcomes every game already gives.

The room:

- **A room has a preset (Stream or Party), a format that follows from it (Elimination or Points), a
  playlist and a names setting.** The names setting never changes the format. `POST /api/rooms`
  takes `preset`, `playlist` and `names` (a single `game` still works); every game must play in
  rooms and in the format, or the room is refused with the game's title in the message.
- **Stream playlists: the qualifying rounds go through the entries before the last, in order (again
  from the first when there are more rounds than entries); a replay plays its round's entry again;
  the final plays the last entry; with one entry every round plays it.** When the rules skip to the
  final because one viewer is left, the final still plays the last entry (tested).
- **Validation at the start: every game is still there, plays in rooms and this format, and the
  roster is at least each game's smallest number of entries** (`roster-too-small`, `no-game`).
- **Points (`shared/src/formats/points.ts`, tested): rank points N - 1 down to 0 for a roster of N,
  tied places share the average, "No entry" 0 and below every valid entry, every round the same
  weight; a round with fewer valid entries than its game needs gives nobody points and the playlist
  moves on.** Halves are kept exactly (totals doubled internally). The end: the winner first (joint
  winners for a shared first place), then the cap on a clear last place only; a shared last place
  is said and nobody is drawn; equal totals, nobody wears the cap.
- **The Points session keeps its own record (roster, totals, the closed round's points) beside a
  plain state that only numbers the rounds**, so the room's phases, the clock, entries, actions,
  checkpoints and the hidden-information rule are the same code for both formats. After the last
  round's reveal the Host's next press shows the final standings (phase `finished`).
- **The organizer plays too from the control page ("Play too" with a name, in the lobby); the
  roster then starts with the organizer.** The control page shows the game's input only when the
  organizer plays. A stage is never a player.
- **The roster is fixed at the start; anyone who joins later watches and plays the next session.**
- **Names: at most 12 characters after control characters, zero-width and direction marks are
  removed and spaces collapsed; duplicates are allowed and numbered in join order ("Anna (2)",
  the playing organizer counted first); rendered as plain text; never logged** (the `name` key was
  already forbidden in the log; a test checks the names are nowhere in it). Party asks for a name
  before anything else on the phone, offering the last name used on that device. Stream rooms keep
  generated labels ("Lurker #4"), names off unless asked for.
- **Events: `points_round` (counted, entries, the game's minimum, places and points by id) and
  `party_result` (winners, cap, shared last place, equal totals, totals by id); ids, never names.**

The Party screens:

- **The TV stage: a left column for the standings (during a round) or the round's places and points
  (at a reveal), and a wider area for the game (210 x 120 instead of the stream stage's 120 x 120).**
  The lobby lists the playlist and who has joined by name. A round that did not count says how many
  entries there were and what the round needs. The end shows the winner first; the cap follows 2 s
  later, on the plain figure with the loser's name over it, or "Shared last place" / "Everyone tied"
  with "Nobody wears the cap". The Judge stands at the right at the end.
- **In a Party reveal of up to 8 entries the game shows each entry (Half Baked: every cut line, the
  round's winners in green), otherwise the crowd's picture, as the stream stage does.**
- **The phone in Points: "+2.5 points", the place in the round and the running total and place;
  "No entry"; "No points this round" with the reason; at the end "You win", "Joint winners", "You
  wear the cap" (the cap at 3x), or who won and what happened to the cap.**
- **`/host`: Stream or Party, a playlist built by adding games in order (removable), and "Ask for
  names" (on for Party unless changed).**

Think Like Everyone Else:

- **Ported from the lab with its 27 pictures and its pixel pen; the three days' sets become three
  sets a room draws from by the round's seed, in an order shuffled by the seed.**
- **Rooms only, Points only, three valid votes needed, 30 s rounds.** An elimination by popularity
  would knock out the original thinkers first; the prompt declares Points only.
- **Outcome: rank = valid votes minus the others who picked the same picture; equal counts tie.**
- **The vote: tap a picture, then "Vote for Mug"; final once confirmed (the lab's two steps).**
- **The reveal: the nine pictures with a bar each as long as its votes and the count; the most
  picked framed.** The phone shows the same grid with counts and the player's pick framed.
- **The bot picks one of the lab's plausible favourites with a chance equal to its skill, otherwise
  any picture; seeded.**

### Out of scope: content shared across days

- **Persistent content shared between players across days (hiding something for others to find
  tomorrow, a drawing passed on, a puzzle one player sets for the next) is out of scope, as the
  prompt says. Noted as a future extension.** It would need storage per game beyond the event log
  and the solo store, moderation of what players leave for each other, and a contract hook for
  content a game keeps between sessions; nothing in the current contract assumes it is absent.

### Item 4: the development loop

The contract did not change in this item. The foundation gained:

- **Server-run test bots (`server/src/room-bots.ts`), Rehearsal rooms only.** "Add test bots" on the
  control page sends `add-bots { count }` (1 to 50 per press); the room adds participants without a
  socket, marked `bot` and `serverRun` in the log, labelled "Bot N" (a name, so the stage tells them
  from people; never logged). Each plays every round it is in with the round's game bot, through
  the room's own `act` and `submit` and seeing only its own private view, as a phone would. Its
  skill and pace come from its number (`shared/src/game/bots.ts`), the pace capped 2 s before the
  game's next checkpoint and 1 s before the deadline. A bot added during a game plays from the next
  one, like any late joiner. Measured rooms refuse them (`measured-room`).
- **A bot's choices depend on the room's bot seed, its number and the round's seed**
  (`botRoundSeed`, shared by the server-run bots and `npm run rehearse`), so the same round gives
  the same choices. A Try room's bot seed is its seed.
- **The Try page (`/try`, behind the admin token, the same sign-in as `/stats`, which now returns
  to the page it was shown on).** Lists every game with its visibility switch. Solo Try runs are in
  memory only (never in the solo store, 200 at most), use the game's task, submission, actions and
  result exactly as solo play, and are logged as `try_started` and `try_finished`, which no
  statistic reads. "Play this round again" starts a new run on the same step or seed.
- **A Try room is a Rehearsal room with a fixed seed (`trial`), names off, one game, and server-run
  bots (3 by default, at least `minEntries - 1`).** The Points format when the game allows it (one
  round, then the standings: the round is the thing to replay), Elimination otherwise. Its first
  round plays the chosen task seed, every session starts from that seed (the same draws, the same
  tasks), and hidden games may be played. "Play this round again" (`try-again`, control credential)
  ends the current session at any moment after the start and starts a new one: every earlier move
  is cleared, the bots choose as before. `room_created` carries `try: true`; Try rooms are left out
  of the statistics as Rehearsal rooms are.
- **Phones and the control's pad recognise a round by session and number, not by number alone.**
  Found while trying a room again: a new session restarts at round 0, and a phone that had locked
  round 0 kept its locked screen. The same would have hit a Party rematch of a one-game playlist.
- **Visibility (`server/src/visibility.ts`): the setting lists the visible games and lives in
  `<LOG_DIR>/visibility.json`, so it survives a redeploy.** The first start without the file writes
  every game it finds; a game added later starts hidden, so a deploy never shows an unfinished game.
  An unreadable file hides everything (with a warning) rather than showing everything. Without a
  data folder (tests) the setting is in memory and every game is visible.
- **What hiding stops, at once: the listings (`/api/games`, the solo list), room creation with the
  game, a new session in an existing room (Start and Play again are refused with `game-hidden`), and
  opening a new solo step.** What it keeps: a session already running finishes (its later playlist
  entries included), a solo step already started can be finished (its "next step" is not offered),
  the history, and the Try page. A rematch is a new session, so it is refused.
- **Deleting a game's folder needs a restart (the games are read at start); the history stays
  readable** because the statistics read the log, which names games by id, and never need the
  game's code. A test plays a game, removes it from the server's games and reads its history.
- **Party labels on the stage keep their number when they are shortened ("Lur. #4", "Anna. (2)").**
  Found in the Try room: the round list cut "Lurker #4" to "Lurker ."; a duplicate's visible number
  must never be cut. The label also gets exactly the width the points leave.
- **`npm run new-game <id> [--title ...]` copies `scripts/new-game/template/` into `games/<id>/` and
  writes nothing else.** The template is a complete small game (a hidden number from 1 to 9, closest
  guess wins; solo steps, both formats, a bot, five tests) so the scaffold works before it is
  changed, and it shows the answer key staying in `server.ts`. Its CSS classes use the prefix
  `g-<id>`. The id is the folder name: lower case letters, digits and dashes. A title has no quotes
  or backslashes (it goes into source as it is).
- **The scaffold's test copies the working tree (tracked and new files, as git lists them) into a
  git-ignored `.tmp/` folder inside the repository, so the copy finds the packages in the
  repository's `node_modules` without links;** then it runs the command, compares every file's
  digest before and after, type checks, lints, runs the new game's tests, builds the client, and
  plays the game solo and in a Party room with three server-run bots on a server started from the
  copy. About 7 s.
- **`npm run rehearse` learned the Points format** (each round's place and points per bot, the final
  standings, `--games N` counts finished Party sessions) and the scripts' room creation takes a
  preset and a playlist; its bots use the same delay rule as the server-run bots.

### Item 5: statistics and verification

- **A session is one run of a room's playlist (the log's `game`), and the session statistics keep
  every earlier definition.** The final or the final standings, "Still connected", "Play again" and
  "Rematch participation" are the session's, whatever games the playlist mixes.
- **Points sessions get the same two connection measures, defined where nobody is eliminated:**
  "Still connected at the final standings" (enrolled viewers connected when the standings are shown,
  out of those not absent; `party_result.connectedIds` logs who, by id) and "Rematch participation"
  (enrolled viewers who enter the rematch's first round, out of those not absent). The result is
  counts and flags only (how many winners, cap on a clear last place, shared last, everyone tied),
  so names never reach the statistics either.
- **Round statistics per mini-game are separate and add up every round the mini-game was played in,
  across sessions:** rounds, sessions, viewers in rounds, connected or entered, entries and their
  share, the median time to an entry (viewers' own entries; at-close entries count at the close),
  rounds closed early, the median round length, Elimination replays, Points rounds without points.
  They follow the session filter: a round of a Rehearsal session is left out with its session.
- **The organizer's own entries (Party, playing too) are left out of the viewers' numbers,** as the
  Host's always were: the measures are about viewers.
- **The solo funnel counts distinct players per step: started, finished; and among those who
  finished step N, separately: came back on a later date (any solo event of theirs on a later
  calendar date, a visit to the list included), started N+1, finished N+1.** Dates are the ones the
  server logged in TIME_ZONE. The last step's "next" columns read "N/A (last step)" while the game
  is on the server; a removed game shows its numbers without that note.
- **Left out by default: Rehearsal rooms (so every test bot and every Try room); solo Try runs are
  never counted (their own event types).** "Show rehearsal games" brings back the rooms; there is no
  switch for solo Try runs, which have no player and no date.
- **A removed game's history shows by id:** titles come from the games on the server; the log keeps
  ids only.
- **`npm run verify:games` is the browser pass of this work,** separate from `verify:browser` (which
  stays the acceptance pass of the Stream flow). Its folder-removal part runs only against a local
  server and only with `--data`, the server's data folder, which it copies and never changes; it
  builds and starts a copy without the game under `.tmp/` and stops it by its own handle.

### Item 6: the commit on /health and `npm run deploy`

- **`/health` reports `commit`, read once at start: `build.json` (written by the image build), else
  the repository's `.git` (local runs), else "unknown".** The image build reads HEAD and the refs
  as plain files (no git program in the image): `.dockerignore` keeps `.git` out except `HEAD`,
  `refs` and `packed-refs`, which is all it takes and no history. A `BUILD_COMMIT` build argument
  (compose passes it through, empty by default) covers a build context without `.git`.
- **The image build still runs every test, the scaffold test included; without git in the image
  that test lists the files by walking the tree with the same exclusions.** Found by building the
  image locally before deploying.
- **`npm run deploy` finds the stack by this repository's git URL, not by a name or an id,** so
  nothing about the server needs to be in the repository, and a stack of another repository (the
  lab's, the landing page's) can never match. Exactly one match or it stops. *Superseded: see "Two
  environments: dev and play" below.*
- **It never changes the stack's settings: every environment variable goes back exactly as it was
  (compared again afterwards), automatic updates must be off before and after, and the reference
  must be main.** A non-empty `ROUND_MS` on the stack stops it, because that variable now overrides
  every game's round length (The Judge's Rule's 80 s would shrink); the stack had none.
- **One variable is added and kept current by the deploy: `BUILD_COMMIT`, the commit it deploys.**
  Found on the first deploy: the new container answered `commit: unknown`. The same image built
  locally from a fresh shallow clone (BuildKit and the classic builder alike) read the commit from
  `.git`, so Portainer's own checkout of the repository has no `.git` folder. The build argument is
  the only way left to tell the image its commit without changing the stack in any other way; the
  `.git` route stays for local and other builds.
- **Credentials only from the Windows user environment, read through PowerShell's
  `[Environment]::GetEnvironmentVariable(name, 'User')`** (the shell's own environment may predate
  them); on other systems the process environment. Every message is masked against the token, the
  Portainer address, the endpoint's host, the stack's name and its environment values.
- **The health check goes to the server's port on the endpoint's host (the Portainer address's host
  when the endpoint is the local socket) with the stack's `HOST_PORT`, then to `PUBLIC_URL`.** A
  redeploy request that outlives the client's patience is not a failure: `/health` decides.
- **`npm run verify:games -- <base> --only B,D` is the check through the server port:** a Stream
  game with eight server-run bots and a Try run of every game (Half Baked and The Judge's Rule solo,
  Think Like Everyone Else in a Try room with three bots), all in Rehearsal or Try rooms, so the
  deployment's statistics and visibility setting are left alone.
- **`PUBLIC_URL` stays as found: in the stack's environment, but empty.** The brief expected it to
  be set. Setting it means choosing the public address and the proxy in front of it, and that is
  not the deploy's decision. The deploy keeps every variable as it was, so the public address was
  not checked (docs/verification.md).

## Polish round 1: the Party TV stage for Half Baked

Scope: the public Party TV page (`/stage/<CODE>`, Party preset, Points format) while it shows a
Half Baked round or reveal. Phones, the controls and their stage copy, Stream, solo, Try, the
landing page and the other games are unchanged.

### A1: the playing organizer in Points

- **Traced, not changed.** `start()` puts the organizer first in the roster when playing too; the
  round's `hostPlays` follows the roster; the close resolves every roster submission, the
  organizer's included; `showOf` passes `host: null` to the game's `show` in Points (only Stream
  passes the Host's id), so Half Baked's spread counts the organizer's cut like any other;
  `roundPoints`, the reveal rows and `standings` all run over the roster. The regression test
  (`server/src/party.test.ts`, "a playing organizer in Points") asserts the spread's bins, the
  rows, places, points and standings with the organizer and two others, and that an organizer who
  does not play is in none of them (a cut is refused with `not-playing`).

### A2: the baseline and the public phases

- **Baseline:** `scripts/party-tv.ts` (an in-process server with seeded randomness, real sockets,
  synthetic names, one headless stage per viewport) captured today's pixel stage at 1920 x 1080,
  1366 x 768 and 1280 x 720, device pixel ratio 1, eight named players (one duplicate name), three
  Half Baked rounds, at every public phase, into `.captures/party-tv/baseline/` (git-ignored; the older passes clear `.verify/`). The
  three fixture cakes are 88 x 82, 107 x 76 and 89 x 77 cells: 6 CSS px per cell at 1920 x 1080
  and 4 at the other two (the stage's whole-number scale).
- **The public phases a Party TV sees:** `lobby`; `round-open` (the clock runs; a participant's
  lock only raises the public lock count, `lockedCount` in the snapshot and in `progress`);
  `round-closed` (everyone locked or the clock ran out; nothing about the result is public);
  `revealed` (only after the organizer presses Reveal: the round's rows, places, points, the
  game's `show`, the standings and `revealAgeMs`); the next `round-open`; and after the last
  round's reveal and one more press, `finished` (the standings and the end label). The instruction
  and the standings are presentation inside these phases; no timed intro is added to a running
  round. Every field the new design uses exists already: the round number and the number of rounds
  (`round.number`, `points.rounds`), the public lock count, the rows, the show's best boundary
  (`optimum`) and spread, the standings and the end label.

### A3: the direction

- **Full color and device resolution are allowed for this opt-in presentation only** (CLAUDE.md,
  "Hard rules"). The 320 x 180 logical stage, the palette roles and the pixel renderer stay and
  are the fallback. A game opts in with an optional `studio` hook on its browser part; no game has
  to implement it, and a new game builds and plays with no generated art, no new pose and no
  change to the shared studio. Props belong to their game (Half Baked's golden scale is its own;
  it is not used in this round). The painted character is the Presenter in code; in Stream the
  Host is a real person and never painted. Reactions follow only what has been released to the
  TV. Generation is offline and never needed by a build, a test or a game.

### A4: the art

- **`scripts/import-studio-art.ts <folder>` makes the derivatives; the folder is an argument and is
  written nowhere.** Scaling and encoding run in the headless browser the repository already drives
  (`createImageBitmap` at high quality, then the canvas's WebP encoder); each file is decoded again
  and checked for size and alpha. SHA-256 of every master, crop, sizes and bytes are in
  `client/src/studio/art/manifest.json`.
- **WebP only: there is no AVIF encoder here.** The browser's canvas cannot write AVIF (it answers
  with PNG) and the repository has no image package; installing one was ruled out. WebP meets the
  byte target without it.
- **Nine pictures, 635,830 bytes, at the sizes of the 1920 x 1080 shot:** studio 1438 x 809 (the
  crop at the master's own resolution; the screen enlarges it 1.34 times, the file never is),
  foreground 1920 x 640, Presenter 560, Judge 640 (two expressions each, same square and scale),
  gavel at the Judge's scale so its grip stays in his hand, cap 160 x 240, logo 470 x 296. The
  defeated Presenter is not imported.

### A5: loading and the look

- **The hook is a function that loads a chunk (`GameClient.studio?()`),** so a phone, the controls,
  solo, Stream and Try never download the painted code either, let alone the art. Only the stage
  page calls it, only in the Points format, only when the playlist holds a game that opts in.
- **The art is one fixed set, asked for at once** (the cap and both expressions included), so no
  request can say anything about a result. It loads when the TV knows its playlist, usually in the
  lobby; whether a scene is painted is decided by the game the round or the reveal belongs to.
- **The painted picture uses the stage's own canvas at the stage's own whole-number scale,** so the
  bounds are the same before, during and after loading, and nothing can jump. The margin around
  it turns dark.
- **A look is settled per scene (one phase of one round, `client/src/studio/look.ts`) and kept
  through it.** Art that arrives late changes the look at once only in the lobby and in a closed
  round; a running round keeps the pixel stage to its end, and a reveal until its sequence is over
  (B11).
- **Any failure leaves the pixel stage:** a picture that does not load or decode, a chunk that does
  not arrive, or an error while painting (caught; pixels take over in the same frame, for good).

### A6 and A7: the shot and the light

- **A 1920 x 1080 design space drawn at device resolution.** The studio crop is 1438 of 1942 columns
  centred on the board; the figures and the foreground are placed on their own. The Judge stands lower
  than the Presenter, so the names have the board down to his gavel; the camera hides the
  Presenter's lower edge.
- **The viewfinder's feed is drawn between the figures and the foreground:** the same picture as the
  large Presenter, scaled so his face fills the screen and clipped to the aperture.
- **Light per phase, switched at phase boundaries, never faded and never moving:** warm in the
  lobby and at the end; during play the room around the board and the figures are dimmed and the
  board is not; darker still when the round is closed. The camera's lamp and screen keep their light.
- **"ROUND 3 OF 7" in chalk over the right column,** from `round.number` and `points.rounds`.

### A8: play, and the result in A

- **One cell of the cake is exactly as large as one pixel of the pixel stage,** so the edible box is the
  same size as before at every viewport (a test holds it to "at least"). A larger cell would not
  leave the board room for eight names.
- **The cake keeps one place from the opening of a round to the end of its reveal,** left of the
  middle of the board; the right column holds the round, the clock, the instruction and the public
  lock count during play, and the names and points at the reveal. The standings no longer stand
  beside a running round; they follow every reveal instead.
- **Closed is its own state:** no clock, "Cuts are in", the count, a darker room, no motion.

### A9: the cake

- **One transform (`painted-geometry.ts`): whole device pixels per cell and a whole-pixel origin,**
  used by the edible shape, the clipping, the cuts and the best line. A column boundary is always a
  pixel edge, so no line ever divides a drawn cell.
- **Pale pink frosting** (the brief allowed cream or pink): the players' lines are cream and the best
  line gold, and both read better on pink. Rosettes of cream follow the outline five cells in; up
  to four strawberries lie further in. Both are placed from the mask and the seed with their own
  random sequence, only where they fit whole, and never in relation to the best cut.
- **The silhouette keeps its steps.** The rounded look of the edge is an inner shade, clipped to the
  cells; the dark outline lies inside the edge cells.
- **The plate is an oval of its own proportions,** the smallest that holds the cake within the
  board's left part; cool porcelain with a blue ring, and a soft blue shadow.

### A10: how it is checked

- `games/half-baked/painted.test.ts` counts the drawn cells on both sides of every legal boundary,
  without the prefix sums, for seven cakes (one with one-cell spikes) at three viewports and two
  pixel ratios. `npm run verify:painted` counts the rendered pixels of the decorated cake in a real
  browser. `npm run verify:hidden` has a Party TV case that compares whole screenshots, text,
  markup, accessibility tree and requests. `npm run verify:party-tv` checks which pages ask for
  painted files, the fallbacks, and the bytes.

### B11: the reveal in time

- **Every frame is drawn from the reveal's age and nothing else** (`games/half-baked/painted-timeline.ts`,
  pure). There are no timers and no started animation, so a repeated snapshot cannot restart it and
  Next, the end, another room or another game leave nothing to cancel: the next scene is simply
  another picture.
- **The age is the server's `revealAgeMs` plus this page's monotonic time**
  (`client/src/stage/reveal-clock.ts`), kept per session, round and phase. A snapshot of the same
  reveal can only move the age forwards. The pixel stage uses the same clock.
- **After a lost connection the sequence is where it should be; a tab that comes back draws the
  present moment at once.** (The rest of this point is replaced by round 1b, item 9.) A page that is loaded again in the middle of a reveal shows the complete
  pixel result (a look never changes while something is being told), and the painted standings once the
  reveal is 6 s old. This reads the two rules of the brief together: no switch during a reveal, and
  settled standings when the sequence is over.
- **Reduced motion has the same beats as plain cuts:** no glow on the best line, no turn of the gavel.
- **During play the painted stage is drawn once a second,** when the clock's digit changes, and when a
  snapshot or a lock arrives; nothing else on it moves.

### B12: what the reveal shows

*The keys, the exact pixel figures and the list are replaced by round 1b (items 5 to 8 and 10).*

- **A cut is told by its column boundary.** Players at the same boundary share one line with "×2"
  from the first moment, and their names together. Two lines that share a place (the same deviation
  on either side of the best cut) have the keys "2a" and "2b".
- **The key to a line is the server's place.** With more than four players, or when the names would be
  smaller than a TV allows, lines carry keys and the names stand in the rail; with up to four, the
  lines carry the names and the rail comes with the verdict. Labels move apart when lines are close
  and a leader joins each to its line; the lines never move.
- **"Best cut" has as many decimals as it takes to show that it is not even** ("49.9 / 50.1");
  "Exact half" only for equal pixel counts. The verdict is explained with the exact figures ("Off by
  77 px · next best off by 247 px"), never with rounded percentages.
- **A room of more than nine rows shows the first ones and "+n more",** as the pixel stage does; every
  cut is still on the cake, and only places with a row get a beat.
- **The screen reader hears each beat when it is on the board,** the full result at the verdict, then
  the standings.

### B13: the beats

*The beats up to the verdict still hold. Nothing follows the verdict any more: round 1b, item 6.*

- As the brief sets them: cuts 0 ms, best cut 800, names from 1600 in at most three batches 500 ms
  apart from the back, the two best places together, the verdict 600 ms later with the gavel, the
  points and "THE VERDICT", and the standings 1500 ms after that. With eight places: 3100, 3700 and
  5200 ms.
- **Rounds without a race (all tied, one valid cut, nobody) show their result at once and the
  standings after 3 s.** The brief sets no time here; three seconds is enough to read one result.
  They have no nervous face, no gavel and no "THE VERDICT". Nobody cutting uses today's words.

### B14: the figures

*The eyebrow now comes with the verdict and the Judge no longer speaks: round 1b, item 6.*

- **Nervous from 0 to 1600 ms of a race, by the clock alone.** The eyebrow needs the comparison on the
  board and a released cut strictly worse than 80/20, from the exact counts.
- **At most one line at a time, chosen by the cake's seed, with silence in the pool.** The Presenter
  speaks in the unnamed pause and claims nothing about the cuts; the Judge speaks under the
  standings, where there is time to read him. Both use the stage floor, never the board.

### B15: phones, and a TV that tells it first

- **Nothing about phones or controls changed.** The server releases a result to every surface at
  once, so a phone shows "+4 points, 1st" and a playing organizer's controls list every place while
  the TV still has unnamed cuts (captured at 350 ms). Anyone who looks down knows before the TV says.
- **The smallest follow-up that gives a true TV-first reveal is on the server, not a delay in the
  phones' code:** in a Points room, Reveal releases to stages at once and to phones and controls after
  the sequence (`revealMs` from the game's server part, 5200 ms at most for Half Baked). Until then
  their snapshots are those of the closed round plus one public word ("Look at the TV"), with no
  result in them, so there is nothing to read in the network panel either.
  - Late joins and refreshes: the same rule by the server's clock, whoever asks and whenever.
  - No TV connected when Reveal is pressed: everyone gets the result at once, as today. A TV that
    disappears during the sequence changes nothing; the time is already running.
  - Two TVs: both count from the same `revealAgeMs`; the release to phones does not wait for either.
  - An early Next: releases the result to phones first, then opens the next round; Next is never
    blocked, on the controls either.
  - It needs one timer per room (cancelled by Next and when the room closes), one field in the
    snapshot, and a Party case in `hidden-info.test.ts` that reads every message before the release.

## Two environments: dev and play

`dev.duncederby.com` is where changes are tested, with server-run bots, and follows main.
`play.duncederby.com` is the product and moves only when told to. Both are built from this one
repository, as two Portainer stacks: `duncederby-dev` and `duncederby-prototype`.

### APP_ENV

*Since 2026-12-17 developer features depend on it, and an unknown value is play instead of a stopped
server: "Environment guard and Start a party".*

- **One stack variable says which environment a server is: `APP_ENV`, `dev` or `play`; unset means
  play.** A server nobody configured must never call itself a test server. Any other value stops the
  start, like every other wrong setting: a typing error must not quietly turn dev into play.
- **Developer features will later be switched by this variable, and never by looking at the host
  name.** A host name is the proxy's business, arrives in a header anyone can write, and is different
  on the server's own port. Nothing is switched by it yet: test bots, Rehearsal rooms, the Try page
  and the game picker work in both environments.
- **`/health` reports `environment` next to `commit`,** so a deploy can tell that it reached the
  server it meant.
- **The "DEV" marker is one attribute on `<html>`, set by the server, and one rule in the shared
  stylesheet.** Every page is sent from one place in the server, so none can miss it (a test walks
  every page file the client has, signed in and not), and the Content-Security-Policy stays as it is. On
  play the page files are sent untouched. The marker sits in the lower right corner, where no page has
  anything, takes no presses, and is larger on wide screens so that it reads across a room.
- **Dev sends `X-Robots-Tag: noindex, nofollow` with every answer; play does not.** The pages'
  own `noindex` meta tag is older than this and stays in both: play is still not listed by search
  engines until that tag is taken out, which is a decision of its own.
- **Each environment has its own image tag (`duncederby:dev`, `duncederby:play`).** Both stacks build on
  the same Docker host, and with one shared tag the later build would have replaced the image the
  other stack's name points to.

### The two stacks

- **Play keeps the old stack and its name, `duncederby-prototype`.** Portainer uses a stack's name as the
  compose project, which names the container and the log volume; a rename means a new project with
  an empty volume. The name is seen by nobody who plays.
- **Play builds the branch `release`, created at the commit play already ran,** so the change of branch
  deployed nothing. The new branch, `APP_ENV` and `PUBLIC_URL` were saved on the stack without a
  redeploy (the container, its open room and its other variables were compared before and after). They
  take effect with play's first deploy.
- **Dev has its own tokens, volume and image.** Nothing tried on dev can reach play's log or sign in to
  play.

### The commands

- **A stack is found by the repository's git URL and its exact name together, and must then be what it
  should be:** its own branch, automatic updates off, its own `APP_ENV`. Portainer keeps stack names
  unique, the git URL keeps out a stack of another repository with a copied name, and `APP_ENV`
  catches two stacks that were mixed up. The names are in the repository now; host ports, addresses
  and ids are not.
- **The commit for play is the one dev reports at that moment,** not the newest on main: what was tried
  is what is shipped. A commit can be named, but then dev must report the same one.
- **Without `--yes` the command is the preview,** with every reason against it at once. There is no
  question to answer, so it behaves the same in a script and for an agent.
- **npm in PowerShell keeps dashed flags for itself,** so every option also works as a plain word
  (`npm run deploy:play yes`). A `--yes` or `--force` that npm swallowed is never taken as given, only
  pointed out, because npm's own configuration could hold it for good; a swallowed `--dry-run`
  counts, because doing less is always safe.
- **`release` moves before the redeploy, with an ordinary push** that git itself refuses unless it goes
  forward. If the redeploy then fails, play still runs the old commit and the same command finishes
  the job.
- **A rollback does not ask dev.** The brief's "refuses when dev does not report the commit" cannot hold
  there, since dev has moved on; a rollback is also what one needs when dev is broken. It needs the
  commit by name, only goes to a commit `release` has passed, and rewrites the branch only from
  exactly where it was seen (`--force-with-lease`).
- **Open rooms come from `/health`, which already counted them** (`rooms`: a number, nothing about who is
  in them). Rooms are counted until they expire, 6 hours after the last activity, so an abandoned
  room blocks a deploy until then or until `--force`. A play that does not answer counts as unknown,
  and needs `--force` too.
- **Play's check accepts a version that names no environment** (from before `APP_ENV`), as unset means
  play; otherwise a rollback to one could never report success.

## Polish round 1b: the comparison on the Party TV

Fixes to the Half Baked reveal after it had been watched. Rules, scores, ranks, timers, protocol
and payloads are as before; the one change on the server is how a label gets its number (item 3).

### 1 and 2: the data

- **The stage already receives the cumulative standings with a released round** (`points.standings`), in the
  server's order and with its places and displayed totals. They are now handed to the game's optional
  `studio` hook next to the round's rows. Nothing new is sent.
- **Rows and standings share no key but the public label.** They are joined by the exact label, and only
  when that is one to one over both whole lists (`tableOf`). Position, order, rank, cut and the number in a label
  are never used to guess who is who.

### 3: labels

*Since 2026-12-17 the third one below becomes "Anna (3)": the next free number, see "Environment guard and
Start a party".*

- **A label is numbered until no label shown in the room looks the same,** so Anna, Anna and a typed
  "Anna (2)" become "Anna", "Anna (2)" and "Anna (2) (2)". The typed text is kept as it is; taking
  its number apart would give a player a name they did not type.
- **"The same" means as it is displayed:** case, spaces, composed letters and signs without width make no
  difference (`labelKey`).
- **Only the one who gives a name gets a new label.** Before, every name given recomputed everybody's labels
  in join order, so an organizer who chose to play as "Anna" renamed the Anna already there. Now the
  last to come gets the number, and someone's "Anna (2)" stays when the first Anna changes name.
- **Generated labels are unchanged in Stream.** In a room with names, where somebody can type "Lurker #4", a
  generated label gives way in the same manner.

### 4: if labels are ambiguous all the same

- The cake, the marks and the round in words stay; the table is the official standings alone (Overall,
  Player, Total) without the Round column and without winners' marks. The server does not send such
  data any more; a fixture shows the picture.
- **The smallest future key, not added now:** one number per participant and session, the place in the fixed
  roster, as the same field on the round's rows and on the standings. It says nothing the join order on the
  lobby screen does not say, is no credential, and means nothing in another session.

### 5: the names

- **One batch at a time in a fixed place, the right column from the top.** The batch before it is gone when the
  next one comes, so no free rows hint at the places still to come.
- **The order within a batch is that of the lines on the cake, from left to right,** never the order of the
  result; for the two best places this matters most. The words for a screen reader use the same order.
- **A shape ties a name to its line** (disc, square, cross and so on, light blue), above the line and before the
  name, with a short leader where lines are close. No numbers, and none of the verdict's marks or colors.
- Places keep the server's grouping: players who tied on opposite sides of the best cut come together.

### 6: the verdict stands

- **The table has the server's order and places.** The leader's place is a filled field; a winner of the
  round has the closest cut's triangle and green points. They are different in shape, color and column because
  they are often different people.
- **No second screen:** `standingsAtMs` is null and the picture stands until the organizer presses Next.
  "THE VERDICT" stays over it.
- **A new field, `settledAtMs`, says when nothing moves any more.** The stage draws one last frame after it and then
  none: no drawing at all while the verdict stands.
- **More than eight players: seven rows and "+N more"** in the eighth, as on the final scores. All cuts are on
  the cake, and the round in words names the closest and the furthest also when they are not in the rows.
- **The Judge's line and the raised eyebrow.** His line stood over the old standings; the floor now belongs to
  the round in words, so he is silent. The eyebrow reacts to a very bad cut, which is news about an extreme, so
  it comes with the verdict and not with the last names.

### 7: the marks on the cake

- **Pattern and shape first, color second:** the best boundary is a solid gold line with a diamond, the closest cut
  long green dashes with an upward triangle, the furthest red dots with a downward triangle, every other
  cut thin cream dashes, dimmed. The same triangles stand in the words below and in the table.
- **Cream dashes lie on one thin, soft, dark stroke** that runs the whole length, instead of a dark box around
  each dash. Lines get thinner when a neighbour is close, and boundaries one column apart stay two lines.
- **A winner on the best boundary is that one gold line,** marked with both the diamond and the triangle.
- **Tied extremes are all marked.** Because every column of a cake has at least one cell, a place has at most one
  line on each side.
- **No player names on the cake at the verdict.** The words below and the table have them in full; initials would
  be a third way of writing the same people.
- "×2" stands at the foot of a shared line from the first beat to the last.

### 8 and 10: the round in words, in percent

- **One Party formatter** (`games/half-baked/party-split.ts`) for the TV, the players' phones and a playing
  organizer. Stream, solo, Try and the pixel stage keep theirs.
- **The smaller side is rounded and the larger one derived,** so mirrored cuts print mirrored numbers.
- **How many decimals: as many as it takes to tell a printed split from every cut of the round that ranked
  elsewhere,** up to three. On the TV that holds for the best cut, the closest and the furthest together; on a
  phone for the player's own cut. A phone can show "49.6%" where the TV shows "49.62%", but two players
  who compare phones never see equal figures with different places.
- **"Nearly even" and "Closer before rounding"** are for what three decimals cannot show. On cakes of this
  game's size two decimals are always enough, so both are reached only in tests.
- **Missing entries** are named under the result ("No cut · Bo"), up to three by name. In the table they
  have their official "+0", muted.

### 9: a page that comes late

- **This replaces round 1's decision that a reload in the middle of a reveal shows the pixel result first.** A page
  whose first snapshot is an already released round shows a neutral "Loading the stage" in the same place, then
  the settled painted result. It never plays the sequence, and it never shows pixels on the way.
- **The bound is six seconds from the first snapshot.** There was no time limit on loading art before; the only
  existing limit was the rule that let a late page switch to the painted picture when the reveal was six
  seconds old. That rule is gone, and its six seconds are now how long the page waits. A failed file ends the
  wait at once. Either way the pixel stage then has the reveal to its end.
- **The same holds for a page that comes to the final scores,** which would otherwise have stayed on pixels.
- **A page that has not yet heard from the game's code whether it opts in also waits,** since drawing pixels
  first would be the flash this removes. For the other games this shows the loading words for the moment until
  their code is there; before, it was their result without its picture.
- A page that was there before the release plays the reveal as before, also when its art is not ready: then on the
  pixel stage to the end.

### 11: the Party's words

- **"Round 1 of 3" over the input is the format's line, not Half Baked's,** so the other games' phones in a Party room
  say it too. "0 advance" was wrong in all of them, and a rule for one game would not belong in the shared
  phone page.
- **What the controls count:** the live count is of connected phones and never holds the organizer; with an
  organizer who plays it says "7 other players". "This game: 8 players, you included" is the released roster.

### 12: the painting

- The spatula's strokes on the frosting are less than half as strong. The mask, the layout and the seeds are untouched.
- **The black strokes over the Judge's collar belong to the foreground painting** (cheering marks around two raised hands).
  Six small rectangles are left out when the foreground is drawn, on the collar and on his sleeve; none of them touches a
  figure. The file itself is unchanged.

### 13 and 14: how it is checked

- **Fixtures** (`scripts/lib/party-fixtures.ts`) make released rounds of rare shapes from real cakes and the shared
  rules, and the real painted component draws them in a browser (`npm run verify:painted`): the text on the board, the
  words for a screen reader, and the pixels long after the verdict. They are never called socket runs.
- **Socket runs** (`npm run verify:party-tv`) have the beats in time, the minute-long hold, a reload in every beat as a
  sequence of frames, held, late and blocked art, Next pressed several times, and a second match.

### Left for later

- **Phones still show the result before the TV does** (round 1, B15). Nothing here changes that.

## Environment guard and "Start a party"

Written while working unattended overnight, 2026-12-17: where the brief left a choice, the safer one was
taken and is written here. The brief's numbers are in brackets.

### The two small fixes (1, 2)

- **One dark plate under the whole round in words,** not one per line: two plates of different widths
  looked like buttons. The plate also lies under "No cut".
- **A typed number that is free stays as typed; only a name that is taken moves on,** and then without the
  number it was typed with: "Anna (2)" in a room with Anna and Anna (2) becomes Anna (3).

### The guard (3 to 7)

- **`hasDevTools(config)` is the only question any guard asks,** and it is `APP_ENV === 'dev'`. Missing and
  unknown values are play. Before this an unknown value stopped the server; now it starts as play and prints one
  line about it, because the brief says so. The deploy still notices a misspelled dev: `deploy:dev`
  waits for `/health` to say `dev`.
- **On play the developer routes are not registered at all** (404), rather than refused. The room itself refuses
  too: a Rehearsal, Try or raw Party room cannot be constructed without the developer tools, whichever code asks.
- **Page files cannot be reached by name however the path is written.** The old rule looked at one path segment;
  `/./host.html` and friends went on to the static file server, which refused them for its own reasons. It now
  refuses every `.html` by rule, and sixteen addresses are tested on play.
- **Parts of a page that only dev has stand between `<!-- dev:start -->` and `<!-- dev:end -->`** and play's
  server leaves them out, so play's pages do not hold them even hidden. The bundles are one build for both and
  do contain the words; they hold no secret, and this is a public repository.
- **The specimen page moved behind the admin token on dev.** It was open; the brief wants developer tools for an
  authorised user only.
- **`/health` on play lost `uptimeS` and `players`.** The deploy commands read `commit`, `environment` and `rooms`.
- **Play's Stream setup has no game list:** the game is the first visible one that can be played there (Half
  Baked today). The raw picker is a developer's tool by the brief, so a streamer on play can no longer choose The
  Judge's Rule. Nothing else about Stream changed.
- **The visibility editor is gone on play, and with it the only way to show a new game there.** A game added later
  starts hidden on play and stays hidden until `visibility.json` in its data folder is changed by hand. Left
  as it is: it fails closed, and the pack and Stream need only games that are already visible.
- **`npm run dev` starts its server as dev** unless `APP_ENV` says otherwise; plain `npm start` is play.
- **The admin cookie is `__Host-dd_admin` when PUBLIC_URL is set.** The old one had no Domain either, so no sibling
  could read it, but a sibling could have planted one of the same name. Everyone signs in once more.

### Origins (7, 10)

- **Two rules.** No request a browser marks as coming from another origin, a sibling subdomain included, changes
  anything or opens a socket; that holds for every route and every role. Whatever belongs to hosting needs the
  exact `PUBLIC_URL` in `Origin`.
- **The server's own port still works for everything but hosting,** because its pages are the same origin as far as
  a browser knows, and the checks through the port use it. A request that carries a hosting cookie is held to
  the exact rule on every long-polling request and upgrade.
- **A browser sends no `Origin` with its own GET,** so a long-polling GET cannot be required to have one. There
  `Sec-Fetch-Site` counts when the browser sends it, and the host's hello needs its CSRF token in any case.
- **CSRF: the exact Origin, a header no other origin can send, JSON only, and a token.** The token is an HMAC of the
  grant under a key that lives as long as the server process; pages get it from `/api/host` and keep it in
  memory. After a restart the page asks for a new one by itself.

### The grant (10)

- **What the server stores is an HMAC-SHA-256 of the credential under the hosting key, with the environment in
  the message, and an expiry.** That gives three things without storing more: a copy of the file is useless without
  the key; dev's grants mean nothing on play even if both had the same key and the same file; and a new
  `ORGANIZER_TOKEN` ends every grant.
- **Without "Remember this phone" the grant ends after 12 hours** at the latest, and the cookie with the browser's
  session. With it, 30 days from the unlocking, not from the last use.
- **`SameSite=Strict`.** A camera that opens the address starts a visit without the cookie in some browsers; that
  does not matter, because the page asks `/api/host` itself.
- **Wrong hosting keys share one bucket with wrong organizer and admin tokens** (10 a minute for all clients): it is
  the same key, so a second entrance must not double the guesses. The old price stays: someone who hammers makes
  everyone wait a minute. A phone that is remembered does not need the key.
- **On play, hosting is off without PUBLIC_URL.** There would be no https to bind a Secure cookie to. A dev server
  without it, on this machine or a home network, uses a plain cookie with another name (`dd_host`).

### The waiting TV (8, 9)

- **The address is `/tv`, and it is the stage page before it has a room.** The server turns the same connection into
  the room's stage, so nothing is loaded again and full screen survives. The address then becomes
  `/stage/<CODE>`, which needs no credential: that is how a reloaded TV comes back.
- **The code is in the path, `/pair/742619`.** It proves nothing, so it may stand in an address.
- **A phone cannot open a party on a TV that is not connected at that moment.** Otherwise a code from before a reload
  would open a room nobody sees.
- **An old code is remembered for ten minutes:** it answers "expired" instead of "unknown", its digits are not given
  out again, and a retry after a lost answer finds its room.
- **Limits, all clients together, no addresses kept:** 40 screens waiting (those that left give way first), 60 new
  codes and 30 wrong codes a minute. A phone with a grant is not held up by other people's wrong codes. Someone who
  holds 40 connections open can keep others from starting a party; that cannot be told apart without addresses.
- **The home page first kept the brief's en dash in its player count,** because the brief gave the line word for word.
  The next brief changed it to "3 to 8 players"; `scripts/copy.test.ts` now keeps en dashes out of every page and
  runtime file.
- **On a TV of 1800 px or more the way in is drawn at twice the size;** the rest of the home page is as it was.

### The lobby (11, 12)

- **A party is a Party room with seats.** Seats are places in a fixed list, so a name never moves. A seat is kept for
  two minutes after its phone is gone (the limit the game already used), and through a whole match for whoever plays
  in it. After that the next guest may have it; a latecomer who returns gets another free one, with the same name.
- **A guest takes a seat by giving a name, not by scanning.** Nine people can look at the page at once.
- **On dev the room admits test bots, so it is internally a Rehearsal room and stays out of the statistics** there
  unless they are asked for. On play it is an ordinary room and counts.
- **Opening the lobby is one synchronous step on the server,** so two phones at the same moment cannot both win. If the
  server is full the code is not used up.
- **The host's code is on the right, amber, framed, smaller and marked "HOST"; the join code on the left, larger, black on
  white.** At 720p the join plate is 296 px with 8 px a module, at 1080p 444 px with 12.
- **When all seats are taken the address goes too,** with the code: it would only lead to "This party is full."

### The host's phone (13, 14)

- **The host opens the same address as everyone, `/<CODE>`;** the server recognizes the grant and the page loads the
  host's part. Guests never download it.
- **The server tells the host's phone what it tells every player,** plus the lobby's roster and shortfall. It sends
  no more results than any player's phone already gets.
- **A new action can be pressed after 0.9 s, and a press is followed by half a second in which the page takes no
  touch.** Found in the browser checks: the second tap of a double tap on "Start game" moved the knife on the cake
  that had just come up, and "Next round" lies exactly where "Confirm" appears.
- **"Everyone is done" instead of "Wait for the reveal" on a playing host's phone:** the host is the one who shows it.
- **"End party" is in the lobby too,** small. Without it a lobby opened by mistake would live for six hours, and
  an open room stops a deploy of play.
- **After "End party" the TV keeps its last picture and offers "Start a party".**

### The pack, and the dependency

- **Packs are content: `games/packs.json`.** The foundation still names no game; the server checks the pack against the
  games it has. A pack that does not fit is left out with a warning, never a stopped server.
- **The one new dependency is `qrcode-generator` 2.0.4** (Kazuhiko Arase, MIT, no dependencies of its own), used by the
  client and bundled, 21 kB, loaded only by a TV that shows a code. It is one of the oldest and most used
  encoders; a hand-written one would be code to distrust. `qrcode` brings three more packages, `uqr` is younger.
- **The checks read codes with a reader of their own** (`scripts/lib/qr-read.ts`), written from the standard and strict: it
  accepts no wrong module and no unclean quiet zone. A decoder from npm would have been a second dependency.

### How it is checked

- **The browser checks run behind https and a public-looking name on this machine** (`scripts/lib/https-front.ts`), with a
  certificate made for each run in memory. A `__Host-` cookie cannot be tested over plain http, and only so do the codes
  hold what they will hold when deployed.

### Left for later

- Phones still show a result before the TV does, as before.
- A phone that loses its grant in the middle of a party (forgotten, cleared, 12 hours) loses the party: nobody can
  control it any more, and it expires after six hours.

## Hold My Chalk

Written while working unattended, 2026-12-17: where the brief left a choice, the safer one was taken and is
written here. The brief's numbers are in brackets.

### The text fix (1)

- **"3 to 8 players"** on the home page, and `scripts/copy.test.ts` reads every page and every runtime file of the
  client, the server, shared code and the games for an en dash. There was none elsewhere in interface text.

### The desk (2, 3)

- **The position is the middle of the chalk.** It falls when its middle is past the edge: at the desk's length it is
  on the very edge (0 mm), one millimetre more and it is over. A chalk is seen from its end, as a disc, because a
  stick rolls on its side.
- **The motion is a starting speed in mm/s and an acceleration in mm/s², whole numbers;** a position after `t` ms is
  `(2000·v·t + a·t²) / 2,000,000` rounded down, whole numbers throughout (exact up to the 60 s limit, checked against
  BigInt for every millisecond of a sample). Each seed draws a length of 900 to 1600 mm, books over 25.0% to 33.3% of
  it (checked exactly: 4·hidden ≥ length ≥ 3·hidden), and a target roll of 4.3 to 7.7 s; the drawn desk's real roll is
  measured and must lie within 4 to 8 s, or the next draw from the same stream is taken.
- **About four desks in ten change pace once, at a seam in the top board** (drawn on every screen), 30% to 55% of the
  way to the books, at least 0.9 s before them: 25% to 50% slower, or 30% to 60% faster, and still speeding up. The
  seam gives the eye a reason for the change.
- **The chalk starts rolling at the phone's start cue, without a pause.** It starts slowly enough; a pause would be a
  second clock to explain.
- **A press after the edge is over by as much as the chalk would have gone on.** So among the falls, a later press is a
  worse one, which is the order the brief asks for.
- **The round is 10 s.** Every roll reaches the edge within 8 s of the cue; two seconds more is room for a late press.
- **On the TV, while a round is played, the chalk rests at the start.** Every phone rolls its own chalk from its own cue,
  so nothing on the TV may move with anyone's timing.

### The press (4)

- **The submission is `{ elapsedMs }`, a whole number from 0 to 60,000.** The room's clock already refuses a press that
  arrives after the zero and the grace window, as for every game; the game's own range does not depend on `ROUND_MS`,
  which a test server may set longer than 10 s. Anything sent along, a position included, is ignored.
- **A dishonest client could name any time in that range.** Accepted for a party game, as the brief says; there is no
  check against it. Likewise a phone that reloads the page during its round gets a new start cue and a new roll (its
  clock goes on), which is no better than any time a client could name.
- **The press is the moment the finger goes down, taken from the event's own time stamp**, on the same clock as the
  start. One press locks; the control is gone at once, so a second tap lands on nothing. A tap in the first 0.4 s is
  ignored: it is a thumb left over from the screen before, and the chalk has hardly moved by then. Space and Enter
  press it too.
- **Solo has no clock:** if nobody presses within 10 s, the press is taken at 10 s (a fall, scored and shown), so a
  step always ends.

### The outcome (5)

- **Rank: the distance on the desk; for a fall, the desk's length plus the overshoot.** Every fall ranks below every
  chalk on the desk (whose ranks are at most the length), and equal positions tie because they give equal numbers.
  The measure is the same number over the length, so it compares across desks of other lengths.

### The phone (6)

- **During play: "Stop it!", the round, "Near the edge. Not over it.", the desk, the clock, and a STOP control filling
  the lower third (164 x 118 of 180 x 320 virtual pixels).**
- **Before the release the phone never draws where the chalk is once it has gone behind the books, and draws no chalk
  at all after the press**, even a press made while it was still on view. A chalk that rolls on past the edge unpressed
  is not shown falling either: the TV tells it first. The owner's locked view is `{ stopped: true }` and nothing more.
- **"Stopped." then "Look at the TV." in a Party; "Wait for the reveal." in Stream; "Your stop is in." in solo.** For
  that the input has to know whether a TV shows the reveal: one field added to the browser contract, `tv`.
- **After the release the format's own lines, with "12 mm from the edge" or "Over the edge by 30 mm"** kept together by
  no-break spaces, so a narrow phone breaks the line as "You: 203 mm / from the edge".
- **The chalk is three virtual pixels across the middle on the phone and the Party stage, two on the narrower stream
  picture**: larger than to scale, so it can be followed.

### The pixel stage (7)

- **The game draws its instruction in its own picture on the pixel stage**, wrapped to the area, because the
  foundation's pixel rounds show the title, the clock and the count but not the instruction. At the reveal: every chalk
  on the desk or the floor, the books gone, an arrow over each, the round's best in the success color.

### The bot (8)

- **A bot aims 6 mm (skill 1) to 96 mm (skill 0) short of the edge, times 0.6 to 1.4 by its own seed, and misjudges by a
  spread of 35 ms to 275 ms.** It knows the motion as a player could learn it from watching. About one stop in five
  falls; four rounds of eight bots in five have at least one fall; a bot of skill 1 beats one of skill 0 on three desks
  in four. Only additions and multiplications of seeded numbers (no logarithms), so it repeats on every engine.

### Modes (9)

- **Stream with Elimination is declared:** the contract gave it without special cases. Its pad (180 x 230), its
  pictures with the Host's and the Challenger's marks, the crowd's bars and the count of falls, its words and an exact
  comparison in millimetres for the privilege reveal are all the game's own. One layout limit of the foundation showed:
  the Stream lobby wrote a game's instruction on one line in a narrow column. It now breaks between words, as
  the painted TV now does too (below); a short instruction is drawn as before.
- **Solo: ten desks, "Desk 1" to "Desk 10", no practice step, as Half Baked.** The result: your stop and when, and the
  best possible stop (the last millisecond on the desk) with its distance and time.

### Tests and the report (10)

- **"The same time gives the same position on both" is tested with the very functions both sides run**, for every
  millisecond of a sample of desks, and against an independent BigInt reference.
- **The hidden-information check is two-fold:** a test with every role's snapshots in two rooms that differ only in when
  people pressed (`games/hold-my-chalk/hidden.test.ts`), and `verify:hidden`, which now compares the Party TV's
  screenshots, text, markup, accessibility tree and requests for this game too, painted and on the pixel stage.
- **The report is `npm run report:hold-my-chalk`** (1,000 desks by default; `seeds=` for more). It prints rather than
  writes a file.

### The painted Party TV (11, 12)

- **Moved out of Half Baked into the shared studio, with tests of their own** (`client/src/kit/painted-verdict.ts`,
  `painted-rhythm.ts`): the marks, the callouts in the right column, the overall table, the round in words on its plate,
  the screen reader's words, label spreading, name lists, the places and the batches of names, the finalists, the verdict
  and the gavel. Half Baked imports them and re-exports what its tests use; its 228 painted fixture pictures are byte for
  byte the same. Kept in Half Baked: the cake, its lines and tags, its words and its timeline's opening.
- **Two more changes in the shared studio:** a page that comes late to a reveal is given 20 s of age instead of 6 s (this
  reveal plays a roll of up to 8 s first), and a long instruction wraps onto up to three lines in the board's right column.
  The round in words takes a fourth line with smaller letters.
- **The desk's top is seen a little from above, so every player's chalk has a lane across it.** Lanes go by name in
  alphabetical order, so the order says nothing about the result. The books are tall enough to hide every lane.
- **The beats:** the books slide up and away (0 to 0.7 s), every chalk rolls from 0.8 s for the desk's own roll plus a
  420 ms drop, whatever anyone pressed, so the same desk takes the same time in every room; a 1 s pause with the
  Presenter's nervous face and one of his lines; then the shared rhythm (batches 0.5 s apart, the two best, the verdict
  0.6 s later, the gavel). A round that is not a race shows its verdict when the roll ends; a round without a stop, after
  the books. The longest reveal settles about 12.7 s after the release.
- **A fall rolls to the edge, drops in 420 ms and lands as far beyond the edge as it went over**, on the same scale,
  kept on the board.
- **The verdict:** the closest chalk on the desk with the green ▲ and the furthest with the red ▼, every fall with an
  amber chevron; "Over the edge · 1 player" uses a count even for one, as the brief's example does. With everyone over:
  "Everybody fell off." and "Smallest overshoot · Sam 5 mm" (marked as the round's best, which it is). Ties and missing
  entries use the existing words: "Joint closest", "Joint furthest", "All stops tied", "Only stop", "No stop · names".
- **The Judge raises his eyebrow at a verdict in which a chalk fell.** The Presenter never competes; the cap is the
  format's, at the end.
- **Reduced motion:** the books stand until the roll begins and are then gone; the chalks stand at the start until the
  roll would end and then where they stopped; no gavel swing. The same words at the same beats.

### Test a game (13)

- **The list has every game that plays in rooms for points, hidden ones too, marked "(hidden)",** as the Try page has
  them; otherwise a new game could not be tried at a party on dev without showing it to everyone there. A test party may
  play a hidden game: a Room flag, `testing`, allowed only in a Rehearsal room on a server with developer tools.
- **1, 3 or 10 rounds, 3 chosen first; the party's name is the game's title.** On play the code lookup has no list, the
  markup is between the dev markers, and "Open lobby" with a test is refused (403, `dev-only`).

### Captures and checks (14, 15)

- **The two parties against a production build are `npm run verify:hold-my-chalk`:** the built server in a process of
  the script's own (stopped by its process id), a fresh data folder, a random organizer token never printed.
- **`verify:games` ran against a fresh data folder,** so the statistics it checks are this run's alone.

## Hold My Chalk polish

Written while working unattended, 2026-12-17, after the first look at the captures. The brief's numbers are in
brackets. The rules, the ranking and the generator did not change: `games/hold-my-chalk/fingerprint.test.ts` hashes
the desks, positions and ranks of 1,000 seeds and was pinned on the deployed code before any of this work.

### The roll fills the board (1)

- **The game's studio hook says `wide`**, a new optional field of the browser contract: while a round is played the
  desk takes the board's whole width and the foundation writes the round, the instruction and the count in a band along
  the top instead of the right column. Every other game keeps the right column.
- **The desk stays wide through the roll, the pause and the names;** the names are written on tags above their chalks
  rather than in the right column, so the right column stays free until the table needs it. **With the verdict the desk
  shrinks** into the board's left part in 450 ms (an ease in and out), scaled about the chalk's start and the floor, so
  every chalk keeps its place relative to the others and to the edge. With reduced motion it moves in one step.
- **Each player has a lane across the desk's top** (by name in alphabetical order, as before), so eight chalks are eight
  separate sticks. At 1280 x 720 the desk now spans 626 of the board's 797 pixels (it was 314), and a chalk with eight
  players is a stick about 10 x 18 pixels (it was a disc 19 pixels across); while a round is played the one chalk at the
  start is about 15 x 31.

### The edge close-up (2)

- **It comes in during the pause after the roll (250 ms) and stays through the verdict,** above the desk on the left,
  clear of the table, the indicator and the words on the floor.
- **Its range is 20, 50, 100, 200 or 300 mm:** the smallest that holds the two nearest stops on the desk with some room,
  so two stops a few millimetres apart are tens of pixels apart. Each millimetre that has stops gets one small chalk and
  its distance below; equal positions show "×2". The closest stop is green with the verdict, a batch's stops are blue
  while they are named.
- **Nobody near the edge** (the nearest stop more than 300 mm away): the last 100 mm with "Nearest stop: 410 mm from the
  edge" written on the ruler. **Everybody fell:** the edge in the middle, the smallest overshoot marked beyond it with
  "5 mm over". **Some fell, some did not:** the close-up shows the desk; the falls lie on the floor of the big picture.
- **No names in the close-up:** distances only, before the names and after them, so it never says more than the beat.

### The chalk and the desk (3)

- **A stick lying across its lane, so it rolls along the desk:** seen a little from above it stands upright on the
  screen, lit from the left, its near cut end paler, and a groove along it that turns with the distance rolled (one turn
  per 31 mm, a chalk about 10 mm across). Its scored position is still its middle.
- **A fall rolls to the edge, drops, and lands broken in two** (two pieces and a crumb or two), as far beyond the edge as
  it went over. On the phone and the pixel stage: a 3-pixel stick whose stripe moves every 8 mm, and two short bars on
  the floor.
- **The desk:** a wide top seen from slightly above, a thin front edge, a drawer, two legs; the books stand on the top
  along its front. On the phone the top is 18 pixels deep.

### No countdown (4)

- **`GameFacts.countdown`**, a new optional field of the game contract (default true). Hold My Chalk says false. Every
  surface asks one function, `showsCountdown(facts)`: the painted TV's seconds, the pixel Party stage, the Stream stage,
  the phone's bar while watching, the controls' seconds and the TV's words ("Open" instead of "8 s left"). Tests show the
  three other games keep theirs; the browser hidden check shows their digits still change.
- **The phone still stops taking a press at its zero** ("Time is up"), as the server would refuse one after it.

### A reload gives no second try (5)

- **No protocol change was needed.** The phone already receives the round's remaining time for its countdown; when the
  input appears and the round has already run at least a second on that clock, the chalk goes on from there, so a reload
  in the middle of the roll continues it. The countdown includes the phone's estimate of the network's delay, so a
  reloaded phone is a little behind its first clock, never ahead (0.2 s in the captures).
- **A reload in the very first second restarts the roll,** because a first arrival cannot be told from it without a
  stored value; the chalk has hardly moved by then, and the time it gives back is the slow, visible start.
- **Reloaded after the chalk went over the edge:** "Gone over", "It went over the edge", "while the page reloaded.",
  and Stop stays: a press then is a fall, and a smaller overshoot still ranks higher.

### A shorter reveal (6)

- **The roll is replayed at 1.5 times real speed** for every desk, and lasts the desk's own roll whatever anyone pressed.
  The books slide away over 0.4 s while the chalks start at 0.25 s; the pause is 0.35 s; the names come 0.3 s apart, the
  verdict 0.4 s after the two best, the gavel takes 0.4 s, the desk's move 0.45 s. The shared rhythm got an optional
  pace for this (Half Baked keeps its own).
- **With eight players** the settled verdict comes 2.35 s plus the replayed roll after the release: 5.5 to 7.8 s over
  200,000 seeds, and at most 7.96 s for the slowest roll the generator allows (8.0 s).
- **The Presenter's face is nervous in the pause; his line stays from the end of the roll until the verdict,** so it can
  be read.

### Words (7)

- **One fall is named ("Over the edge · Sam"); two or more are counted.**
- **"That desk wasn't regulation size."** replaces the Presenter's usual line on about half of the desks (by the desk's
  seed) when every chalk fell, which the TV shows by then.

### Checks (8, 9)

- **The fingerprint test** (1,000 seeds) is in `npm test`.
- **The capture script reloads the phone during the roll in round 2 and after the edge in round 3,** writes what the
  phone's press said against when it was tapped, and measures when the TV's words first give the verdict.
