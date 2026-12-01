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
- **Cards.** `workspace.js` keeps writes per card with an undo/redo stack (`commit`, `undo`, `redo`, `edit`); `main.js` saves `boards.json` atomically after every change. Cards of a removed brief are dropped on load (`restore`); values on a removed row are kept until the app closes (`restore` drops rows the brief no longer has).
- **Compact / classic layout.** The layout follows the window width: `board.js` `narrowQuery` (≤ 760 px, the same breakpoint as the small-width rules in `board.css`) puts `body.narrow` on the board: `.narrow` rules, the `#strip` tabs (`renderTabs`, also the drag region), `.narrow-only` elements, capitals on input (`upper`) and `fit()`, which steps `--fit` down until `#canvas` stops scrolling. Rows keep the classic styles. The window moves and resizes freely and `kneeboard.bounds` is saved; `HOST.window('compact' | 'full')` → `windows.compactBounds` / `fullBounds`. No saved bounds opens compact.
- **Layout editor.** `board.js` `openLayout` / `saveLayout` → `HOST.saveBrief` / `resetBrief` / `deleteBrief` → `showActiveCard()` re-sends everything.
- Text from layouts is escaped before it goes into `innerHTML` (`esc` in `board.js`).
- **Smart check-in (experimental, `config.smart.enabled`, off by default).** Off must behave exactly as without it. On:
  - `main.js` `ensureBlank` keeps one always-there check-in (`card.context.blank`), and `HOST.saveCheckIn` copies it to a card named after the callsign and empties it. `workspace.addCard` never copies `blank`.
  - Card context carries `aircraft` (the callsign row, `__callsign` in `board.js`) and `cas`. Writes carry `at` (HHMM, used for "Written … · until …" via `workspace.playtimeEnd`). `cleanContext` / `cleanWrites` must keep all three (and `set` / `target`, which tie the cards of one multi-target 9-line together) or the data is lost on restart.
  - `remember` keeps each callsign's N / O / C in `config.smart.roster` ("Last time"). `pushSmart` → `setSmart` sends the picks, CAS aircraft, laser codes, threats and abort codes; `renderSmart` puts them under the row where they are used (`MARK_ROW`, `REMARKS_ROW`), one line each.
  - Tabs and the card list are grouped (`GROUPS` in `board.js`).

