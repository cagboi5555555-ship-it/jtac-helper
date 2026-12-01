'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const workspace = require('../../electron/workspace');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually(check, label, timeout = 8000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    try { last = await check(); if (last) return last; } catch (_) { }
    await wait(40);
  }
  throw new Error(`timed out: ${label}${last ? ` (${last})` : ''}`);
}
async function screenshot(win, name) {
  const dir = process.env.JTAC_E2E_ARTIFACTS;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  let png = Buffer.alloc(0);
  for (let attempt = 0; attempt < 10 && !png.length; attempt += 1) {
    await wait(attempt ? 150 : 40);
    png = (await win.webContents.capturePage()).toPNG();
  }
  if (!png.length) throw new Error(`capturePage returned an empty image for ${name}`);
  fs.writeFileSync(path.join(dir, name), png);
}
async function page(win, code) { return win.webContents.executeJavaScript(code, true); }
async function waitForKneeboard(win) {
  await eventually(() => page(win, "document.readyState === 'complete' && !!window.JTAC && !!document.querySelector('#fields')"), 'kneeboard renderer');
}
async function waitForSettings(win) {
  await eventually(() => page(win, "document.readyState === 'complete' && !!window.JTAC && !!document.querySelector('#page-identity')"), 'settings renderer');
}
const fieldCount = (win, n) => eventually(() => page(win, `document.querySelectorAll('.field').length === ${n}`), `${n} fields`);
const SET = "const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };";

const makeRecon = (board) => page(board, `(() => { ${SET}
  set(document.querySelector('#layout-name'), 'Recon Report');
  set(document.querySelector('#layout-rows .l-label'), 'Where');
  document.querySelector('#layout-rows .l-kind').value = 'location';
  document.querySelector('#layout-rows .l-kind').dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#layout-add').click();
  set(document.querySelectorAll('#layout-rows .l-label')[1], 'What');
  document.querySelector('#layout-save').click();
  return true; })()`);

async function runRestart(api) {
  const board = api.boardWindow();
  await waitForKneeboard(board);
  const mine = api.activeCard();
  assert.ok(mine.type.startsWith('my-recon-report'), 'the app reopens on the card it was left on');
  assert.strictEqual(workspace.valueOf(mine, 'x1'), 'Grid 04924', 'typed text survives a restart');
  await eventually(() => page(board, "document.querySelectorAll('.field').length === 2 && document.querySelector('.field[data-key=x1] .field-input').value === 'Grid 04924'"), 'the custom brief reloads with its text');
  assert.strictEqual(api.config().callsigns.mine, 'VOODOO 2-2', 'callsigns survive a restart');
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'the chosen view survives a restart');
  assert.deepStrictEqual(Object.keys(api.config()).sort(), ['callsigns', 'checkUpdates', 'kneeboard', 'pilot', 'role', 'setupDone', 'smart', 'startWithWindows', 'version', 'workspace'], 'no voice settings are kept');
}

