# AGENTS.md

A Windows kneeboard for JTAC briefs. User-facing behaviour is in `README.md`; this file is what
you need to change the code safely. The code has almost no comments — read it, and treat the tests
as the specification.

## Stack and layout

- `electron/` — Electron main process. `main.js` (host: cards, briefs, settings, window), `workspace.js` (missions, cards, undo/redo), `briefs.js` (built-in briefs and the live registry of custom ones), `config.js` (validated settings), `board.js` (write history helpers), `windows.js`, `preload-board.js`.
- `build/icon.png` — the app and installer icon (512 px).
- `ui/` — plain HTML/CSS/JS: `kneeboard.html` + `board.js` (the board, layout editor, brief picker) and `settings.html` + `settings.js`. `common.js` holds icons and the `window.UI` helpers.
- `tests/e2e/` — real Electron main process with hidden windows.

## Commands

```
npm test                  # electron/tests/*.js
npm run test:acceptance   # tests/e2e
npm start                 # run from source
npx electron-builder --win
```

The packaged app runs from `resources\app.asar`; a loose `resources\app\` folder is ignored by
Electron. Verify a deploy by extracting the asar (`node_modules\.bin\asar extract <asar> <tmp>`)
and diffing it against `electron/` and `ui/`. Never run `asar extract-file` from the repo root —
it overwrites files in the working directory.

## How it fits together

- **Briefs.** `electron/briefs.js` `BUILTIN` defines the built-in briefs (rows: key, number, label, guide placeholder, kind `text` / `number` / `location`). `BRIEFS`, `IDS` and `NAMES` are live objects rebuilt by `apply` / `save` / `drop`; `workspace.js` shares `IDS` and `NAMES`, so never copy them. Row keys are unique across built-in briefs.
- **Custom briefs and edited layouts** live in `briefs.json` (`stored()`); `sanitize` caps rows and repairs keys and numbers. New rows get `x<n>` keys from a per-brief counter (`seq`) that never reuses a key, so a removed row cannot bring old text back.
- **Host calls.** The kneeboard talks to `main.js` through `window.host` (`preload-board.js`) → `HOST` in `main.js` (allow-listed, arguments size-checked, sender checked by `windows.trustedSender`). The host pushes state back with `toBoard(fn, ...)` → `window.JTAC` in `ui/board.js`.
- **Cards.** `workspace.js` keeps writes per card with an undo/redo stack (`commit`, `undo`, `redo`, `edit`); `main.js` saves `boards.json` atomically after every change. Cards of a removed brief are dropped on load (`restore`); values on a removed row are kept.
- **Compact / classic layout.** The layout follows the window width: `board.js` `narrowQuery` (≤ 760 px, the same breakpoint as the small-width rules in `board.css`) puts `body.narrow` on the board: `.narrow` rules, the `#strip` tabs (`renderTabs`, also the drag region), `.narrow-only` elements, capitals on input (`upper`) and `fit()`, which steps `--fit` down until `#canvas` stops scrolling. Rows keep the classic styles. The window moves and resizes freely and `kneeboard.bounds` is saved; `HOST.window('compact' | 'full')` → `windows.compactBounds` / `fullBounds`. No saved bounds opens compact.
- **Layout editor.** `board.js` `openLayout` / `saveLayout` → `HOST.saveBrief` / `resetBrief` / `deleteBrief` → `showActiveCard()` re-sends everything.
- Text from layouts is escaped before it goes into `innerHTML` (`esc` in `board.js`).
- **Smart check-in (experimental, `config.smart.enabled`, off by default).** Off must behave exactly as without it. On:
  - `main.js` `ensureBlank` keeps one always-there check-in (`card.context.blank`), and `HOST.saveCheckIn` copies it to a card named after the callsign and empties it. `workspace.addCard` never copies `blank`.
  - Card context carries `aircraft` (the callsign row, `__callsign` in `board.js`) and `cas`. Writes carry `at` (HHMM, used for "Written … · until …" via `workspace.playtimeEnd`). `cleanContext` / `cleanWrites` must keep all three or the data is lost on restart.
  - `remember` keeps each callsign's N / O / C in `config.smart.roster` ("Last time"). `pushSmart` → `setSmart` sends the picks, CAS aircraft, laser codes, threats and abort codes; `renderSmart` puts them under the row where they are used (`MARK_ROW`, `REMARKS_ROW`), one line each.
  - Tabs and the card list are grouped (`GROUPS` in `board.js`).

- **Pilot mode (`config.role` = `pilot`, JTAC by default).** Settings: role, your callsign (`callsigns.aircraft`), JTAC callsigns (`pilot.jtacs`, the first also becomes `callsigns.mine`). The kneeboard shows the pilot bar (`#listen`, `renderListen` in `board.js`) and main opens the always-on-top pill (`windows.createPill`, `ui/pill.html`), which may only call `listen` (`handleHost`). `HOST.listen(toggle | label | jtac)` keeps `listening` in main and pushes `setListen` to both. A stop runs `listen.fill`, which turns a result into cards; the speech engine is not wired in yet, so the result is `listen.SAMPLE`. Unsure rows get `.field.unsure` (caution).

## Behaviour pinned by tests

- Built-in definitions, unique row keys, row labels — `test_briefs.js`.
- Custom briefs: sanitising, key counter, reset, delete with cards — `test_custom_briefs.js`.
- Workspace restore, add / remove / duplicate, edit, undo / redo — `test_workspace.js`, `test_board.js`.
- Pilot mode: `test_listen.js`, role and JTAC list in `test_config.js`, the whole flow in `runPilot` (`electron-acceptance.js`).
- Config validation; unknown settings are dropped; smart settings and roster — `test_config.js`.
- Smart check-in: write times, CAS mark and the blank flag survive a restart, playtime end, copies never blank — `test_workspace.js`; the whole flow on and off — the smart section of `electron-acceptance.js`.
- The whole app: typing saves on blur, undo / redo / clear, compact layout (tabs, fit, capitals, clear, free resize, compact / full size), read mode, copy, layout editor, make-your-own, delete, settings, restart persistence — `tests/e2e/electron-acceptance.js`.

## Things that are easy to break

- **UI pages are a finished design.** Match the existing tokens and components in `ui/*.css`; don't restyle.
- Config is validated in `electron/config.js` `validate()`; add a default and a validation rule for any new setting, never hardcode preferences. Unknown top-level keys are deleted on load.
- `JTAC_DATA_DIR` redirects the data folder; `JTAC_NO_SHOW=1` starts without showing windows.

## Environment notes (Windows)

- Write JSON/config files as UTF-8 **without** BOM.
- `package.json` scripts: `test` uses forward slashes; `test:acceptance` has escaped backslashes. Validate with `node -e "require('./package.json')"` after editing.
- The app is single-instance: close it before testing a new build.

## Workflow

Keep code comment-free unless a line would genuinely mislead without one. Commit each change
with a message saying what and why, run `npm test` first, and push.
