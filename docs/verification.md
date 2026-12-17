# Verification

Eight records, newest first: the Hold My Chalk polish, Hold My Chalk, the environment guard and "Start a party", the
comparison on the Party TV (polish round 1b), the two environments, the painted Party TV (polish round 1), the
foundation for many mini-games (fifth prompt), then the internet-test version it builds on. Each says what was verified
and, separately, what was not.

# Hold My Chalk polish

Checked on 2026-12-17 on the same workstation, against the production build on local servers. Synthetic names. What the
deployment showed is not part of this record.

## Verified

| Check | Command | Result |
|-------|---------|--------|
| All tests | `npm test` | 1140 tests in 71 files pass. |
| Types, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Clean. |
| The rules did not move | `npm test -- games/hold-my-chalk/fingerprint` | One SHA-256 over 1,000 seeds of every desk, the position at a spread of milliseconds and the ranks of eight presses per desk: the same as on the deployed code before this work (`897d0f12…`). |
| The game's own tests | `npm test -- games/hold-my-chalk` | 55: also one fall named, several counted, everybody falling, nobody falling, two survivors within 3 mm told apart in the close-up, equal positions as one mark with a count, a missing entry, the close-up's far and all-fell cases, the 1.5 times replay, at most 8 s with eight players on every desk of 3,000 and on the generator's slowest, reduced motion at the same beats, a reload during the roll before and after the edge, no clock. |
| The countdown of the other games | `npm test` | Half Baked, The Judge's Rule and Think Like Everyone Else show their countdown in the controls' status and the TV's words as before; Hold My Chalk shows none. |
| Hidden information | `npm run verify:hidden` | 38 of 38. On Hold My Chalk's TV nothing at all changes between two moments of an open round (no countdown); on Half Baked's only the clock's digits do. |
| Two parties on the production build | `npm run verify:hold-my-chalk` | 23 of 23: eight bots for three rounds; a playing organizer and seven bots. |
| The earlier passes | `verify:browser`, `verify:rehearse`, `verify:rehearse pages`, `verify:games`, `verify:painted`, `verify:party-tv`, `verify:party-start`, `npm run sim -- 8` | 93, 17, 11, 94, 143, 71 and 127, all of them, and the simulation: the same counts as before. Bytes, cold cache: Half Baked's painted TV 860,312 (target 900,000; 858,449 before), the pixel stage 174,966, a phone 163,140, the controls 180,191. |

**The reveal's length**, from "Show results" to the settled verdict with eight players: 2.35 s plus the roll replayed at
1.5 times, so 5.5 to 7.8 s over 200,000 seeds and at most 7.96 s for the slowest roll the generator allows. In the
captures the TV's words gave the verdict 6.35, 6.24 and 7.48 s after the release (settled 0.2 s later, by the beats).

**Reloads,** on a real phone page: reloaded during the roll, its press 5.85 s into the round matched the tap within
13 ms (a fresh roll would have counted only from the reload, seconds less); reloaded after the edge, "Gone over" and a press 0.2 s behind
the tap, never ahead. A TV loaded during the roll landed on the settled verdict.

**Sizes at 1280 x 720:** the desk spans 626 of the board's 797 pixels (314 before); a chalk with eight players is a stick
of about 10 x 18 pixels in its own lane (a disc of 19 before).

**Captures** in `.captures/hold-my-chalk-polish/`: 83 pictures in order on `contact-sheet.png` (play, the roll, the
close-up, the names, the verdict with stops and falls, everybody falling, a TV loaded mid-reveal, the art blocked; the
phone during the roll, after Stop, reloaded during the roll and after the edge, released on the desk and broken on the
floor), `reveal.webm` (round 1 in real time), and two shorter runs in `reduced/` (reduced motion) and `pixel/`
(`?look=pixel`).

## Not verified

- **A real TV from a real sofa:** whether ten-pixel sticks and the close-up's figures read at that distance was judged on
  screenshots.
- **A reload in the first second of a round** restarts the roll (by design, see decisions.md); not tried on a phone.
- **A real phone's reload time:** in the captures a reload took two to three seconds under the load of four TV pages.

# Hold My Chalk

