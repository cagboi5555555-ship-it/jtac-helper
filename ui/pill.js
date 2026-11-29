'use strict';
(() => {
  const { $, host, bridge } = window.UI;
  let timer = 0;
  $('record').addEventListener('click', () => host('listen', 'toggle'));
  $('jtac').addEventListener('click', () => host('listen', 'jtac'));
  bridge({
    setListen(l) {
      clearInterval(timer);
      if (!l) return;
      $('pill').classList.toggle('recording', l.recording);
      $('record').textContent = l.recording ? 'Stop' : 'Record';
      $('jtac').textContent = l.jtac || '';
      const tick = () => {
        const s = Math.floor((Date.now() - l.startedAt) / 1000), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        $('state').textContent = l.recording ? `${time}${l.label ? ` · ${l.label}` : ''}` : (l.me || 'Ready');
      };
      tick();
      if (l.recording) timer = setInterval(tick, 500);
    }
  });
})();
