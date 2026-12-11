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
- **The round lasts 15 s on every clock; the server accepts cuts for another 500 ms (`GRACE_MS`) and then closes the round.** A phone's clock starts when the round reaches it, so a cut made at its last moment arrives up to two network delays after the server's deadline; the allowance keeps such a cut from being recorded as missed.
- **A round closes early once every player in it, the Host included, has a confirmed cut.** Nothing is left to wait for, and small test games move faster; the clock still runs its 15 s when anyone is missing.
- **The space bar is ignored for 800 ms after any phase change (`ADVANCE_COOLDOWN_MS`).** A double press would otherwise skip straight past a reveal, which is the streamer's moment.
- **Who plays: viewers connected at the start, or disconnected for less than two minutes (`ABSENT_DROP_MS`); the same for "Play again".** Phones lock their screens while the streamer talks; dropping every viewer whose socket slept at the moment of the start would turn real players into spectators. A viewer gone longer is not counted in N.
- **One device token per browser (`localStorage`), 32 hex characters, sent only in the hello message; the same token in the same room is the same player.** The prompt asks for a reconnect token in browser storage. The landing page's "no localStorage" rule was for a static page without players. Tokens are never logged or shown to anyone.
- **The newest tab of a device wins; the older one is told ("replaced") and disconnected.** Two live tabs for one player would race their cuts.
- **A confirmed cut is final: a second cut message for the same round returns the first cut's position.** That makes a resend after a reconnect safe, and a slip after confirming harmless.
- **Player ids are random per room (`p` + 8 hex), game ids `g` + 8 hex, room codes four consonants.** The ids link a player's events within a room (needed for rematch participation) without any personal data.
- **The host device cannot join its own room as a viewer (`host-device`).** One browser has one token; letting it be both would make the Host a viewer of themselves.
- **Snapshots are personal and batched: the room marks who needs one, and one flush per tick sends each of them a single snapshot; the Host's cut counter is a separate `progress` message at most every 200 ms.** With thousands of viewers, a snapshot per cut to everyone would be millions of messages per round.
- **Late joiners see the round but cannot cut (`not-playing`), and are counted apart (`lateViewers`, `late` in the log).** Addition 2.

### Limits

- **Message rate: a token bucket per connection, 10 messages per second with a burst of 20; a message over the limit is answered `rate-limited`, and after 100 such messages the connection is closed.** A phone sends a handful of messages per round; the burst covers a reconnect with a resent cut.
- **Largest message 4 KB (`maxHttpBufferSize`).** The biggest legitimate message (hello) is under 100 bytes.
- **At most 100 rooms per server (`MAX_ROOMS`), 3 room creations per connection (refilled one per minute).** A prototype server for a live test; one streamer needs one room.
- **At most 5001 players per room, the Host included (`MAX_ROOM_PLAYERS`).** Large enough for the 5000-viewer example; a known device always gets back in, even into a full room.
- **A room nobody has been connected to for 30 minutes is removed.** State is in memory only; abandoned rooms should not pile up.
- **No limit per IP address.** Viewers of one stream can share an address (mobile carriers, households), and the simulation runs every viewer from one address; the room size and message limits bound the damage instead.
- **Socket.io pings every 10 s with a 10 s timeout.** A phone that vanishes without closing is seen as disconnected within about 20 s, which keeps the connection counts in the log honest.
- **Security headers on every response: a strict Content-Security-Policy (`'self'` only, nothing inline), `nosniff`, `no-referrer`.** The pages need nothing from elsewhere.

## Host screen

- **The stage sits at the top of the page at the largest whole-number scale that fits above a control bar; the bar (hint and one action button) is HTML outside the stage.** Streaming software captures or crops the stage alone; the Host's own prompts stay off stream. At 1280 x 800 the stage is 4x (exactly 1280 x 720).
- **Columns: the Host and the round on the left (0 to 100), the cake in the middle, Chat, the clock and the Judge on the right (220 to 320).** The Host and Chat face each other across the cake, and the largest cake (112 px) fits between the columns.
- **The space bar reveals a closed round, opens the next round (or the replay, or the final) and reveals the final; Enter starts the game and plays again; every action is also the button in the bar.** The prompt fixes the space bar for reveals; one key for the whole show is easiest to remember, and a button covers a Host who uses the mouse.
- **The Host cuts with one click, without a confirm step; the cut counts once the server acknowledges it ("Sending", then "Locked in").** A mouse click on a large stage is a deliberate act; the confirm step is the phone's answer to a slipping thumb (item 6).
- **The Host's aim and knife are visible on the stage while the round is open, so on stream too.** The Host is the one person Chat can watch; copying the Host only gets you the Host's score, and the delay of a stream makes it hard anyway. Hiding it would need a second, private view.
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
- **Rematch participation counts a valid cut in the rematch's first round: round 1 or any replay of it, or the final when the rematch starts there (N = 1); the denominator is everyone eliminated in the previous game, connected or not.** If nobody cut the rematch's round 1, the replay is the first round anyone actually played; counting only the very first round would report 0 although the eliminated viewers came back (found while writing the browser pass).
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