Checked on 2026-12-17 on a Windows 11 workstation with Node 22.14 and headless Microsoft Edge, against the production
build on local servers (an in-process one for the captures and the browser checks, `server/src/main.ts` in a process of
its own for `verify:hold-my-chalk`, and a local dev server with a fresh data folder for the passes that need one).
Synthetic names. What the deployment showed is not part of this record.

## Verified

| Check | Command | Result |
|-------|---------|--------|
| All tests | `npm test` | 1120 tests in 69 files pass. |
| Types, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Clean. |
| The game's own tests | `npm test -- games/hold-my-chalk` | 40 tests in 6 files: the desk against a BigInt reference for every millisecond of a sample, 3,000 desks inside every limit, the server and the browser agreeing, the total order, ties, no entry, refused presses, the grace window (a press at the zero plus 499 ms counts, one at 501 ms does not), whole matches by the bot (Party with eight bots, Party with a playing organizer and seven bots, Stream to its end, ten solo steps through the real routes), every role's snapshots the same before the release whatever anyone pressed, and the reveal's beats. |
| Two parties on the production build | `npm run verify:hold-my-chalk` | 23 of 23: three rounds with eight server-run bots, and three with a playing organizer and seven bots; every round closes with every stop in and reveals with a place for everyone; the matches end with standings for all, one with "Nobody wears the cap" after a shared last place. |
| Hidden information | `npm run verify:hidden` | 38 of 38: the 16 checks of before, and for this game the Party TV painted (11) and on the pixel stage (11): screenshots, text, markup, accessibility tree and requests the same whatever anyone pressed, at the open round, closed, after a TV reconnect and reload and after a player reconnect; different after the release. |
| A party and the guard in browsers | `npm run verify:party-start` | 127 of 127: the 122 of before and "Test a game": offered on dev, a game and one round in place of the pack, the TV lobby naming it; nothing of it in play's page. |
| The earlier passes | `verify:browser`, `verify:rehearse`, `verify:rehearse pages`, `verify:games`, `verify:painted`, `verify:party-tv`, `npm run sim -- 8` | 93 of 93, 17 of 17, 11 of 11, 94 of 94, 143 of 143, 71 of 71, and the eight-viewer simulation: the same counts as before. Bytes, cold cache, Half Baked's painted TV: 858,449 (target 900,000; 855,543 before this work), the pixel stage 173,966, a phone 162,312, the controls 179,228. |
| Half Baked unchanged by the move | `verify:painted` before and after | Its 228 painted fixture pictures are byte for byte the same with the old code and with the shared studio. |
| The 1,000-desk report | `npm run report:hold-my-chalk` | Rolls of 4.30 to 7.72 s (median 6.03), the books over 25.0% to 33.3% of the way and 0.48 to 1.98 s of it, 44% of desks with a change of pace. Constant-speed guessing from the last look always falls; pressing as it disappears never does but ends 364 mm short; a bot of skill 1 beats one of skill 0 on 75% of desks and random presses on 83%. |

**The press on a real phone page** (360 x 640, two device pixels per CSS pixel, touch): the roll, the chalk gone behind the
books, a touch on Stop, "Stopped." and "Look at the TV.", then the desk without books with the chalk where it stopped or on the
floor and "You: 203 mm / from the edge" or "Over the edge / by 46 mm".

**The painted TV** at 1920 x 1080 and 1280 x 720: the desk while a round is played, every beat of three reveals (a mix of stops
and falls, everybody over the edge, a tie with a missing stop), the verdict standing; a TV loaded in the middle of a reveal
shows the settled verdict; a TV whose painted art is blocked shows the pixel stage.

**Captures** in `.captures/hold-my-chalk/`: 81 pictures in order on `contact-sheet.png`: the phone during the roll, with the chalk behind the books, after Stop, released on the desk and over the edge; the TV at 1920 x 1080 and 1280 x 720 during play and at every beat of three reveals, the verdict with stops and falls, the verdict when everybody fell, a TV loaded mid-reveal, the pixel fallback; and `reveal.webm`, round 1's reveal filmed in real time from the TV's canvas.

## Found and fixed on the way

- The painted TV wrote this game's instruction on one line, far past the board into the Judge. A long instruction now wraps
  (shared studio); so does the Stream lobby's.
- On a phone, "You: Over the edge by 46 mm" broke as "... 46 / mm". The Party line keeps figure and unit together.
- The first bots were too careful: in six rounds of eight nobody fell. Retuned, about one stop in five falls.
- In the first painted drafts every chalk of a round rolled on one line and they read as a stack of coins: the desk's top is
  now seen a little from above, with a lane for each player.

