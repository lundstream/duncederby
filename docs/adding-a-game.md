# Adding a game

How to add a mini-game to Dunce Derby, try it, show it, hide it and delete it. A game is one
folder under `games/`; nothing else in the repository changes when you add or remove one.

## In short

| To | Do |
|----|----|
| Add | `npm run new-game <id>`, change the files in `games/<id>/`, then `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. |
| Try | `npm start` (with `APP_ENV=dev` and `ADMIN_TOKEN`), open `/try`, sign in, then **Try solo** or **Try in a room**. |
| Ship | Commit, `git push origin main`, `npm run deploy:dev`, try it on dev, then `npm run deploy:play` (README, "Deploy"). On each server the new game starts hidden. |
| Show | On dev's `/try`, tick **Visible to everyone** for the game. On play: see "Show it". |
| Hide | On dev's `/try`, untick **Visible to everyone**. Takes effect at once. |
| Delete | Hide it, wait until no session plays it, remove `games/<id>/` in a commit, deploy. |

## What a game is

```
games/<id>/
  game.ts       the facts: id, title, instruction, modes, formats, minEntries, roundMs (browser-safe)
  server.ts     the task from a seed, submissions, outcomes, the reveal's views (never in the browser)
  client.ts     the screens: the input, the phone's and the stage's pictures, the words
  bot.ts        a bot that plays a round through legal actions
  view.ts       types of what the browser sees (shared by the three above)
  *.test.ts     the game's own tests
```

The two halves of the contract are `shared/src/game/contract.ts` (the server half and the bot) and
`client/src/kit/contract.ts` (the browser half). Read their comments: they are the reference.

Rules the repository enforces:

- **Answers stay on the server.** Anything that could reveal an answer lives in `server.ts` or in
  files named `*.server.ts`. The client build fails if browser code imports them
  (`client/src/kit/server-only.ts`). `publicTask` and `lockedView` never contain an answer;
  `entryView` and `show` are only sent at the reveal.
- **Games never import each other**, and the foundation never names a game: a test
  (`scripts/boundary.test.ts`) fails otherwise. A game may import from `shared/` and from
  `client/src/kit/`, `client/src/common/` and `client/src/profile/`.
- **The server is authoritative.** The browser sends an input; `submission` checks it (throw
  `PlayerError` to refuse) and returns what is stored. The same seed always gives the same task,
  in the same order.
- **The graphic profile** (`docs/graphic-profile.md`): the 16 colors of the palette and nothing
  else, Jersey 10, whole-number scaling, a 180 x 320 phone and a 320 x 180 stage. HTML screens use
  the palette's CSS variables only (`var(--c-...)`). Original art only.
- **Copy:** short, neutral English, no en dashes.

## Add a game

```sh
npm run new-game -- odd-one-out --title "Odd One Out"
```

In PowerShell npm drops the `--` and the flag name: `npm run new-game odd-one-out "Odd One Out"`
does the same. The id is lower case letters, digits and dashes and becomes the folder name.

The command writes a working game into `games/<id>/` and nothing else: a hidden number from 1 to 9,
the closest guess wins. It plays solo (three steps) and in rooms in both formats, has a bot and
five tests. Change it into your game:

1. **`game.ts`**: the title, the one-line instruction, the modes (`solo`, `room`), the formats a
   room may use (`elimination`, `points`), `minEntries` (the fewest valid entries a round needs to
   mean anything; a Points round with fewer gives nobody points) and `roundMs`. Optional: `countdown: false`
   hides the round's countdown on every screen, for a task with timing of its own (the clock still
   runs on the server, and the phone still stops at its zero); `games/hold-my-chalk/` uses it.
2. **`server.ts`**:
   - `task(seed)`: the whole task, answer included. Use `createRng(seed)` from
     `shared/src/profile/rng.ts`, never `Math.random`.
   - `publicTask(task)`: what every role may see while the round is open.
   - `submission(task, input, state, ctx)`: check the input, return what is stored.
   - `resolve(task, subs)`: an outcome per participant: `{ rank, measure }` where a lower rank is
     better and equal ranks tie, or `null` for "No entry". The format (Elimination or Points), not
     the game, turns outcomes into advancement or points.
   - `lockedView`, `entryView`, `show`: what the owner sees of a locked entry, an entry at the
     reveal, and the round's picture at the reveal.
   - `steps`: the solo steps (a seed and a label each; a practice step opens the next one at once,
     the others open one calendar day after the previous one is finished).
   - Optional, for games with several moves: `start`, `act` (with a private `reply`),
     `privateView`, `progress` (one public word per player for the stage), `checkpoints` (a moment
     that changes everyone's state, like a call at 60 s), `closeEntry` (an entry made at the close
     from an unlocked state), `afterLock` and `resultReady` (solo questions after the lock).
     `games/judge-rule/` uses all of them.
3. **`client.ts`**:
   - `mountInput(host, ctx)`: the input, on three surfaces (`phone`, `pad` for the organizer on the
     control page, `solo`). Call `ctx.lock(input)` once; the foundation sends it and the entry
     counts as locked only after the server says so (`ctx.lockState()`). `ctx.timeLeft()` is the
     phone's own clock (null in solo).
   - `phonePicture` and `stagePicture`: draw the round inside the area you are given, return the
     first free row. `pic.show` is null while the round is played and the game's `show` at the
     reveal.
   - `words`, `entryText`, `entryShort`, `entryLines`, `compare`, `feedback`: the words the
     formats' screens use about your entries. `mountResult` is an optional solo result screen, and
     `partyEntryText` an optional line about a player's own entry for a Party room after the reveal.
   - HTML screens: `client/src/kit/dom.ts` builds them (text always as text). Scope your CSS with
     your own class prefix.
   - `studio` is optional, and a new game does not need it: a chunk with the game's pictures for
     the painted Party studio (the TV stage only). Without it the game plays on the pixel stage.
     It uses the shared studio as it is and brings its own props. The studio's verdict (marks,
     callouts, the overall table, the round in words) is in `client/src/kit/painted-verdict.ts`, and
     the rhythm every reveal shares after its own opening (names in batches, the verdict, the gavel)
     in `client/src/kit/painted-rhythm.ts` (a game may give it a quicker pace). A hook with `wide: true`
     takes the board's whole width while a round is played; the foundation then writes the round, the
     instruction and the count along the top. `games/hold-my-chalk/studio.ts` is a second example.
4. **`bot.ts`**: `play(round)` plays one round with only what a player sees (`round.task` is the
   public task, `round.view()` the bot's private view, `round.act()` an action) and returns the
   input to lock, or null. Its choices must depend only on `round.seed`, `round.skill` and the
   replies it gets, so a round played again gives the same choices.
5. **Tests**: keep `game.test.ts` green and add your own. If the game has an answer key, add a
   test like `games/judge-rule/hidden.test.ts`: the built bundle does not contain it, and no role
   receives it before the reveal.

Then:

```sh
npm test -- games/<id>    # the game's own tests
npm test                  # everything, the boundary test included
npm run typecheck
npm run lint              # npm run format fixes the formatting
npm run build             # fails if browser code imports server-only code
```

## Try it

Start a dev server with an admin token (and an organizer token for ordinary rooms). The Try page, playlists and test
bots exist on dev only:

```sh
npm run build
APP_ENV=dev ORGANIZER_TOKEN=<16+ characters> ADMIN_TOKEN=<16+ characters> npm start
```

Open `http://localhost:8090/try` and sign in with the admin token. The Try page lists every game on
the server, hidden ones too.

