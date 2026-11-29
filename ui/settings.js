'use strict';
(() => {
  const { $, host, bridge, toast, decorate } = window.UI;
  let callsigns = {}, smart = {}, role = 'jtac';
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
    $('row-mine').hidden = pilot; $('row-jtacs').hidden = !pilot;
    $('aircraft-label').textContent = pilot ? 'Your callsign' : 'Aircraft callsign';
    $('aircraft-hint').textContent = pilot ? 'The aircraft you fly; JTACs call you by it.' : 'Used as the aircraft default.';
  };
  document.querySelectorAll('[data-role]').forEach(b => b.addEventListener('click', () => { role = b.dataset.role; showRole(); host('saveConfig', { role }); }));
  $('jtacs').addEventListener('change', () => {
    const jtacs = lines('jtacs').map(v => v.toUpperCase()); $('jtacs').value = jtacs.join('\n');
    if (jtacs[0]) callsigns.mine = jtacs[0];
    host('saveConfig', { jtacs, callsigns });
  });
  $('done').addEventListener('click', () => host('closeSettings'));
  bridge({
    loadConfig(value) {
      callsigns = { ...(value?.callsigns || {}) }; $('mine').value = callsigns.mine || ''; $('aircraft').value = callsigns.aircraft || '';
      smart = { ...(value?.smart || {}) }; showSwitch('smart-enabled', !!smart.enabled); showSwitch('smart-airframe', smart.airframeInCallsign !== false);
      role = value?.role === 'pilot' ? 'pilot' : 'jtac'; $('jtacs').value = (value?.jtacs || []).join('\n'); showRole();
      $('smart-ordnance').value = (smart.ordnance || []).join('\n'); $('smart-capabilities').value = (smart.capabilities || []).join('\n');
    },
    setVersion(version) { $('version').textContent = version || ''; },
    setSaveError(error) { const el = $('save-error'); el.textContent = error ? 'Changes could not be saved' : ''; el.hidden = !error; if (error) toast('Changes could not be saved. Check disk access.', 'error'); }
  });
  decorate();
})();