## Not verified

- **A real phone, in a hand.** Whether a thumb finds Stop without looking, and whether the roll reads at arm's length, was
  judged from emulated pages. iOS Safari's touch timing was not tried.
- **A real TV,** its own browser or a cast tab: the roll's smoothness at 60 frames a second there.
- **The time between a real finger and the event's time stamp** on a phone (touch latency differs between devices). Every
  player's own phone measures their own press, so it is the same for everyone on one phone, not across phones.
- **Stream in front of an audience.** Stream with Elimination was played by bots and checked in tests, not on a stream.
- **The game on dev itself:** it starts hidden there and is reached through "Test a game".

# The environment guard and "Start a party"

Checked on 2026-12-17 on a Windows 11 workstation with Node 22.14 and headless Microsoft Edge 159, against the production
build on local servers. The new browser checks run behind https under `play.example.com` and `dev.example.com`, names that
exist on this machine only, with a certificate made for each run; every TV and phone is a browser with its own profile, driven by
touches, clicks and typing. Synthetic names. What the deployment showed is not part of this record.

## Verified

| Check | Command | Result |
|-------|---------|--------|
| All tests | `npm test` | 1066 tests in 59 files pass. |
| Types, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Clean. |
| A party and the guard in browsers | `npm run verify:party-start` | 122 of 122. |
| Hidden information | `npm run verify:hidden` | 16 of 16. Over sockets, in `npm test`, also for a party opened from a TV. |
| The earlier passes | `verify:browser`, `verify:rehearse`, `verify:rehearse pages`, `verify:games`, `verify:painted`, `verify:party-tv` | 93 of 93, 17 of 17, 11 of 11, 94 of 94, 143 of 143, 71 of 71: the same counts as before this work. They need a server with `APP_ENV=dev` now. One of them, `verify:browser`, takes dev's marker off the stage before it counts colors. |
| The image | `docker build` | Builds on Linux with every test. As play, a remembered phone is still trusted after the container was replaced on the same data folder. |

**The guard.** The same build, as play under a name that says dev and as dev under a name that says play:

- Play has no `/try`, no `/specimen`, no raw `/host` and none of their APIs: by route, by file name and odd spellings of it, sixteen addresses in all
  (`/./try.html`, `/%2Ftry.html`, `/TRY.HTML` and so on), with and without the admin token, and whatever `Host`, forwarded
  host, query or cookie the request brings. It refuses Rehearsal rooms, playlists, a game choice and the raw Party; test bots
  by the socket's `bot` flag and by "Add test bots"; replay; and the test clock even when it is allowed by its variable.
- No page play serves holds the words Rehearsal, Measured or test bot, not even hidden.
- Dev has all of them, each behind its token, and the old Party path through `/host` works with bots.

**A party on play,** in separate browsers unless it says "over sockets":

- First use: one press on the TV, the code, a guest's notice, a wrong key, the key, the set-up, the lobby. The TV goes from its code to its
  lobby without loading a page. Returning use: straight to the set-up, the name filled in.
- Two trusted phones press "Open lobby" at once: one room, one refusal in the agreed words. The answer to "Open lobby" is
  dropped on its way: the page asks again and there is still one room with the host seated once.
- A guest and a preview before the host; a wrong code; a code that runs out on the TV and on a phone that was about to use it; a new one without
  a reload; the old one dead; Cancel.
- The TV reloaded before the set-up (a new code; nothing opens on the old page) and after it (back in its lobby), and a TV that loses its
  connection in the lobby.
- Trust: the cookie is `__Host-`, Secure, HttpOnly, SameSite=Strict, for this host and for 30 days when asked. A forgotten phone controls
  nothing, also with its old cookie put back. After 30 days the cookie opens nothing, also on a connection that was open. A grant from
  play is nothing on dev and the other way round, with the same key on both; over sockets also with a copy of the grants file.
- Seats: eight with the host and eight guests without; the last one taken by two at once; "Anna", "Anna" and "Anna (2)" as Anna, Anna
  (2) and Anna (3); a ninth reads "This party is full."; a late guest plays in the next game.