async function runPilot(api, board) {
  const keep = api.activeCard().id;
  api.host.openSettings();
  await waitForSettings(board);
  assert.strictEqual(await page(board, "document.querySelector('#row-jtacs').hidden"), true, 'JTAC mode hides the JTAC list');
  await page(board, `(() => { document.querySelector('[data-role=pilot]').click(); const t = document.querySelector('#jtacs'); t.value = 'voodoo 2-2\\nnarco'; t.dispatchEvent(new Event('change')); return true; })()`);
  await eventually(() => api.config().role === 'pilot' && api.config().pilot.jtacs.join() === 'VOODOO 2-2,NARCO', 'pilot role and JTAC list are saved');
  assert.strictEqual(await page(board, "document.querySelector('#aircraft-label').textContent"), 'Your callsign', 'pilot mode relabels the aircraft callsign');
  await screenshot(board, 'settings-pilot.png');
  assert.strictEqual(await page(board, "!document.querySelector('#page-pilot').hidden && !document.querySelector('#nav-pilot').hidden"), true, 'pilot settings show in pilot mode');
  await page(board, "document.querySelector('#pilot-always').click(); document.querySelector('#pilot-buffer [data-value=\"30\"]').click(); document.querySelector('#text-scale [data-value=\"1.2\"]').click(); document.querySelector('#start-windows').click(); true");
  await eventually(() => { const c = api.config(); return c.pilot.alwaysListen && c.pilot.bufferSec === 30 && c.kneeboard.presentation.textScale === 1.2 && c.startWithWindows; }, 'pilot, speech and app settings are saved');
  await page(board, "document.querySelector('#pilot-keys [data-key=record]').click(); true");
  await page(board, "new Promise(r => setTimeout(() => { window.dispatchEvent(new MouseEvent('mousedown', { button: 3 })); r(true); }, 50))");
  await eventually(() => api.config().pilot.keys.record === 'Mouse4', 'a mouse side button can be the Record key');
  await page(board, "document.querySelector('#pilot-keys [data-key=pick1]').click(); true");
  await page(board, "new Promise(r => setTimeout(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '5', code: 'Numpad5', ctrlKey: true })); r(true); }, 50))");
  await eventually(() => api.config().pilot.keys.pick1 === 'Ctrl+num5', 'a key combination can be a pick key');
  assert.strictEqual(await page(board, "document.querySelector('#pilot-keys [data-key=record]').textContent"), 'Record · Mouse4');
  await page(board, "document.querySelector('#pilot-keys [data-key=pick2]').click(); true");
  await page(board, "new Promise(r => setTimeout(() => { window.dispatchEvent(new MouseEvent('mousedown', { button: 3 })); r(true); }, 50))");
  await eventually(() => api.config().pilot.keys.pick2 === 'Mouse4' && api.config().pilot.keys.record === '', 'a key given to another job moves there: one key, one job');
  api.host.saveConfig({ pilot: { keys: { record: 'Mouse4', pick1: 'Ctrl+num5', pick2: 'Right' } } });
  await page(board, "document.querySelector('#pilot-keys [data-key=pick2]').click(); true");
  await page(board, "new Promise(r => setTimeout(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW' })); r(true); }, 50))");
  await eventually(() => page(board, "document.querySelector('#toast').textContent.startsWith('Add Ctrl or Alt')"), 'a plain game key is refused');
  assert.strictEqual(api.config().pilot.keys.pick2, 'Right', 'and not saved');
  api.host.saveConfig({ pilot: { keys: { record: '', pick1: '', pick2: '' } } });
  await page(board, "document.querySelector('[data-page=app]').click(); true");
  await screenshot(board, 'settings-app.png');
  await page(board, "document.querySelector('[data-page=pilot]').click(); true");
  await screenshot(board, 'settings-pilot-section.png');
  await page(board, "document.querySelector('#check-now').click(); true");
  await eventually(() => page(board, "document.querySelector('#toast').textContent === 'Updates only work in the installed app.'"), 'Check now answers in the dev build');
  api.host.saveConfig({ startWithWindows: false });
  api.host.setViewPreferences({ textScale: 1 });
  api.host.closeSettings();
  await waitForKneeboard(board);
  await eventually(() => page(board, "!document.querySelector('#listen').hidden && document.querySelector('#listen-jtac').textContent === 'VOODOO 2-2'"), 'the pilot bar shows with the first JTAC');
  const pill = await eventually(() => api.pillWindow(), 'pilot mode opens the pill');
  const wa = require('electron').screen.getDisplayMatching(pill.getBounds()).workArea, pb = pill.getBounds();
  assert.ok(Math.abs(pb.x + pb.width / 2 - (wa.x + wa.width / 2)) <= 1, 'the pill sits top centre');
  await eventually(() => page(pill, "document.readyState === 'complete' && document.querySelector('#record').textContent === 'Record'"), 'pill renderer');
  await page(pill, "document.querySelector('#jtac').click(); true");
  await eventually(() => page(board, "document.querySelector('#listen-jtac').textContent === 'NARCO'"), 'the pill switches JTAC');
  await page(board, "document.querySelector('#record').click(); true");
  await eventually(() => page(pill, "document.querySelector('#record').textContent === 'Stop' && document.querySelector('.pill.recording')"), 'Record on the board starts the pill too');
  await page(board, "[...document.querySelectorAll('#listen-labels .pick')].find(b => b.textContent === '9-line').click(); true");
  await eventually(() => page(pill, "document.querySelector('#state').textContent.endsWith('9-line')"), 'the label shows on the pill');
  await screenshot(pill, 'pill-recording.png');
  const before = api.activeCard().writes.length;
  await page(pill, "window.host.editLine && window.host.editLine('ci1', 'FROM PILL'); true");
  await wait(200);
  assert.strictEqual(api.activeCard().writes.length, before, 'the pill cannot change cards');
  await page(pill, "document.querySelector('#record').click(); true");
  await eventually(() => api.activeCard().type === 'casNineLine' && workspace.valueOf(api.activeCard(), 'n6') === 'Grid VC 150 141', 'stopping fills the 9-line and opens it');
  assert.ok(api.activeCard().name.startsWith('NARCO · '), 'the card is named after the JTAC and the time');
  assert.strictEqual(workspace.valueOf(api.activeCard(), 'gp1'), 'Type 2', 'the game plan is on the same card');
  await eventually(() => page(board, "!document.querySelector('#plan').hidden && document.querySelector('#plan-fields input[data-key=gp1]').value === 'Type 2'"), 'the game plan strip shows on the 9-line');
  await page(board, "(() => { const i = document.querySelector('#plan-fields input[data-key=gp4]'); i.value = '30 s'; i.dispatchEvent(new Event('change')); return true; })()");
  await eventually(() => workspace.valueOf(api.activeCard(), 'gp4') === '30 s', 'the game plan strip saves');
  await eventually(() => page(pill, "document.querySelector('#plan').textContent.endsWith('30 s')"), 'and the island shows it');
  assert.ok(!workspace.mission(api.workspace()).cards.some((c) => c.type === 'gamePlan' && c.name.startsWith('NARCO')), 'no separate game plan card');
  assert.strictEqual(await page(board, "[...document.querySelectorAll('.card-item .card-title')].some(e => e.textContent === 'MEDEVAC 1' || e.textContent === 'Game plan 1')"), true, 'pilots see every brief');
  await eventually(() => page(board, "document.querySelector('.field[data-key=n5]').classList.contains('unsure') && !document.querySelector('#heard-toggle').hidden"), 'unsure rows are marked and the transcript is offered');
  await eventually(() => page(board, "document.querySelector('.field[data-key=n1]').classList.contains('fold') && document.querySelector('.field[data-key=n1] .field-number').textContent === '1–3' && document.querySelector('.field[data-key=n2]').hidden && document.querySelector('.field[data-key=n3]').hidden"), 'lines 1-3 N/A fold into one row');
  await page(board, "document.querySelector('.field[data-key=n1] .field-input').dispatchEvent(new FocusEvent('focus')); true");
  assert.strictEqual(await page(board, "!document.querySelector('.field[data-key=n2]').hidden"), true, 'editing opens the folded rows');
  await page(board, "document.querySelector('.field[data-key=n1] .field-input').dispatchEvent(new FocusEvent('blur')); true");
  await page(board, "document.querySelector('#heard-toggle').click(); true");
  await screenshot(board, 'pilot-nine-line.png');
  await eventually(() => page(pill, "!document.querySelector('#ask').hidden && document.querySelector('#opt0 span').textContent === 'Enemy squad' && document.querySelector('#opt1 span').textContent === 'Enemy squad, says element'"), 'the pill asks which reading was heard');
  assert.ok(pill.getBounds().height > 100, 'the pill grows while it asks');
  await wait(600);  // the island springs open over half a second
  await screenshot(pill, 'pill-asking.png');
  await page(pill, "document.querySelector('#opt0').click(); true");
  await eventually(() => workspace.valueOf(api.activeCard(), 'n5') === 'Enemy squad' && page(pill, "document.querySelector('#ask').hidden && document.querySelector('#stage.open') && [...document.querySelectorAll('.row span')].some(e => e.textContent === 'Grid VC 150 141') && document.querySelector('.row b').textContent === '1–3'"), 'a pick fills the row and the brief stays on the island');
  assert.ok(await page(pill, "document.querySelector('#plan').textContent.includes('Type 2') && document.querySelector('.it.on')?.textContent.startsWith('9-line')"), 'the island shows the game plan and the 9-line on the dial');
  assert.ok(pill.getBounds().width > 500 && pill.getBounds().height > 200, 'the island grows right and down');
  assert.ok(pill.getBounds().x + pill.getBounds().width <= wa.x + wa.width, 'the island never reaches past the screen edge');
  await wait(600);
  await screenshot(pill, 'pill-brief.png');
  const shownCard = api.activeCard().id;
  api.host.listen('pick', 0);
  await eventually(() => api.activeCard().id !== shownCard && page(pill, "document.querySelector('#stage.open')"), 'pick 1 steps back through the briefs on the dial');
  api.host.listen('pick', 1);
  await eventually(() => pill.getBounds().height === 44 && pill.getBounds().width === 340, 'hiding the brief shrinks the island back');
  await page(pill, "document.querySelector('#drum').dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true })); true");
  await eventually(() => page(pill, "document.querySelector('#stage.open')") && pill.getBounds().height > 200, 'turning the dial to a brief opens it again');
  api.host.listen('hide');
  await eventually(() => pill.getBounds().height === 44, 'hide closes it');
  api.host.selectCard(shownCard);
  await eventually(() => page(board, "!document.querySelector('.field[data-key=n5]').classList.contains('unsure')"), 'the picked row is no longer unsure');
  await page(board, "(() => { const a = document.querySelector('.field[data-key=n9] .field-input'); a.value = 'Egress typed'; a.dispatchEvent(new Event('input')); return true; })()");
  api.host.listen('card', 1);
  await eventually(() => workspace.valueOf(api.cardById(shownCard), 'n9') === 'Egress typed', 'a row being typed is kept when the island turns the card');
  api.host.listen('hide');
  api.host.selectCard(shownCard);
  await eventually(() => page(board, "document.querySelector('.field[data-key=n9] .field-input').value === 'Egress typed'"), 'and shows when the card is back');
  await eventually(() => page(board, "getComputedStyle(document.querySelector('#listen-state')).display !== 'none' && document.querySelector('#listen-state').textContent.length > 0"), 'the Record bar shows its note when not recording');
  api.host.saveConfig({ pilot: { keys: { record: 'F9', pick1: 'nope', pick2: '' } } });
  assert.deepStrictEqual(api.config().pilot.keys, { record: 'F9', pick1: 'Left', pick2: 'Right' }, 'only real keys are kept; no pick keys at all falls back to the arrows');
  api.host.saveConfig({ pilot: { keys: { record: '', pick1: '', pick2: '' } } });
  board.setSize(480, 1000);
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'compact pilot view');
  await screenshot(board, 'pilot-narrow.png');
  board.setSize(1280, 720);
  const recDir = path.join(process.env.JTAC_DATA_DIR, 'recs');
  fs.mkdirSync(recDir, { recursive: true });
  const wav = Buffer.alloc(44 + 16000); wav.write('RIFF', 0); wav.writeUInt32LE(36 + 16000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(16000, 40);
  fs.writeFileSync(path.join(recDir, 'clip-a.wav'), wav);
  fs.writeFileSync(path.join(recDir, 'clip-a.heard.json'), JSON.stringify({ heard: require('../../electron/listen').SAMPLE_HEARD, words: [{ w: 'BLADE', s: 0.1, e: 0.3 }, { w: '3-8-0,', s: 0.5, e: 0.7 }, { w: '1-5-0-1-4-1,', s: 0.8, e: 0.9 }], seconds: 1 }));
  fs.writeFileSync(path.join(recDir, '..evil.wav'), wav);
  api.host.saveConfig({ pilot: { recordingsDir: recDir } });
  await page(board, "document.querySelector('#recordings-open').click(); true");
  await eventually(() => page(board, "document.querySelector('#recordings-dialog').open && [...document.querySelectorAll('.rec-item strong')].map(e => e.textContent).includes('clip-a')"), 'the recordings folder is listed');
  assert.strictEqual(await page(board, "[...document.querySelectorAll('.rec-item')].find(b => b.querySelector('strong').textContent === 'clip-a').querySelector('.rec-state').textContent"), 'To review');
  await page(board, "[...document.querySelectorAll('.rec-item')].find(b => b.querySelector('strong').textContent === 'clip-a').click(); true");
  await eventually(() => page(board, "document.querySelector('#review-dialog').open && document.querySelectorAll('.review-row').length > 5"), 'a recording opens for review with its rows');
  assert.ok(await page(board, "!!document.querySelector('#review-audio').src.startsWith('data:audio/wav')"), 'its audio is loaded');
  await screenshot(board, 'review-dialog.png');
  await page(board, `(() => { const rows = [...document.querySelectorAll('.review-row')]; rows[0].querySelectorAll('.ok')[0].click(); const i = rows[1].querySelector('input'); i.value = 'Fixed by ear'; i.dispatchEvent(new Event('input')); document.querySelector('#review-save').click(); return true; })()`);
  await eventually(() => fs.existsSync(path.join(recDir, 'clip-a.review.json')), 'Save review writes a file next to the recording');
  const saved = JSON.parse(fs.readFileSync(path.join(recDir, 'clip-a.review.json'), 'utf8'));
  assert.strictEqual(saved.rows[0].right, true, 'a tick is saved');
  assert.strictEqual(saved.rows[1].value, 'Fixed by ear', 'a fix is saved');
  assert.strictEqual(saved.rows[1].right, false, 'a fixed row counts as wrong');
  const madeReport = await api.host.makeReport('clip-a.wav');
  assert.strictEqual(madeReport.ok, true, 'Share this recording makes a report');
  const reportZip = fs.readdirSync(process.env.JTAC_DATA_DIR).filter((f) => /^JTAC Helper report .*\.zip$/.test(f)).map((f) => path.join(process.env.JTAC_DATA_DIR, f)).sort().pop();
  assert.ok(reportZip && fs.statSync(reportZip).size > 100, 'the report zip is made (on the Desktop in the real app)');
  fs.unlinkSync(reportZip);
  assert.strictEqual(api.host.openRecording('../boards.json').ok, false, 'only recordings in the folder can be opened');
  assert.strictEqual(api.host.saveReview('../x.wav', []).ok, false, 'and only saved next to them');
  const listen = require('../../electron/listen');
  const heard4 = 'NARCO, advise ready for game plan. Type 3 control. Advise ready for 9-line. 1 through 3 N/A. First target, elevation 15 MSL, truck, grid 111 222. Second target, elevation 16 MSL, tank, grid 111 333. No mark.';
  const four = listen.fill(require('../../electron/workspace'), api.workspace(), listen.parse(heard4, { me: 'BLADE 1-1', jtacs: ['NARCO'] }), '', '1702');
  board.setSize(1936, 1048);
  api.host.selectCard(four[0].id);
  await eventually(() => page(board, "document.querySelectorAll('#targets .target').length === 2 && document.querySelector('.field[data-key=n4]').hidden && document.querySelector('.field[data-key=n6]').hidden && !document.querySelector('.field[data-key=n7]').hidden"), 'two targets sit side by side, shared rows stay single');
  assert.deepStrictEqual(JSON.parse(await page(board, "JSON.stringify([...document.querySelectorAll('#targets textarea[data-key=n6]')].map(t => t.value))")), ['Grid 111 222', 'Grid 111 333']);
  await screenshot(board, 'targets-1936x1048.png');
  await page(board, "(() => { const t = document.querySelector('#targets textarea[data-key=n4][data-id=" + four[1].id + "]'); t.value = '17 MSL'; t.dispatchEvent(new Event('change')); return true; })()");
  await eventually(() => require('../../electron/workspace').valueOf(api.cardById(four[1].id), 'n4') === '17 MSL', 'a target column edits its own card');
  await page(board, "(() => { const a = document.querySelector('.field[data-key=n7] .field-input'); a.dispatchEvent(new FocusEvent('focus')); a.value = 'Laser 1688'; a.dispatchEvent(new Event('input')); a.dispatchEvent(new FocusEvent('blur')); return true; })()");
  await eventually(() => require('../../electron/workspace').valueOf(api.cardById(four[1].id), 'n7') === 'Laser 1688', 'a shared row edits every target');
  board.setSize(480, 720);
  await eventually(() => page(board, "!document.querySelector('#targets') && !document.querySelector('.field[data-key=n4]').hidden"), 'compact keeps one target per tab');
  board.setSize(1280, 720);
  four.forEach((m) => api.host.removeCard(m.id));
  api.host.selectCard(keep);
  api.host.saveConfig({ pilot: { pill: false } });
  await eventually(() => !api.pillWindow(), 'Show the pill off closes it');
  const cardsBefore = workspace.mission(api.workspace()).cards.length;
  api.host.listen('toggle'); api.host.listen('toggle');
  await eventually(() => workspace.mission(api.workspace()).cards.length > cardsBefore, 'Record works without the pill');
  assert.strictEqual(require('electron').globalShortcut.isRegistered('Right'), false, 'without the pill the arrows are never taken from the game');
  assert.strictEqual(await page(board, "document.querySelector('#listen').hidden"), false, 'the Record bar stays');
  api.host.saveConfig({ role: 'jtac', pilot: { pill: true, alwaysListen: false, bufferSec: 3 } });
  await eventually(() => !api.pillWindow() && page(board, "document.querySelector('#listen').hidden"), 'JTAC mode closes the pill and hides the bar');
  api.host.selectCard(keep);
}

