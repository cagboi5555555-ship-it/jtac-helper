'use strict';
(() => {
  const { $, host, bridge, toast, decorate, captureKey } = window.UI;
  let callsigns = {}, smart = {}, role = 'jtac', pilot = {}, app = {};
  const lines = id => $(id).value.split('\n').map(v => v.trim()).filter(Boolean);
  const showSwitch = (id, on) => { $(id).setAttribute('aria-checked', String(on)); $(id).querySelector('span').textContent = on ? 'On' : 'Off'; };
  const saveSmart = () => host('saveConfig', { smart });
  [['smart-enabled', 'enabled'], ['smart-airframe', 'airframeInCallsign']].forEach(([id, key]) => $(id).addEventListener('click', () => {
    smart[key] = !smart[key]; showSwitch(id, smart[key]); saveSmart();
  }));
  [['smart-ordnance', 'ordnance'], ['smart-capabilities', 'capabilities']].forEach(([id, key]) => $(id).addEventListener('change', () => {
    smart[key] = lines(id); $(id).value = smart[key].join('\n'); saveSmart();
  }));
  [['mine', 'mine'], ['aircraft', 'aircraft']].forEach(([id, key]) => $(id).addEventListener('change', event => {
    callsigns[key] = event.target.value.trim().toUpperCase(); $(id).value = callsigns[key]; host('saveConfig', { callsigns });
  }));
  const showRole = () => {
    document.querySelectorAll('[data-role]').forEach(b => { b.setAttribute('aria-checked', String(b.dataset.role === role)); b.setAttribute('aria-pressed', String(b.dataset.role === role)); });
    const pilot = role === 'pilot';
    $('row-mine').hidden = pilot; $('row-jtacs').hidden = !pilot; $('page-pilot').hidden = !pilot; $('nav-pilot').hidden = !pilot;
    $('aircraft-label').textContent = pilot ? 'Your callsign' : 'Aircraft callsign';
    $('aircraft-hint').textContent = pilot ? 'The aircraft you fly; JTACs call you by it.' : 'Used as the aircraft default.';
  };
  document.querySelectorAll('[data-role]').forEach(b => b.addEventListener('click', () => { role = b.dataset.role; showRole(); host('saveConfig', { role }); }));
  $('jtacs').addEventListener('change', () => {
    const jtacs = lines('jtacs').map(v => v.toUpperCase()); $('jtacs').value = jtacs.join('\n');
    if (jtacs[0]) callsigns.mine = jtacs[0];
    pilot.jtacs = jtacs; host('saveConfig', { pilot: { jtacs }, callsigns });
  });
  const showPicks = (id, value) => document.querySelectorAll(`#${id} [data-value]`).forEach(b => { const on = String(b.dataset.value === String(value)); b.setAttribute('aria-checked', on); b.setAttribute('aria-pressed', on); });
  const pilotSwitches = [['pilot-pill', 'pill'], ['pilot-always', 'alwaysListen'], ['pilot-mine', 'onlyMine'], ['pilot-keep', 'keepClips'], ['pilot-realtime', 'realtime']];
  pilotSwitches.forEach(([id, key]) => $(id).addEventListener('click', () => { pilot[key] = !pilot[key]; showSwitch(id, pilot[key]); host('saveConfig', { pilot: { [key]: pilot[key] } }); }));
  [['pilot-pill-at', 'pillAt', String], ['pilot-buffer', 'bufferSec', Number]].forEach(([id, key, cast]) =>
    document.querySelectorAll(`#${id} [data-value]`).forEach(b => b.addEventListener('click', () => { pilot[key] = cast(b.dataset.value); showPicks(id, b.dataset.value); host('saveConfig', { pilot: { [key]: pilot[key] } }); })));
  [['start-windows', 'startWithWindows'], ['check-updates', 'checkUpdates']].forEach(([id, key]) => $(id).addEventListener('click', () => { app[key] = !app[key]; showSwitch(id, app[key]); host('saveConfig', { [key]: app[key] }); }));
  document.querySelectorAll('#text-scale [data-value]').forEach(b => b.addEventListener('click', () => { showPicks('text-scale', b.dataset.value); host('setViewPreferences', { textScale: Number(b.dataset.value) }); }));
  const KEY_NAMES = { record: 'Record', pick1: 'Pick 1', pick2: 'Pick 2' };
  const showKeys = () => document.querySelectorAll('#pilot-keys [data-key]').forEach(b => { b.textContent = `${KEY_NAMES[b.dataset.key]} · ${pilot.keys?.[b.dataset.key] || '—'}`; b.removeAttribute('aria-pressed'); });
  document.querySelectorAll('#pilot-keys [data-key]').forEach(b => b.addEventListener('click', () => {
    showKeys(); b.textContent = 'Press a key…'; b.setAttribute('aria-pressed', 'true');
    captureKey(key => {
      if (key === 'needs-mod') toast('Add Ctrl or Alt to that key. On its own it would stop working in the game and everywhere else.');
      else if (key !== null) { pilot.keys = { ...pilot.keys, [b.dataset.key]: key }; host('saveConfig', { pilot: { keys: pilot.keys } }); }
      showKeys();
    });
  }));
  let appList = [];
  const appName = a => (a.title && a.title.length <= 40 ? a.title : a.exe.replace(/\.exe$/i, ''));
  const showApps = () => {
    const box = $('pilot-app'), saved = pilot.audioApp || '';
    const list = appList.some(a => a.exe.toLowerCase() === saved.toLowerCase()) || !saved ? appList : [...appList, { exe: saved, title: `${saved.replace(/\.exe$/i, '')} (not running)` }];
    const seen = new Set();
    box.replaceChildren(new Option('Everything on this PC', ''), ...list.filter(a => !seen.has(a.exe.toLowerCase()) && seen.add(a.exe.toLowerCase())).map(a => new Option(appName(a), a.exe)));
    box.value = saved;
  };
  $('pilot-app').addEventListener('focus', () => host('audioApps'));
  $('pilot-app').addEventListener('change', () => { pilot.audioApp = $('pilot-app').value; host('saveConfig', { pilot: { audioApp: pilot.audioApp } }); });
  $('check-now').addEventListener('click', () => host('update', 'check'));
  $('rec-choose').addEventListener('click', () => host('chooseRecordings'));
  $('rec-open').addEventListener('click', () => host('openRecordings'));
  $('open-data').addEventListener('click', () => host('openData'));
  $('make-report').addEventListener('click', () => { toast('Making the report…'); host('makeReport'); });
  document.querySelectorAll('[data-page]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-page]').forEach(o => o.classList.toggle('active', o === b));
    $(`page-${b.dataset.page}`).scrollIntoView({ block: 'start' });
  }));
  $('done').addEventListener('click', () => host('closeSettings'));
  bridge({
    loadConfig(value) {
      callsigns = { ...(value?.callsigns || {}) }; $('mine').value = callsigns.mine || ''; $('aircraft').value = callsigns.aircraft || '';
      smart = { ...(value?.smart || {}) }; showSwitch('smart-enabled', !!smart.enabled); showSwitch('smart-airframe', smart.airframeInCallsign !== false);
      role = value?.role === 'pilot' ? 'pilot' : 'jtac'; pilot = { ...(value?.pilot || {}) }; $('jtacs').value = (pilot.jtacs || []).join('\n'); showRole();
      pilotSwitches.forEach(([id, key]) => showSwitch(id, !!pilot[key]));
      showPicks('pilot-pill-at', pilot.pillAt); showPicks('pilot-buffer', pilot.bufferSec); showKeys(); showApps(); if (role === 'pilot') host('audioApps');
      app = { startWithWindows: !!value?.startWithWindows, checkUpdates: value?.checkUpdates !== false };
      $('rec-dir').textContent = value?.recordingsDir || '';
      showSwitch('start-windows', app.startWithWindows); showSwitch('check-updates', app.checkUpdates); showPicks('text-scale', value?.textScale ?? 1);
      $('smart-ordnance').value = (smart.ordnance || []).join('\n'); $('smart-capabilities').value = (smart.capabilities || []).join('\n');
    },
    setApps(list) { appList = list || []; showApps(); },
    setSource(s) {
      const name = $('pilot-app').selectedOptions[0]?.textContent || s.app;
      $('app-state').textContent = !s.app ? 'Only this app is heard, so music and voice chat are left out. With TFAR or ACRE, radios come through TeamSpeak.'
        : s.live ? `Listening to ${name} only.` : `${name.replace(/ \(not running\)$/, '')} is not running, so everything is heard until it starts.`;
    },
    setStatus(text) { if (text) toast(text); },
    setRecordingsDir(dir) { $('rec-dir').textContent = dir; },
    setVersion(version) { $('version').textContent = version || ''; },
    setSaveError(error) { const el = $('save-error'); el.textContent = error ? 'Changes could not be saved' : ''; el.hidden = !error; if (error) toast('Changes could not be saved. Check disk access.', 'error'); }
  });
  decorate();
})();