- Two whole matches of three rounds: the cap, the totals, "Play again" from zero with the late guest in; double taps on Start and Next; the host's phone
  reloaded in the middle of a round; players who leave between two matches and come back; "End party" in two steps.
- Over sockets: every request from another origin, a sibling subdomain, `http`, another port, `null` or none at all; a missing page header or
  token; long polling and upgrade, the first request and later ones; each action on a grant that has ended.

**QR codes.** Read from screenshots by the repository's own strict reader, at 1280 x 720 and 1920 x 1080 and on the pixel stage, and each address opened
in another browser. The join code at 720p: 296 px square with its quiet zone, 8 px a module, plain black on plain white. The same pictures were read
once with jsQR, outside the repository, with the same result.

**No secret where a script or an address could carry it:** the key, the grants and the admin session were searched for in every page's markup, address, referrer,
fields, both storages and requests. **No Stream or developer word** on any of the Party screens that were read.

**Bytes, cold cache:** the painted TV 855,543 (the target is 900,000; before this work 838,085), the pixel stage 172,830, a player's phone
161,333, the controls 178,068. A TV that shows a code loads the encoder too, 20,750 bytes; a guest never loads it, nor the host's part.

**Captures** in `.captures/party-start/`: 41 moments and `contact-sheet.png`.

## Found and fixed on the way

- The second tap of a double tap on "Start game" moved the knife on the cake that had just come up. A press is now followed by half a second
  without touch.
- A refusal could stay on the host's screen after its reason was gone.
- A guest could read "You're in" without a seat when the first snapshot overtook the answer to the hello. The seats in the snapshot
  decide alone now; 25 reloads in a row ask for a name 25 times.
- `verify:party-start` with a misspelled part checked nothing and ended well. It fails now.

## Not verified

- **A camera.** Nobody has scanned a code from a real TV: size, glare, distance, moiré and the amber host code are judged from pixels.
- **A real phone,** on Wi-Fi or on mobile data. Phones were emulated in Edge; iOS Safari, its cookies over sockets
  and its keyboard were not tried.
- **A TV's own browser,** a Chromecast and a cast tab. The painted stage needs a current browser; `?look=pixel` exists for the others.
- **Real time.** The two minutes, twelve hours and thirty days passed on a moved clock.
- **A remote control** on the home page and the waiting TV: checked with a keyboard's Enter only.
- **A screen reader:** the live regions were read by the checks, not heard.


# The comparison on the Party TV (polish round 1b)

Checked on 2026-12-16 on a Windows 11 workstation with Node 22.14 and headless Microsoft Edge 159, against
production builds served by local in-process servers (real sockets, seeded randomness, synthetic names), and
for the rare rounds against synthetic fixtures. What the deployment showed is not part of this record.

## Before

The reveal of the previous commit, eight places, as captured and as its own code says: unnamed cuts from
0 ms, the best cut at 800, names at 1600, 2100 and 2600, the two best places at 3100, the verdict at
3700, and at 5200 the standings instead of the cake. A round without a race showed its result at 0 and the
standings at 3000. Loading the art had no time limit; a page that was loaded in a reveal showed pixels until
the reveal was 6 s old. The beats up to the verdict are the same now.

## Verified

| Check | Command | Result |
|-------|---------|--------|
| All tests | `npm test` | 1004 tests in 54 files pass: labels with typed numbers, the join, the summary of every shape of round, the Party formatter on every cut of real cakes, the beats, the look of a late page, the words of phones and controls. |
| Types, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Clean. |
| The painted component | `npm run verify:painted` | 143 of 143: the cake's pixels as before, and 19 synthetic rounds drawn by the real studio at every beat, at three sizes: nothing of the result before the verdict, the table in the official order, the same pixels 1.5, 10 and 60 s after the verdict, shared extremes, missing entries, ambiguous labels without any award, reduced motion. Breaking the code on purpose (names in the order of the result, the verdict one beat early) makes checks fail. |
| Hidden information | `npm run verify:hidden` | 16 of 16: before the release the Party TV is the same whatever the organizer and the players cut; the results differ after it. |
| The Party TV over sockets | `npm run verify:party-tv` | 71 of 71: the beats at 800, 1600, 3100 and 3700 ms, the outcome announced once, the verdict unchanged after a minute with no drawing call in between, a reload in every beat as a sequence of frames (never pixels, never the sequence), held, late and blocked art, Next pressed four times for one step, the last round held, a second match from zero, rooms with and without a playing organizer, the phone's and the controls' words, bytes. |
| The earlier passes | `verify:browser`, `verify:games`, `verify:rehearse` | 93 of 93, 94 of 94, 17 of 17. Their expectations were not changed. |

