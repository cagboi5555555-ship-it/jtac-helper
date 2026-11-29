'use strict';
(() => {
  const { $, host, bridge } = window.UI;
  let timer = 0;
  $('record').addEventListener('click', () => host('listen', 'toggle'));
  $('jtac').addEventListener('click', () => host('listen', 'jtac'));
  [0, 1].forEach(i => $(`opt${i}`).addEventListener('click', () => host('listen', 'pick', i)));
  $('skip').addEventListener('click', () => host('listen', 'pick', -1));
  bridge({
    setListen(l) {
      clearInterval(timer);
      if (!l) return;
      $('pill').classList.toggle('recording', l.recording);
      $('record').textContent = l.recording ? 'Stop' : 'Record';
      $('jtac').textContent = l.jtac || '';
      const a = l.ask; $('ask').hidden = !a; $('pill').classList.toggle('asking', !!a);
      if (a) {
        $('ask-row').textContent = `${a.target ? `Target ${a.target} · ` : ''}${a.row}`;
        $('ask-left').textContent = a.left > 1 ? `${a.left} to check` : 'Last one';
        [0, 1].forEach(i => { const b = $(`opt${i}`); b.querySelector('kbd').textContent = a.keys[i] || String(i + 1); b.querySelector('span').textContent = a.options[i]; b.title = a.options[i]; });
      }
      const tick = () => {
        const s = Math.floor((Date.now() - l.startedAt) / 1000), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        $('state').textContent = l.recording ? `${time}${l.label ? ` · ${l.label}` : ''}` : (l.ask ? 'Which did you hear?' : l.note || l.me || 'Ready');
      };
      tick();
      if (l.recording) timer = setInterval(tick, 500);
    }
  });
})();
