# JTAC Helper

A Windows kneeboard for joint terminal attack controllers in Arma and other milsim games. Pick a
brief, type each line, then read it back or copy it out. Everything stays on your PC: no account,
no internet, no telemetry.

## Install

1. Download the **`.exe`** under *Assets* on the
   [latest release](https://github.com/cagboi5555555-ship-it/jtac-helper/releases/latest).
2. Run it. Windows may say *"Windows protected your PC"* because the app is not code-signed:
   click **More info → Run anyway**.
3. Pick a folder (or keep the default) and finish. JTAC Helper starts from the Start menu and the
   desktop shortcut.

**Update:** download the new installer and run it over the old one. Your cards, briefs and
settings are kept.
**Uninstall:** Windows Settings → Apps → JTAC Helper. Your data stays in `%APPDATA%\JTAC Helper`
until you delete that folder.

Windows 10 or 11, 64-bit.

## Use it

- It opens as a narrow strip on the right edge of your second monitor (or your only monitor).
  Move and resize it anywhere. Under 760 px wide the cards are tabs along the top, text is typed
  in capitals and the whole card fits without scrolling. Drag it wider for the full layout with a
  sidebar.
- Click a row and type. **Enter** goes to the next row. Each empty row shows a short guide.
- Aircraft and controller callsigns sit above the rows and fill the opening line
  ("EAGLE 1-1, VOODOO 2-2, 9-line."). Set your defaults in **Settings**.
- **Read** shows the whole brief large for reading to the aircraft. **Copy** puts it on the
  clipboard as plain text.
- **Clear** empties a card; **Ctrl+Z** brings it back. **Ctrl+Shift+Z** redoes.
- **Ctrl+N** or **+** makes a new card. The **⋯** menu has duplicate, delete, edit layout, and
  compact / full size.

## Briefs

| Card | Rows |
|---|---|
| Aircraft check-in | M N P O P C A — mission number, number & type, position & altitude, ordnance, playtime, capabilities, abort code |
| Situation update | T E F A C H R — threat, enemy, friendly, artillery / indirect fire, clearance authority, hazards, remarks & restrictions |
| CAS 9-line | 1 IP / BP · 2 heading / offset · 3 distance · 4 target elevation · 5 target description · 6 target location · 7 mark type / terminal guidance · 8 friendlies · 9 egress · R remarks & restrictions |
| CCA 5-line | 1 observer / warning order · 2 friendly location / mark · 3 target location · 4 target description / mark · 5 remarks |
| HLZ BRIEF M | 1 LZ location · 2 LZ mark · 3 LZ is / hazards · 4 enemy situation · 5 friendly situation · 6 remarks |
| HLZ BRIEF A | 1 HLZ location · 2 marker type · 3 obstacles / hazards · 4 friendly sitrep · 5 enemy sitrep (green / orange / red) · 6 remarks & restrictions |
| HLZ BRIEF N | 1 HLZ location + name · 2 landing heading / direction · 3 formation · 4 winds (call at 30 seconds out) · 5 chalk · 6 hazards · 6 enemy (green / orange / red, SALTA) |
| FRP brief | 1 identification · 2 approach / departure · 3 site · 4 threats · 5 marking · 6 remarks / restrictions |
| Call for fire | 1 warning order · 2 target location · 3 target description · 4 method of engagement · 5 method of fire and control · + adjust · + end of mission |
| 9-line MEDEVAC | lines 1–9, then MIST |

## Make it yours

**⋯ → Edit layout** renames a brief, changes its opening line, and renames, reorders, adds or
removes rows. Each row has a guide (the hint in the empty row) and a type: text, grid or numbers.
**Reset to default** puts a built-in brief back. **+ → Make your own brief** builds a new card type
the same way; **Delete brief** removes one you made, with its cards. Text on a row you removed stays
in the card and comes back if you put the row back before closing the app.

## Smart check-in (experimental)

Off by default; turn it on in **Settings**. The **Check-in** tab is always there: write the
callsign, mark **CAS**, click the ordnance and capability picks (your own lists, set in Settings),
then **+ Save as new aircraft**. The aircraft gets its own tab and Check-in empties for the next
one. Each callsign is remembered ("Last time" fills its type, ordnance and capabilities). The
5-line and 9-line show each CAS aircraft and its ordnance under line 1, laser codes under the mark
line, and threats and abort codes under remarks.

## Pilot mode (preview)

Settings → **I am the: Pilot**. Add your callsign and the JTACs who call you in. A **Record** bar appears on the kneeboard and a small pill sits top middle, on top of the game. Press Record when a brief starts and Stop when it ends; the game plan and 9-line fill in, unsure rows are marked yellow, and **What I heard** shows the transcript. Click the JTAC name to switch JTAC. Something wrong? **Settings → Send a problem → Make report** puts one file on your Desktop; drag it into Discord. A single recording: **Review → Share this recording**. **Recordings → Add recording…** takes anyone's WAV clip, turns it into text and lists it for review. Speech recognition runs on your PC: the first start downloads the speech model (about 1.6 GB), and a 30 s brief takes about 10 s to turn into text.

## Settings

- **Mission identity:** JTAC or Pilot, your callsign, the JTACs who call you in.
- **Smart check-in** (experimental).
- **Pilot:** show or hide the pill, keys for Record and the two picks. Speech: audio kept before you press (so Record can come after the brief starts), keep recordings. The speech model is picked for your PC by itself. Always listening and only my briefs are saved for later.
- **App:** text size, start with Windows, check for updates on start, **Check now**, **Open data folder** (for backups).

## Your data

Everything is in `%APPDATA%\JTAC Helper`:

- `boards.json` — your cards
- `briefs.json` — your own briefs and edited layouts
- `config.json` — callsigns, window and view settings (edit only with the app closed)
- `app.log` — start, close and layout events

Files are written safely (a crash cannot leave half a file). If a file is damaged, the app starts
clean and keeps the original next to it as `<name>.broken-<time>`.

## Build from source

Node.js 20 or newer.

```
npm install
npm start                    # run from source
npm test                     # unit tests
npm run test:acceptance      # drives the real app with hidden windows
npx electron-builder --win   # installer in build-out\
```

`AGENTS.md` explains how the code fits together.

## License

MIT — see [LICENSE](LICENSE). Fonts: Hanken Grotesk and JetBrains Mono, SIL Open Font License
(`ui/fonts`).