- **The pixel stage is unchanged:** with `?look=pixel`, the 96 pictures of closed rounds, reveals and the
  end at three viewports have the same pixels as those of the previous commit's client.
- **Bytes to the first settled result, cold cache:** the painted TV 838,085 (the target is 900,000), the pixel stage 159,023, a player phone 149,839, the controls 168,577.
- **Both figures** were looked at enlarged in every pose (lobby, play, closed, nervous, gavel, raised eyebrow, end):
  faces, collars and chests are clear of loose marks. At 1920 x 1080 and 1280 x 720 the captures show play, the
  unnamed cuts, the verdict at 4.0 s and 60 s later, a shared closest, a shared furthest and the end; at 1366 x 768 eight
  cuts on neighbouring columns.

## Not verified

- **A real TV.** Reading the table, the marks and the words from a sofa was judged in screenshots only. At
  1920 x 1080 the table's rows are set at about 42 px and its headings at 28 px.
- **The phones still tell the result first.** They show it at the release, the TV 3.7 s later. Known, and
  for a later round.
- **A TV's own browser or a stick:** neither its speed nor what it supports.
- **A screen reader:** the live region was read by the checks, not heard.
- **"Nearly even" and "Closer before rounding"** need cakes far larger than this game makes; only tests reach them.


# Two environments: dev and play

Checked on 2026-12-16 against both stacks on the Portainer server, on the server's own ports and
through the public names, and with the test suite (971 tests in 52 files; types, lint and build
clean).

## Verified

- **Dev:** `duncederby-dev` was created from `main` and later redeployed with `npm run deploy:dev`.
  `/health` reports the pushed commit and `dev`, on its own port and on https://dev.duncederby.com. It has
  its own image tag, log volume and tokens.
- **Play:** `duncederby-prototype` now builds `release`, which was created at the commit play ran.
  Saving the branch, `APP_ENV` and `PUBLIC_URL` restarted nothing: the same container, the same commit,
  its open room still there, every other variable and every other stack unchanged.
- **`npm run deploy:play` without `--yes`** showed the move and refused it, because a room was open on
  play. Nothing was changed.
- **The commands' rules** (`scripts/deploy.test.ts`): every refusal, `--force`, `--rollback`, an unfinished
  deploy, and that nothing but the right stack is ever asked to change, against a stand-in for git
  and Portainer.
- **The marker and the header:** on every page of dev and on none of play, in the tests and in a
  browser; on a phone the marker is clear of Confirm and lets presses through.
- **Through the proxy:** pages, WebSocket and long polling answer on both public names.

## Not verified

- **A real deploy of play,** forward or back. It has only been run as a preview and in the tests.
- **Play with its new settings.** The version play runs is from before `APP_ENV`, so its `/health` names
  no environment yet, and `PUBLIC_URL` is saved but not in use. Both start with play's first deploy.
- **Signing in on the public names,** and a whole game through them.

# The painted Party TV for Half Baked (polish round 1)

Checked on 2026-12-16 on a Windows 11 workstation with Node 22.14 and headless Microsoft Edge 159,
against production builds served by local in-process servers (real sockets, seeded randomness,
synthetic names). Nothing was pushed or deployed.

## Verified

| Check | Command | Result |
|-------|---------|--------|
| All tests | `npm test` | 950 tests in 50 files pass, the new-game scaffold included (a new game needs no art and no studio). |
| Types, lint, build | `npm run typecheck`, `npm run lint`, `npm run build` | Clean. A checkout of increment A alone, with no art folder, builds the same files. |
| Rendered coverage | `npm run verify:painted` | 32 of 32: for seven cakes at 4, 6, 8 and 12 pixel cells the opaque pixels on both sides of ten boundaries equal `splitAt`, with no half-covered pixel; the best line and the cuts are centred on their boundaries at four resolutions. |
| Hidden information | `npm run verify:hidden` | 16 of 16: the Stream checks as before; on the painted Party TV the whole screenshot, text, markup, accessibility tree and requests are the same whatever anyone cut, in the open round after locks, closed, after a lost stage connection, after a stage reload and after a player reconnect. The results differ after the release. |
| The Party TV | `npm run verify:party-tv` | 47 of 47: which pages load the art, fallbacks, the beats, rooms with server-run bots, bytes. |
| The earlier passes | `verify:browser`, `verify:games`, `verify:rehearse` | 93 of 93, 94 of 94, 17 of 17. One step of `verify:games` now waits for the verdict before it reads the TV's words; what it expects is unchanged. |