const fits = (board) => page(board, "(() => { const c = document.querySelector('#canvas'); return c.scrollHeight <= c.clientHeight + 1; })()");

async function runNarrow(api, board) {
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'the board opens compact');
  const display = require('electron').screen.getDisplayMatching(board.getBounds()).workArea;
  const b = board.getBounds();
  assert.strictEqual(b.width, Math.min(480, display.width), 'compact is 480 wide');
  assert.strictEqual(b.x + b.width, display.x + display.width, 'snapped to the right edge');
  assert.strictEqual(b.height, display.height, 'full height');

  api.host.selectCard('medevac-1');
  await fieldCount(board, 10);
  assert.strictEqual(await page(board, "document.querySelectorAll('#tabs .tab').length === document.querySelectorAll('.card-item').length && document.querySelector('#tabs .tab[aria-current=true]').textContent"), 'MEDEVAC', 'every card has a tab');
  assert.strictEqual(await page(board, "document.querySelector('.field[data-key=m3] .field-input').placeholder"),
    'A urgent · B urgent-surgical · C priority · D routine · E convenience', 'the guide shows in the empty row, as in the classic view');
  const med = api.activeCard();
  for (const row of require('../../electron/briefs').rowsFor('medevac')) {
    api.host.editLine(row.key, 'Grid TP 04924 / 1 A urgent / 2 B litter, hoist / marked green smoke, enemy possible to the north', med.id);
  }
  api.host.selectCard('ccaFiveLine-1');
  await fieldCount(board, 5);
  api.host.selectCard(med.id);
  await eventually(() => page(board, "document.querySelector('.field[data-key=m10] .field-input').value.startsWith('Grid TP')"), 'the filled card shows');
  await eventually(() => fits(board), 'a full 10-row card fits without scrolling');
  await screenshot(board, 'narrow-medevac-full.png');

  await page(board, "(() => { const el = document.querySelector('.field[data-key=m1] .field-input'); el.focus(); el.value = 'grid 123'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new FocusEvent('blur')); return true; })()");
  await eventually(() => workspace.valueOf(api.cardById(med.id), 'm1') === 'GRID 123', 'typed text is capitalised');
  await page(board, "document.querySelector('#strip-clear').click(); true");
  await eventually(() => workspace.valueOf(api.cardById(med.id), 'm1') === '', 'clear in the top strip wipes the card');
  assert.strictEqual(api.host.undo(), true);
  assert.strictEqual(workspace.valueOf(api.cardById(med.id), 'm1'), 'GRID 123', 'undo brings the card back');
  await page(board, "document.querySelector('#clear-bottom').click(); true");
  await eventually(() => workspace.valueOf(api.cardById(med.id), 'm1') === '', 'clear under the last row wipes the card');
  await eventually(() => page(board, "[...document.querySelectorAll('.field-input')].every(el => el.value === '')"), 'the cleared card shows empty');
  await screenshot(board, 'narrow-medevac-empty.png');

  board.setBounds({ x: display.x, y: display.y, width: 600, height: 700 });
  await eventually(() => api.config().kneeboard.bounds && api.config().kneeboard.bounds.x === display.x && api.config().kneeboard.bounds.width === 600, 'the window can be moved and resized anywhere, and that is saved');
  assert.strictEqual(await page(board, "document.body.classList.contains('narrow')"), true, 'still compact at 600 wide');
  board.setBounds({ x: display.x, y: display.y, width: 900, height: 700 });
  await eventually(() => page(board, "!document.body.classList.contains('narrow') && getComputedStyle(document.querySelector('.sidebar')).display !== 'none'"), 'wide enough becomes the classic view');
  await page(board, "document.querySelector('#more').click(); document.querySelector('#size-compact').click(); true");
  await eventually(() => { const n = board.getBounds(); return n.width === b.width && n.x === b.x && n.height === b.height; }, 'compact size puts it back on the right edge');
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'and compact again');
  await page(board, "document.querySelector('#strip-more').click(); document.querySelector('#size-full').click(); true");
  await eventually(() => board.getBounds().width > 760 && page(board, "!document.body.classList.contains('narrow')"), 'full size opens the classic view');
}