- **Pick the task**: a solo step from the list, or **A seed** and a number (empty: a random seed).
- **Try solo** plays it on this page with the game's own input, scoring and result, without a
  clock. **Play this round again** plays the same task again from the start.
- **Try in a room** opens a private Rehearsal room on that seed with server-run test bots (three by
  default, at least enough for a counted round with you). The room uses the Points format when the
  game allows it (one round, then the standings), otherwise Elimination. Open:
  - **Open the controls**: Start, Reveal, and **Play this round again**, which starts the round
    over from the same seed: your moves are cleared and every bot makes the same choices as
    before, so changing only your own input shows exactly what it changes. In Party rooms you can
    also play from the controls (**Play too**, before the start).
  - **Open the stage**: the stage, as on a TV or a stream.
  - **Play on this device**, or the player link on a phone.

A Try is left out of the statistics: solo Try runs are logged only as `try_started` and
`try_finished`, Try rooms are Rehearsal rooms marked `try`.

Other ways to play a game with bots:

- **Test a game** at a real party on dev: start a party from the TV as usual; on "Set up your party"
  switch on **Test a game**, pick the game (hidden ones are listed, marked "(hidden)") and 1, 3 or 10
  rounds. It plays in place of the pack; the host's phone adds test bots. Play has no such switch.

- In any **Rehearsal** room, the control page has **Add test bots**: bots that run inside the
  server and play every round they are in with the round's game bot. Bots added during a game play
  from the next one. Measured rooms never have them.
- `npm run rehearse -- --room <CODE> --viewers 8` joins a Rehearsal room with bots over real
  sockets (see the README), for every game and both presets.

## Show it

A server with a data folder (`LOG_DIR`, the Docker volume) keeps the visibility setting in
`visibility.json` next to the event log. The first start writes it with every game it finds; a
game added later starts **hidden**, so a deploy never shows an unfinished game by accident. Tick
**Visible to everyone** on `/try` to show it. Without a data folder (tests) every game is visible.

Play has no Try page. There a new game stays hidden until its id is added to the list in `visibility.json` in play's data
folder and the server is started again.

To play a game at a party, name it in a pack in `games/packs.json`. The server uses the first pack; every game in it must
play in rooms, for points, and be visible.

Visible means: listed on the home page (solo games) and on dev's `/host`, and new solo steps and new room
sessions can start it.

## Hide it

Untick **Visible to everyone** on `/try`. At once:

- the game is no longer listed on the home page or on `/host`, and `/api/rooms` refuses a
  playlist with it;
- no new session starts it: in an existing room, **Start** and **Play again** are refused with "A
  game in this playlist is hidden now. Create a new room without it.";
- no new solo step opens.

What keeps going:

- a session already running finishes, including the hidden game's rounds later in its playlist;
- a solo step already started can be finished and its result seen;
- its history stays in the event log and on `/stats`;
- the Try page still plays it.

## Delete it

1. Hide it on `/try`, and wait until no room plays it (or accept that the redeploy ends those
   sessions: rooms live in memory).
2. Remove the folder in a commit: `git rm -r games/<id>`.
3. `npm test`, `npm run build`, commit, `git push origin main`, `npm run deploy:dev`, then
   `npm run deploy:play`.

After that the rest of the app works as before. The game's history stays readable: its rounds
stay in `events.jsonl` and on `/stats` (games are shown by their id), solo attempts stay in
`solo.jsonl` without being listed, and its id may stay in `visibility.json` without effect. Never
reuse a deleted game's id for a different game, or its old history would read as the new game's.