**The pixel stage is unchanged.** With `?look=pixel`, 21 frames at three viewports (closed, revealed
and the end) are byte for byte those of the previous commit's own client.

**The cake's size in CSS pixels,** without plate and shadow, is the same as before at every viewport:

| Cake (cells) | 1280 x 720 and 1366 x 768 | 1920 x 1080 |
|---|---|---|
| 88 x 82 | 352 x 328 | 528 x 492 |
| 107 x 76 | 428 x 304 | 642 x 456 |
| 89 x 77 | 356 x 308 | 534 x 462 |

**Bytes, cold cache, Edge 159, WebP, from navigation to the first settled result:**

| Surface | Bytes | Requests | Of it painted art | More to the end of the match |
|---|---:|---:|---:|---:|
| Party TV, painted | 830,706 | 29 | 641,048 | 0 |
| Party TV, `?look=pixel` | 156,551 | 16 | 0 | 0 |
| Player phone | 148,222 | 16 | 0 | 0 |
| Controls with the stage copy | 166,494 | 17 | 0 | 0 |

The target for the TV was 900,000 bytes and the ceiling 1,500,000. Socket messages are not counted.

## Not verified

- **Nobody has looked at it on a real TV.** Sizes, contrast and overscan were judged in screenshots.
- **Speed on a TV's own browser or a stick.** A reveal redraws the picture at every frame for about
  five seconds; only a workstation has run it. Play is drawn once a second.
- **Smart TV browsers:** the page needs WebP, `roundRect` on a canvas and CSS `:has()` (the last one
  only for the dark margin). Where something is missing, an error while painting falls back to
  pixels; that path was reached by blocking files, not on such a browser.
- **AVIF:** not produced (no encoder here).
- **Assistive technology:** the live region was read by the checks, not by a screen reader.
- **The Docker image** was not built with these changes.

# One foundation for many mini-games (fifth prompt)

Checked on 2026-12-11 on a Windows 11 workstation with Node 22.14 and headless Microsoft Edge,
against a local server started from the working tree (`npm start` with random tokens kept in a
file, never printed, and `ALLOW_TEST_CLOCK=1` for the solo dates). The deployment (item 6) was
checked on 2026-12-14 and is recorded below in "Deployment through the server port (item 6)".

## Verified

### Tests, types, lint, build, simulation

| Check | Command | Result |
|-------|---------|--------|
| Unit, server, game, bot, scaffold and simulation tests | `npm test` | 903 tests in 45 files pass (about 57 s). |
| Type check of every workspace and the games | `npm run typecheck` | No errors. |
| Lint and format | `npm run lint` | No errors, no warnings. |
| Build | `npm run build` | Sprites, type check and the client build succeed; the build refuses browser code that imports a game's server part. |
| Simulation | `npm run sim -- 50 --rematch` | 50 viewers over real sockets, a game and a rematch; scores match the pixel counts, only confirmed cuts advance, the final follows the rules. |
| Hidden information (Half Baked) | `npm run verify:hidden` | The stage renders the same whatever the Host cut, before the reveal, after a reload and a reconnect. |
| The earlier acceptance pass | `npm run verify:browser` | 93 of 93 checks pass (Stream, Half Baked, eight phones, privilege, the final, a rematch, long polling, the rehearsal bots, the statistics page, palette checks). |
| The rehearse command | `npm run verify:rehearse`, and with `pages` | 17 of 17 and 11 of 11 checks pass. |

What the new tests cover, among others:

- **The game boundary** (`scripts/boundary.test.ts`): the foundation's runtime never names a game,
  games never import each other, a game's browser part never reaches its server part.
- **The Judge's Rule's answers** (`games/judge-rule/hidden.test.ts`): the built bundle holds no
  puzzle answer and no rule in words; over real sockets, no role receives anything before the
  reveal beyond a player's own private verdicts.
