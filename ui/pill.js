'use strict';
(() => {
  const { $, host, bridge } = window.UI;
  const BAR = 340, SHEET = 260, STEP = 52, R = 100;
  let timer = 0, shrink = 0, names = [], hovering = false, lastWheel = 0;

  $('record').addEventListener('click', () => host('listen', 'toggle'));
  $('jtac').addEventListener('click', () => host('listen', 'jtac'));
  $('hide').addEventListener('click', () => host('listen', 'hide'));
  $('prev').addEventListener('click', () => host('listen', 'card', -1));
  [0, 1].forEach(i => $(`opt${i}`).addEventListener('click', () => host('listen', 'pick', i)));
  $('skip').addEventListener('click', () => host('listen', 'pick', -1));
  $('drum').addEventListener('wheel', event => {
    event.preventDefault();
    if (Date.now() - lastWheel < 180) return;
    lastWheel = Date.now();
    host('listen', 'card', (event.deltaY || event.deltaX) > 0 ? 1 : -1);
  }, { passive: false });
  // the window is see-through and ignores the mouse; only the island itself takes clicks
  document.addEventListener('mousemove', event => {
    const over = !!event.target.closest?.('.pill, .open .sheet');
    if (over !== hovering) { hovering = over; host('listen', 'hover', over); }
  });
  document.addEventListener('mouseleave', () => { if (hovering) { hovering = false; host('listen', 'hover', false); } });

  const keyName = window.UI.keyLabel;
  // the dial goes round: three slots (before, now, after) taken around the list, turned by one step on a change
  let shownAt = -1;
  function dial(list, at) {
    const n = list.length, ring = $('ring');
    const same = list.join('\n') === names.join('\n');
    let turn = 0;
    if (same && shownAt >= 0 && at !== shownAt && n > 1) turn = (at - shownAt + n) % n === 1 ? 1 : (shownAt - at + n) % n === 1 ? -1 : 0;
    if (same && at === shownAt) return;
    names = list; shownAt = at;
    ring.replaceChildren(...[-1, 0, 1].filter(off => off === 0 || (off === 1 && n > 1) || (off === -1 && n > 2)).map(off => {
      const name = list[((at + off) % n + n) % n] || '';
      const it = document.createElement('div'); it.className = `it${off ? '' : ' on'}`; it.textContent = name; it.title = name;
      it.style.transform = `rotateY(${off * STEP}deg) translateZ(${R}px)`; it.style.opacity = off ? 0.38 : 1;
      if (off) it.addEventListener('click', () => host('listen', 'card', off));
      return it;
    }));
    // start one step back the way we came, then spin into place
    ring.style.transition = 'none';
    ring.style.transform = `translateZ(${-R}px) rotateY(${turn * STEP}deg)`;
    void ring.offsetWidth;
    ring.style.transition = '';
    ring.style.transform = `translateZ(${-R}px) rotateY(0deg)`;
  }

  function size(open, max) {
    clearTimeout(shrink);
    // the island grows right from the middle: a long game plan ends in "…" before the screen edge
    const room = Math.min(900, (max || 1300) - BAR - 5);
    $('plan').style.maxWidth = `${room}px`;
    const planW = Math.min($('plan').scrollWidth, room);
    $('pill').style.width = `${open ? BAR + 1 + planW : BAR}px`;
    $('sheet').style.marginLeft = `${BAR}px`;
    $('stem').style.marginLeft = `${BAR + Math.round(Math.min(planW, SHEET) / 2)}px`;
    const want = open ? { w: Math.max(BAR + 1 + planW, BAR + SHEET) + 4, h: 44 + 8 + $('sheet').offsetHeight + 4 } : { w: BAR, h: 44 };
    // grow the window before the island grows, shrink it after the island has shrunk, so nothing is clipped
    if (open) host('listen', 'size', want); else shrink = setTimeout(() => host('listen', 'size', want), 480);
  }

  bridge({
    setListen(l) {
      clearInterval(timer);
      if (!l) return;
      const island = l.island || { dial: [], at: -1, rows: [], plan: '', keys: [] }, a = l.ask;
      const open = !!(island.shown || a) && !l.recording;
      $('pill').classList.toggle('recording', l.recording);
      $('record').textContent = l.recording ? 'Stop' : 'Record';
      $('jtac').textContent = l.jtac || '';

      dial(island.dial, Math.max(0, island.at));
      $('mid').classList.toggle('status', l.recording || l.working || !island.dial.length || island.at < 0 || (!!a && !island.shown));

      $('plan').textContent = '';
      $('plan').classList.toggle('none', !island.plan);
      if (island.plan) { const s = document.createElement('small'); s.textContent = 'GP'; $('plan').append(s, island.plan); } else $('plan').textContent = 'No game plan';
      // lines 1-3 said once ('1 through 3 N/A') fold into one row, as on the kneeboard
      const rows = island.rows.slice(), same = rows.length > 2 && rows[0].n === '1' && rows[0].v && rows[1].v === rows[0].v && rows[2].v === rows[0].v;
      if (same) rows.splice(0, 3, { ...rows[0], n: '1–3', u: rows[0].u || rows[1].u || rows[2].u });
      $('rows').replaceChildren(...rows.map(r => {
        const row = document.createElement('div'); row.className = `row${r.u ? ' u' : ''}${r.v ? '' : ' empty'}`;
        row.innerHTML = '<b></b><span></span>'; row.querySelector('b').textContent = r.n; row.querySelector('span').textContent = r.v || '—';
        return row;
      }));
      $('rows').hidden = !island.rows.length;

      $('ask').hidden = !a;
      if (a) {
        $('ask-row').textContent = `${a.target ? `Target ${a.target} · ` : ''}${a.row}`;
        $('ask-left').textContent = a.left > 1 ? `${a.left} to check` : 'Last one';
        [0, 1].forEach(i => { const b = $(`opt${i}`); b.querySelector('kbd').textContent = keyName(a.keys[i]) || String(i + 1); b.querySelector('span').textContent = a.options[i]; b.title = a.options[i]; });
      }
      $('foot').hidden = !!a;
      $('k0').textContent = keyName(island.keys[0]); $('k1').textContent = keyName(island.keys[1]);
      $('k0').hidden = !island.keys[0]; $('k1').hidden = !island.keys[1]; $('prev').hidden = island.dial.length < 2;

      $('stage').classList.toggle('open', open);
      size(open, island.room);

      const tick = () => {
        const s = Math.floor((Date.now() - l.startedAt) / 1000), time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        $('state').textContent = l.recording ? `${time}${l.label ? ` · ${l.label}` : ''}` : l.working ? 'Working it out…' : (a && !island.shown ? 'Which did you hear?' : l.note || l.me || 'Ready');
      };
      tick();
      if (l.recording) timer = setInterval(tick, 500);
    }
  });
})();
