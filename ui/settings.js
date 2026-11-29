'use strict';
(() => {
  const { $, host, bridge, toast, decorate } = window.UI;
  let callsigns = {}, smart = {};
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
  $('done').addEventListener('click', () => host('closeSettings'));
  bridge({
    loadConfig(value) {
      callsigns = { ...(value?.callsigns || {}) }; $('mine').value = callsigns.mine || ''; $('aircraft').value = callsigns.aircraft || '';
      smart = { ...(value?.smart || {}) }; showSwitch('smart-enabled', !!smart.enabled); showSwitch('smart-airframe', smart.airframeInCallsign !== false);
      $('smart-ordnance').value = (smart.ordnance || []).join('\n'); $('smart-capabilities').value = (smart.capabilities || []).join('\n');
    },
    setVersion(version) { $('version').textContent = version || ''; },
    setSaveError(error) { const el = $('save-error'); el.textContent = error ? 'Changes could not be saved' : ''; el.hidden = !error; if (error) toast('Changes could not be saved. Check disk access.', 'error'); }
  });
  decorate();
})();
