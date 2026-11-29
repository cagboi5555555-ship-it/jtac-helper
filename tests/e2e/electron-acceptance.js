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
  assert.deepStrictEqual(Object.keys(api.config()).sort(), ['callsigns', 'kneeboard', 'pilot', 'role', 'smart', 'startWithWindows', 'version', 'workspace'], 'no voice settings are kept');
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
  api.host.closeSettings();
  await waitForKneeboard(board);
  await eventually(() => page(board, "!document.querySelector('#listen').hidden && document.querySelector('#listen-jtac').textContent === 'VOODOO 2-2'"), 'the pilot bar shows with the first JTAC');
  const pill = await eventually(() => api.pillWindow(), 'pilot mode opens the pill');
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
  assert.ok(api.activeCard().name.startsWith('NARCO 9-line'), 'the card is named after the JTAC');
  const plan = workspace.mission(api.workspace()).cards.find((c) => c.type === 'gamePlan' && c.name.startsWith('NARCO'));
  assert.strictEqual(workspace.valueOf(plan, 'gp1'), 'Type 2', 'and the game plan');
  await eventually(() => page(board, "document.querySelector('.field[data-key=n9]').classList.contains('unsure') && !document.querySelector('#heard-toggle').hidden"), 'unsure rows are marked and the transcript is offered');
  await page(board, "document.querySelector('#heard-toggle').click(); true");
  await screenshot(board, 'pilot-nine-line.png');
  board.setSize(480, 1000);
  await eventually(() => page(board, "document.body.classList.contains('narrow')"), 'compact pilot view');
  await screenshot(board, 'pilot-narrow.png');
  board.setSize(1280, 720);
  api.host.saveConfig({ role: 'jtac' });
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
