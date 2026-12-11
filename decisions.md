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
- **`docs/reference/` is ignored by git and Docker.** It holds source art, which the sprite build turns into committed TypeScript grids; the landing repository treats its reference folder the same way. A fresh clone builds from the committed grids; the conversion (and its palette check) runs wherever the PNGs are present.