- **Pilot mode (`config.role` = `pilot`, JTAC by default).** Settings: role, your callsign (`callsigns.aircraft`), JTAC callsigns (`pilot.jtacs`, the first also becomes `callsigns.mine`). The kneeboard shows the pilot bar (`#listen`, `renderListen` in `board.js`) and main opens the always-on-top pill (`windows.createPill`, `ui/pill.html`), which may only call `listen` (`handleHost`). `HOST.listen(toggle | label | jtac)` keeps `listening` in main and pushes `setListen` to both. A stop runs `parse` (`electron/parse.js`: sections by "advise ready for" markers and their mishearings, game plan fields, 9-line typed fields + gaps, several targets split by ordinals (`targets`: rows 4-6 per target, the rest shared), corrections, remarks) on the heard text, then `listen.fill` turns the result into cards. The heard text comes from the speech sidecar: `electron/speech.js` spawns `speech/listen.py` (dev: `speech/.venv`; packaged: `resources/speech/jtac-speech.exe`, frozen by `speech/jtac-speech.spec` with PyInstaller and shipped through `build.extraResources`; `JTAC_SPEECH_CMD` overrides, the e2e uses `tests/e2e/mock-speech.js`). JSON lines: `config`, `warm`, `start`, `stop {save}`, `file {path}` → `ready`, `model`, `heard`, `file`, `error`. It keeps `bufferSec` of loopback audio in memory, saves a recording (wav + `.heard.json`) only when `keepClips`, and transcribes with faster-whisper large-v3-turbo, `vad_filter` off (VAD cut real briefs). The installer has no CUDA libraries, so it runs on the CPU (about 12 s for a 37 s brief); models download to `<data>/models` on first use. Whisper invents words over silence: the sidecar skips recordings under 2 s or near-digital silence, and `normalise` drops the known phrases. Unsure rows get `.field.unsure` (caution). `pilot.pill` shows the pill, always top middle (`windows.pillBounds`); `bufferSec` and `keepClips` drive the sidecar (the model is picked by the sidecar: large-v3-turbo on a GPU or 8+ cores, small.en otherwise or once turbo runs slower than 0.6× real time); `alwaysListen` and `onlyMine` are stored and not used yet.
- **Targets side by side.** Cards of one multi-target 9-line share `context.set`; `pushTargets` (main, after every `pushCards`) sends them as `setTargets`. `renderTargets` in `board.js` hides rows that differ and puts them in one column per target (`#targets`); rows that are the same stay single and an edit there goes to every target (`idsFor`). Compact keeps one target per tab; duplicating a card drops `set` / `target`.
- **Listen to (`pilot.audioApp`).** `speech/capture.cs` (C# 5, built with the csc that ships with Windows into `speech/bin`, bundled into the frozen sidecar) lists apps playing sound and records one app with Windows process loopback. `listen.py` `Capture.watch` follows that app (re-found every 3 s across restarts); while it is not running everything is heard (`source` event → Settings text). Mouse buttons for the keys are watched by `capture.exe buttons` (a low-level hook in its own process: a hook inside the Python sidecar stalled every click on the PC while Whisper ran). The sidecar runs at below-normal priority on half the cores so the game keeps running.
- **Real time (experimental, `pilot.realtime`, off by default: off transcribes the whole recording after Stop).** `listen.py` `Live` transcribes the recording while it runs: every 24 s of new audio it keeps all finished segments (the last may be cut mid-word, so it waits) and drops words repeated at the seam; Stop transcribes only the rest. Whisper costs the same for any piece up to 30 s, so pieces stay long and the slow-PC check judges per 30 s block.
- **Reports.** Settings > Send a problem and Review > Share this recording → `HOST.makeReport(name?)` → `electron/report.js`: a zip on the Desktop with pc.txt, graphics.txt, app.log (last 3000 lines), config.json and the recording shrunk to 16 kHz mono (`shrinkWav`) with its .heard / .review json. `hostLog` records each Record, what was heard and keys Windows refused.
- **The island (pill).** `ui/pill.html` is a Dynamic-Island style pill at the top middle: a left-right dial over the filled briefs (`islandView` / `dialCards` in main, `HOST.listen('card', ±1)`), the JTAC and Record. After a Record that filled something, `listening.shown` opens the brief: the pill grows right with the game plan and the brief hangs below; the page reports its size (`listen('size')`) and main resizes the see-through window, which ignores the mouse except over the island (`listen('hover')`). Guessed rows (`parse` `options`) queue in `listening.questions` and are asked inside the brief; `HOST.listen('pick', 0 | 1 | -1)` answers, and with nothing left to ask pick 1 steps back through the briefs on the dial and pick 2 hides the brief. The dial goes round (past the last brief comes the first), and turning it to a brief opens that brief; only hide (pick 2 or the hide button) closes it. The island uses the app colours (`ui/shared.css`). `registerKeys` binds `pilot.keys` with `globalShortcut`: record always in pilot mode, pick 1 / 2 (default ← / →, plain arrows allowed only for these) only while the brief or a question shows.
- **First-run setup.** `config.setupDone` false → `pushKneeboardState` sends `setSetup` and `board.js` opens `#setup`: role, callsign (+ JTACs), keys and pill (pilots only), text size. Done or Set up later saves `setupDone: true`. `UI.captureKey` (`common.js`) turns a key press into an accelerator for Settings and the setup.
- **Updates.** `checkForUpdate` (electron-updater, public repo from `build.publish`) runs on start when `checkUpdates` is on and only in the packaged app; `HOST.update(now | later | check)`; the offer bar is `#update` (`setUpdate`). Releases must carry the exe, its `.blockmap` and `latest.yml`.

## Behaviour pinned by tests

- Built-in definitions, unique row keys, row labels — `test_briefs.js`.
- Custom briefs: sanitising, key counter, reset, delete with cards — `test_custom_briefs.js`.
- Workspace restore, add / remove / duplicate, edit, undo / redo — `test_workspace.js`, `test_board.js`.
- Parser: `test_parse.js` (real clip transcripts reviewed by ear + edge cases: corrections, disregard, spoken digits, chatter fills nothing), fuzzed in `test_fuzz.js`.
- Speech sidecar: a Stop keeps exactly its own audio even when the next Record starts first — `speech/test_listen.py` (run with the venv python).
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
