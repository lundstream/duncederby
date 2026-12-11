# Plan

Work items from the build prompt, in order, with the three additions that arrived during item 1
(confirmed cuts only, late joiners, the deciding reveal). Status: todo, in progress, done.

| # | Item | Status |
|---|------|--------|
| 1 | Repository foundation: workspaces, TypeScript, Biome, Vitest, CLAUDE.md, decisions.md, plan.md, README | done |
| 2 | Graphic profile and Half Baked copied from the landing repository, tests passing here | done |
| 3 | Rules engine in shared (places, ranking, privilege, final, advanceGame) with exhaustive tests | done |
| 4 | Server: rooms, phases, clock, scoring, reconnects, limits, health endpoint | done |
| 5 | Host screen (320 x 180) | done |
| 6 | Phone screen (180 x 320) | todo |
| 7 | Cast sprites: build script from the reference PNGs, dunce cap overlay, Chat figure, specimen page | todo |
| 8 | Event log and statistics page | todo |
| 9 | Simulation (`npm run sim -- N`) | todo |
| 10 | Verification and delivery: tests, build, Docker, headless browser pass, docs/verification.md | todo |

## Additions (second message)

1. Only confirmed cuts can advance; places capped by remaining viewers; one viewer left goes to the final; nobody cut replays the round on a new cake ("Nobody cut · new cake").
2. Late joiners spectate with "Spectating · You play next game" and play from the next game; kept apart in the log and the statistics.
3. The reveal of the last qualifying round, and any reveal with 8 or fewer viewers cutting, draws every viewer's cut line on the cake with the advancing line marked.