async function run(api) {
  if (process.env.JTAC_E2E_PHASE === 'restart') return runRestart(api);
  const board = api.boardWindow();
  await waitForKneeboard(board);
  await eventually(() => page(board, "document.querySelector('#setup').open && document.querySelector('#setup-step').textContent === '1 of 3'"), 'a fresh install opens the setup');
  await screenshot(board, 'setup-welcome.png');
  await page(board, "document.querySelector('.setup-role[data-role=pilot]').click(); true");
  await eventually(() => page(board, "document.querySelector('#setup-step').textContent === '2 of 4' && !document.querySelector('#setup-jtacs-row').hidden"), 'a pilot gets the keys step and the JTAC list');
  await page(board, "document.querySelector('#setup-next').click(); true");
  await eventually(() => page(board, "!document.querySelector('#setup [data-step=\"2\"]').hidden"), 'the keys and pill step');
  await screenshot(board, 'setup-keys.png');
  await page(board, "document.querySelector('#setup-back').click(); document.querySelector('#setup-back').click(); document.querySelector('.setup-role[data-role=jtac]').click(); true");
  await eventually(() => page(board, "document.querySelector('#setup-step').textContent === '2 of 3' && document.querySelector('#setup-jtacs-row').hidden"), 'a JTAC skips the pilot steps');
  await page(board, "document.querySelector('#setup-next').click(); true");
  await eventually(() => page(board, "!document.querySelector('#setup [data-step=\"3\"]').hidden && document.querySelector('#setup-next').textContent === 'Done'"), 'text size is the last step');
  await page(board, "document.querySelector('#setup-next').click(); true");
  await eventually(() => api.config().setupDone && api.config().role === 'jtac', 'Done saves the setup');
  assert.strictEqual(await page(board, "document.querySelector('#setup').open"), false, 'and closes it');
  await runNarrow(api, board);
  board.setMinimumSize(1, 1);
  board.setSize(1280, 720);
  assert.strictEqual(await page(board, "!document.querySelector('#capture') && !document.querySelector('#engine-toggle')"), true, 'no voice controls on the kneeboard');

  api.host.selectCard('ccaFiveLine-1');
  await fieldCount(board, 5);
  const ctx = api.activeCard().context || {};
  assert.strictEqual(await page(board, "document.querySelector('#hail').textContent"),
    `${ctx.aircraft || 'AIRCRAFT'}, ${ctx.mine || 'CONTROLLER'}, 5-line.`, 'the hail carries this card\'s callsigns');
  await screenshot(board, 'five-line-1280x720.png');
  api.host.setViewPreferences({ readMode: true });
  assert.strictEqual(await page(board, "document.body.classList.contains('reading') && document.querySelectorAll('.read-value').length === 5"), true, 'read mode shows every field');
  api.host.setViewPreferences({ readMode: false });

  const five = api.activeCard();
  await page(board, "(() => { const el = document.querySelector('.field[data-key=c3] .field-input'); el.focus(); el.value = 'Northwest 200'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new FocusEvent('blur')); return true; })()");
  await eventually(() => workspace.valueOf(api.cardById(five.id), 'c3') === 'Northwest 200', 'typing a value saves it on blur');
  await eventually(() => page(board, "[...document.querySelectorAll('.card-item')].some(b => b.querySelector('.card-count').textContent === '1/5')"), 'the sidebar count follows');
  assert.strictEqual(api.host.undo(), true);
  assert.strictEqual(workspace.valueOf(api.cardById(five.id), 'c3'), '', 'undo takes the typed value back');
  await eventually(() => page(board, "document.querySelector('.field[data-key=c3] .field-input').value === ''"), 'the field empties');
  assert.strictEqual(api.host.redo(), true);
  await eventually(() => page(board, "document.querySelector('.field[data-key=c3] .field-input').value === 'Northwest 200'"), 'redo puts it back');
  api.host.clear();
  assert.strictEqual(workspace.valueOf(api.cardById(five.id), 'c3'), '', 'clear wipes the card');
  assert.strictEqual(api.host.editLine('zz9', 'x', five.id).ok, false, 'a row the brief does not have is refused');

  api.host.selectCard('casNineLine-1');
  await fieldCount(board, 10);
  assert.strictEqual(await page(board, "Array.from(document.querySelectorAll('.field-number')).map(n => n.textContent.trim()).join(' ')"),
    '1 2 3 4 5 6 7 8 9 R', 'the 9-line rows are numbered 1-9 then remarks');
  assert.strictEqual(api.host.editLine('n6', 'Grid TP 04924', api.activeCard().id).ok, true);
  await screenshot(board, 'nine-line-1280x720.png');

  api.host.selectCard('situation-1');
  board.setSize(1936, 1048);
  await fieldCount(board, 7);
  assert.strictEqual(await page(board, "Array.from(document.querySelectorAll('.field-number')).map(n => n.textContent.trim()).join('')"), 'TEFACHR');
  await screenshot(board, 'situation-1936x1048.png');

  api.host.selectCard('medevac-1');
  await fieldCount(board, 10);
  api.host.setViewPreferences({ readMode: true });
  await screenshot(board, 'medevac-read-1936x1048.png');
  api.host.setViewPreferences({ readMode: false });

  api.host.selectCard('lzBrief-1');
  await fieldCount(board, 6);
  const lzCard = api.activeCard();
  assert.strictEqual(api.host.editLine('lz1', 'Grid TP 04924', lzCard.id).ok, true);
  assert.strictEqual(api.host.editLine('lz3', 'Flat, sloped to the north', lzCard.id).ok, true);
  await screenshot(board, 'hlz-brief-1936x1048.png');
  api.host.copyBrief();
  const copied = require('electron').clipboard.readText();
  for (const must of ['HLZ BRIEF M', 'Grid TP 04924', 'Flat, sloped to the north', '1  LZ location', '6  Remarks']) {
    assert.ok(copied.includes(must), `copied brief must carry ${JSON.stringify(must)}:\n${copied}`);
  }

  const briefsFile = path.join(process.env.JTAC_DATA_DIR, 'briefs.json');
  await page(board, "document.querySelector('#more').click(); document.querySelector('#edit-layout').click(); true");
  await eventually(() => page(board, "document.querySelector('#layout-dialog').open && document.querySelectorAll('#layout-rows .layout-row').length === 6"), 'the layout dialog lists the rows');
  await screenshot(board, 'layout-dialog.png');
  await page(board, `(() => { ${SET}
    const rows = () => [...document.querySelectorAll('#layout-rows .layout-row')];
    set(document.querySelector('#layout-name'), 'Helo Landing');
    set(rows()[0].querySelector('.l-label'), 'Landing spot');
    rows()[5].querySelector('[data-act=remove]').click();
    document.querySelector('#layout-add').click();
    set(rows()[5].querySelector('.l-label'), 'Landing notes');
    set(rows()[5].querySelector('.l-hint'), 'Say when inbound');
    document.querySelector('#layout-save').click();
    return true; })()`);
  await eventually(() => page(board, "document.querySelectorAll('.field').length === 6 && document.querySelector('.field[data-key=lz1] .field-label span').textContent === 'Landing spot' && !!document.querySelector('.field[data-key=x1]')"), 'the edited layout shows on the card');
  assert.strictEqual(await page(board, "document.querySelector('.field[data-key=x1] .field-input').placeholder"), 'Say when inbound', 'the guide is the row\'s placeholder');
  assert.strictEqual(await page(board, "document.querySelector('#template-name').textContent"), 'Helo Landing');
  assert.strictEqual(JSON.parse(fs.readFileSync(briefsFile, 'utf8')).briefs.lzBrief.rows.length, 6, 'the layout is saved');
  assert.strictEqual(workspace.valueOf(api.cardById(lzCard.id), 'lz1'), 'Grid TP 04924', 'values on kept rows stay');
  assert.strictEqual(api.host.editLine('x1', 'Say when inbound', lzCard.id).ok, true, 'a new row takes a value');
  assert.strictEqual(api.host.resetBrief('lzBrief').ok, true);
  await eventually(() => page(board, "document.querySelector('.field[data-key=lz1] .field-label span').textContent === 'LZ location' && !document.querySelector('.field[data-key=x1]')"), 'reset restores the original rows');

  await page(board, "document.querySelector('#new-brief').click(); document.querySelector('#template-picker .template-option').click(); true");
  await eventually(() => page(board, "document.querySelector('#layout-dialog').open && document.querySelector('#layout-title').textContent === 'New brief'"), 'make-your-own opens the editor');
  await makeRecon(board);
  await eventually(() => api.activeCard().type.startsWith('my-recon-report'), 'a new custom brief opens as the active card');
  const first = api.activeCard();
  await eventually(() => page(board, "document.querySelectorAll('.field').length === 2 && document.querySelector('.field[data-key=x1]').dataset.kind === 'location'"), 'custom brief fields');
  await screenshot(board, 'custom-brief.png');
  assert.strictEqual(api.host.editLine('x2', 'two trucks', first.id).ok, true);
  api.host.renameCard(first.id, 'Recon north');
  assert.strictEqual(api.cardById(first.id).name, 'Recon north');

  api.host.addCard(first.type, true);
  await fieldCount(board, 2);
  const second = api.activeCard();
  assert.notStrictEqual(second.id, first.id, 'duplicate makes a second card');
  assert.strictEqual(workspace.valueOf(second, 'x2'), 'two trucks', 'with the same text');
  api.host.removeCard(second.id);
  assert.strictEqual(api.cardById(second.id), null, 'a card can be deleted');

  api.host.selectCard(first.id);
  assert.strictEqual(api.host.deleteBrief(first.type).ok, true);
  await eventually(() => !api.activeCard().type.startsWith('my-'), 'deleting a custom brief removes its cards');
  assert.ok(!Object.keys(JSON.parse(fs.readFileSync(briefsFile, 'utf8')).briefs).some((id) => id.startsWith('my-')), 'and its layout');
  assert.strictEqual(api.host.deleteBrief('medevac').ok, false, 'a built-in brief cannot be deleted');

  api.host.openSettings();
  await waitForSettings(board);
  await screenshot(board, 'settings-1280x720.png');
  await page(board, "(() => { const el = document.querySelector('#mine'); el.value = ' voodoo 2-2 '; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  await eventually(() => api.config().callsigns.mine === 'VOODOO 2-2', 'a callsign typed in settings is saved');
  assert.strictEqual(await page(board, "document.querySelector('#smart-enabled').getAttribute('aria-checked')"), 'false', 'smart check-in starts off');
  await page(board, "document.querySelector('#smart-enabled').click(); document.querySelector('#smart-airframe').click(); true");
  await eventually(() => api.config().smart.enabled && !api.config().smart.airframeInCallsign, 'the smart switches are saved');
  api.host.closeSettings();
  await waitForKneeboard(board);
  api.host.selectCard('situation-1');
  await eventually(() => page(board, "document.querySelector('#hail').textContent.includes('VOODOO 2-2')"), 'an existing card follows your callsign from Settings');

  const blankId = workspace.mission(api.workspace()).cards.find((c) => c.context?.blank)?.id;
  assert.ok(blankId, 'turning smart check-in on adds the always-there check-in');
  api.host.selectCard(blankId);
  await fieldCount(board, 8);
  await page(board, `(() => { const el = document.querySelector('.field[data-key=__callsign] .field-input'); el.focus(); el.value = 'archer 31'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new FocusEvent('blur')); return true; })()`);
  await eventually(() => api.activeCard().context.aircraft === 'ARCHER 31', 'the callsign row names the aircraft');
  await eventually(() => workspace.valueOf(api.activeCard(), 'ci6') === 'Laser, IR pointer, FLIR', 'capabilities are filled in for a new callsign');
  await page(board, "[...document.querySelectorAll('.field[data-key=__callsign] .pick')].find(b => b.textContent === 'CAS').click(); true");
  await eventually(() => api.activeCard().context.cas === true, 'the CAS mark is saved');
  api.host.editLine('ci2', '2 x AH-64D', api.activeCard().id);
  await page(board, "[...document.querySelectorAll('.field[data-key=ci4] .pick')].find(b => b.textContent === 'Hydra 70').click(); true");
  await eventually(() => workspace.valueOf(api.activeCard(), 'ci4') === 'Hydra 70', 'an ordnance pick fills the row');
  await page(board, "[...document.querySelectorAll('.field[data-key=ci7] .pick')].find(b => b.textContent === 'In the clear').click(); true");
  await eventually(() => workspace.valueOf(api.activeCard(), 'ci7') === 'IN THE CLEAR', 'the abort code can be in the clear');
  api.host.editLine('ci5', '1+30', api.activeCard().id);
  await eventually(() => page(board, "/^Written \\d{4} · until \\d{4}$/.test(document.querySelector('.field[data-key=ci5] .smart-note')?.textContent || '')"), 'playtime shows when it was written');
  await eventually(() => api.config().smart.roster['ARCHER 31']?.o === 'Hydra 70', 'the aircraft is remembered');
  api.host.editLine('ci4', 'Hydra 70, code 1688', api.activeCard().id);
  await page(board, "[...document.querySelectorAll('.field[data-key=__callsign] .pick')].find(b => b.classList.contains('save')).click(); true");
  await eventually(() => api.activeCard().id === blankId && !api.activeCard().writes.length && api.activeCard().context.aircraft === '', 'saving empties the always-there check-in');
  const saved = workspace.mission(api.workspace()).cards.find((c) => c.type === 'checkIn' && c.context.aircraft === 'ARCHER 31');
  assert.ok(saved && !saved.context.blank && saved.context.cas, 'the aircraft is saved as its own check-in, still marked CAS');
  assert.strictEqual(workspace.valueOf(saved, 'ci4'), 'Hydra 70, code 1688', 'with everything that was filled in');
  await eventually(() => page(board, "[...document.querySelectorAll('#tabs .tab')].map(t => t.textContent).slice(0, 2).join() === 'Check-in,ARCHER 31'"), 'the tabs show the always-there Check-in first, then the saved aircraft');
  api.host.editLine('sit1', 'SA-18 north of the river', 'situation-1');
  api.host.selectCard('ccaFiveLine-1');
  const lines = (key) => page(board, `[...document.querySelectorAll('.field[data-key=${key}] .smart-line')].map(p => p.firstChild.textContent + '|' + p.lastChild.textContent).join('/')`);
  await eventually(async () => await lines('c1') === 'ARCHER 31 (2 x AH-64D)|Hydra 70, code 1688', 'line 1 shows only the CAS aircraft and its ordnance');
  assert.strictEqual(await lines('c4'), 'Laser 1688|ARCHER 31', 'the mark line shows the laser code');
  assert.strictEqual(await lines('c5'), 'Threats|SA-18 north of the river/Abort ARCHER 31|in the clear', 'remarks show threats and the abort code');
  await screenshot(board, 'smart-five-line.png');
  board.setSize(480, 1000);
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'compact view for the smart screenshot');
  await screenshot(board, 'smart-narrow.png');
  board.setSize(1280, 720);
  await eventually(() => page(board, "!document.body.classList.contains('narrow')"), 'back to the classic view');
  assert.strictEqual(await page(board, "[...document.querySelectorAll('#tabs .tab-group')].map(g => g.textContent).join()"), 'Aircraft,CAS,Fires,Air,Med', 'the tabs are grouped');
  await page(board, "document.querySelector('#tabs .add-aircraft').click(); true");
  await eventually(() => api.activeCard().id === blankId, '+ New opens the always-there check-in');
  await fieldCount(board, 8);
  await screenshot(board, 'smart-check-in.png');
  api.host.editLine('ci2', '2 x F-16', blankId);
  await page(board, "[...document.querySelectorAll('.field[data-key=__callsign] .pick')].find(b => b.classList.contains('save')).click(); true");
  await eventually(() => workspace.mission(api.workspace()).cards.some((c) => c.name === '2 X F-16' && !c.context.blank), 'saving without a callsign names the aircraft by its type');
  api.host.selectCard(saved.id);
  await fieldCount(board, 8);
  await screenshot(board, 'smart-saved-aircraft.png');
  api.host.openSettings();
  await waitForSettings(board);
  await page(board, "document.querySelector('#smart-enabled').click(); true");
  await eventually(() => !api.config().smart.enabled, 'smart check-in turns off');
  api.host.closeSettings();
  await waitForKneeboard(board);
  await fieldCount(board, 7);

  await page(board, "document.querySelector('#new-brief').click(); document.querySelector('#template-picker .template-option').click(); true");
  await eventually(() => page(board, "document.querySelector('#layout-dialog').open"), 'the editor opens once more');
  await makeRecon(board);
  await eventually(() => api.activeCard().type.startsWith('my-recon-report'), 'a custom brief is left for the restart check');
  assert.strictEqual(api.host.editLine('x1', 'Grid 04924', api.activeCard().id).ok, true);
  await runPilot(api, board);
  await page(board, "window.JTAC.setUpdate({ version: '9.9.9', state: 'available' }); true");
  assert.strictEqual(await page(board, "!document.querySelector('#update').hidden && document.querySelector('#update-text').textContent"), 'JTAC Helper 9.9.9 is available.', 'a new version is offered');
  await screenshot(board, 'update-offer.png');
  await page(board, "document.querySelector('#update-later').click(); true");
  assert.strictEqual(await page(board, "document.querySelector('#update').hidden"), true, 'Later hides the offer');
  assert.strictEqual(api.host.update('now').ok, false, 'nothing to download without an offer');
  api.host.window('compact');
  await eventually(() => api.config().kneeboard.bounds && api.config().kneeboard.bounds.width <= 480, 'compact size is saved');
}

module.exports = { run };