- **Server-run bots and Try rooms** (`server/src/room-bots.test.ts`): Rehearsal only, "Bot N", a
  counted Party round of each game played by bots alone, a Stream game to the final with eight
  bots, "Play this round again" with the same task and the same bot choices while only your own
  entry changes; a hidden game stops new sessions, lets the running one finish and stays playable
  in a Try room.
- **The Try routes and visibility** (`server/src/try.test.ts`): admin only; solo Try from a step or
  a seed (the same seed, the same task; again starts clean; actions as in real play); a Try room on
  the seed with bots; what hiding stops and keeps; the setting kept next to the log (new games start
  hidden, an unreadable file hides everything); after a game is removed the rest works and its
  history is read from the log.
- **`npm run new-game`** (`scripts/new-game.test.ts`, about 7 s): in a temporary copy, the command
  writes only `games/<id>/`, every other file's digest is unchanged, the copy type checks, lints and
  builds, the new game's five tests pass, its server part is not in the bundle, and a server started
  from the copy plays it solo and in a Party room with three server-run bots.
- **Statistics** (`server/src/stats-views.test.ts`, `server/src/solo.test.ts`, `shared/src/stats.test.ts`):
  a mixed Party playlist gives the session one final standing and one rematch (still connected at
  the standings 3 / 4, rematch participation 3 / 4) while each mini-game's rounds are counted on
  their own (rounds, sessions, entries, a vote round that gave no points); the solo funnel over
  three dates through the real routes and the test clock.
- **Socket bots in Party rooms** (`scripts/bots.test.ts`): `npm run rehearse`'s bots play a mixed
  playlist of all three games to the final standings, four entries in every round.

### The games pass in the browser

`npm run verify:games -- <base> --data <LOG_DIR>` (new, `scripts/verify-games.mjs`): 92 of 92
checks pass. Every page is its own headless Edge (phones at 360 x 800 with touch); every browser
and the temporary server were closed by their own handles. Screenshots in `.verify/games/`.

- **A. A Party session with four named players, two of them "Anna", playing Half Baked, The
  Judge's Rule and Think Like Everyone Else.** The lobby and the TV stage show "Anna (2)". Round 1:
  both Annas cut at the same column and tie for first with 2.5 points each, Cid gets 1, Bo makes no
  entry and is listed last with 0 ("Bo no entry" on the stage, "No entry" on Bo's phone). The Judge's
  Rule and the vote rounds are played and counted; the end shows "Joint winners: Anna, Anna (2)" and
  the cap on Cid, a clear last place. No name appears in the event log.
- **B. A Stream session of Half Baked with eight bots** added with "Add test bots" on the controls:
  the stage says "8 viewers · 8 test bots"; the Host cuts on the pad every round; four rounds to the
  final.
- **C. A solo run of each solo game across three dates** (the test clock moved the server's date by
  whole days): day 1 the first Half Baked cake, The Judge's Rule's practice and, at once, its first
  puzzle; days 2 and 3 the next step of each; every day the next step showed "Opens tomorrow" and was
  open the next day. The statistics counted it: for Half Baked steps 1 and 2 and The Judge's Rule
  steps 2 and 3, one more started, finished, back on a later date, next step started, next finished.
- **D. The Try page.** Sign-in with the admin token returns to /try. Half Baked solo on seed 4242
  twice with a different cut: the same best cut (the same cake), a different result. A Try room of
  Think Like Everyone Else on seed 99 with three bots, played twice with "Play this round again": the
  first round plays seed 99 both times, the bots voted exactly the same (mug, plant, scissors), and
  only the player's own vote changed.
- **E. A mixed Party session (Half Baked, then Think Like Everyone Else) in which Think Like
  Everyone Else was hidden on the Try page during the first round.** It disappeared from the public
  list at once; the running session still played its round and finished; "Play again" was refused
  with "A game in this playlist is hidden now."; /host did not offer it; room creation with it was
  refused (400).
- **F. The same game's folder removed in a temporary copy** (git-ignored `.tmp/`), built and started
  on a copy of the server's data folder: the home page and the other games work; the statistics page
  still shows its rounds (by id, since its title went with the folder) and the session that played it.
- Every page: no console errors, no requests to other origins.

### Seen and fixed during these checks

- After "Play this round again" a phone kept its locked screen: a new session restarts at round 0,
  and phones and the control's pad recognised a round by its number alone. They now use the session
  and the number (the same would have hit a Party rematch of a one-game playlist).
- The Party stage shortened "Lurker #4" to "Lurker ." and could have cut a duplicate's number; a
  label's number now always stays ("Lur. #4"), and the label gets the width the points leave.

### Deployment through the server port (item 6)

- **Before the push**, at a082b1d: `npm test` (905 tests in 46 files), `npm run typecheck` and
  `npm run lint` pass. The working tree and every commit of the history were searched for the
  Portainer server's address and token, the stack's tokens and the endpoint's host (read in memory,
  never printed), the local test tokens, IPv4 addresses, private host names, and private key and
  token shapes. Nothing secret was found: the only hits were names of this repository and the RFC
  5737 documentation address in an old README.
- **`npm run deploy`** redeployed the existing stack from the pushed `main`. The build on the
  Portainer server ran every test first. The first deploy answered `commit: unknown`, because
  Portainer's checkout has no `.git` folder (decisions.md, item 6). The fix was a082b1d: the deploy
  now also sets `BUILD_COMMIT`. After that, `/health` through the server port reported a082b1d.
  Every other stack variable came back unchanged (compared after the redeploy), automatic updates
  are still off and `ROUND_MS` is not set. No other stack was touched.
- **Try runs through the server port** (`npm run verify:games -- <base> --only B,D`, tokens read
  from the stack's environment in memory, address and tokens masked in the output): **25 of 25
  checks pass**.
  - A Stream session of Half Baked with eight server-run bots added from the controls ("8 viewers ·
    8 test bots" on the stage), played by the Host on the pad to the final in four rounds, all eight
    bots in the game.
  - On the Try page, behind the admin sign-in:
    - Half Baked solo on seed 4242, twice: the same task, a different result.
    - The Judge's Rule solo on its practice step, to the result and again from the start.
    - A Try room of Think Like Everyone Else on seed 99 with three server-run bots, played twice
      with "Play this round again": the same seed, the bots voted the same (mug, plant, scissors),
      and only the player's own vote changed.
  - Every page: no console errors, no requests to other origins.
- **Statistics left alone:** afterwards the deployed `/api/stats` counts no session, no round and no
  solo play by default. With `?rehearsal=1` it lists the six Rehearsal sessions (two of them Try
  sessions) and their rounds.
- **`PUBLIC_URL`** is in the stack's environment but empty. No public address was loaded: there is
  none to load, and every address on the deployment is built from the page's own address.

## Not verified

- **Real phones and a real TV.** Phones were emulated by headless Edge at 360 x 800 with touch; the
  TV stage was a 1280 x 720 headless page. No real device, no real Party with people in a room.
- **Real calendar days.** Solo dates were moved with the test clock (whole days added to the server
  clock); no step was played across a real midnight or a daylight-saving change in TIME_ZONE.
- **Load with server-run bots.** Several rooms with many server-run bots at once were not measured;
  each press adds at most 50, and the room's limit on players applies.
- **The public address.** `PUBLIC_URL` is empty on the stack, so nothing was checked through a
  public https address. That includes the join address built from it, the `Secure` admin cookie and
  sockets through a proxy. Everything on the deployment was checked through the server port only.
- **Parts A, C, E and F against the deployment.** They were run locally only:
  - A would add a Measured session to the live statistics.
  - C needs the test clock (off on the deployment) and adds solo plays.
  - E changes the visibility setting.
  - F reads the server's data folder.
- **Deleting a game on the deployed server.** Folder removal was verified in a temporary copy on
  this machine, not on the Portainer server; a redeploy there ends running rooms (they live in memory).
- **The scaffold outside this machine.** `npm run new-game` and its test ran on Windows only.
- **Statistics on old logs from before these fields existed** are covered by the existing unit tests
  for the session view only; a log from before this work has no `format` and reads as Elimination.

# The internet-test version (third and fourth prompts)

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
whole test suite on the server, 81 s), keeps the event log in a named volume of its own, has
`ORGANIZER_TOKEN` and `ADMIN_TOKEN` generated and set only in the stack's environment,
`PUBLIC_URL` empty, and automatic updates off. The container became healthy.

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
