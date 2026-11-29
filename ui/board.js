'use strict';
(() => {
  const { $, host, bridge, toast, decorate } = window.UI;
  const state = {
    defs: {}, type: '', cards: [], cardId: '',
    values: new Map(), drafts: new Map(), rows: [], current: '',
    preferences: { readMode: false, sidebarCollapsed: false, textScale: 1 },
    context: { mine: '', aircraft: '' }, history: { canUndo: false, canRedo: false },
    smart: null, at: new Map(), listen: null
  };
  const CAS_BRIEFS = ['ccaFiveLine', 'casNineLine'];
  const MARK_ROW = { ccaFiveLine: 'c4', casNineLine: 'n7' }, REMARKS_ROW = { ccaFiveLine: 'c5', casNineLine: 'n10' };
  let titleTimer, contextTimer;
  const landTimers = new Map();

  const activeCard = () => state.cards.find(c => c.id === state.cardId) || null;
  const brief = () => state.defs[state.type] || {};
  const rowsFor = () => brief().rows || [];
  const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const keyFor = key => `${state.cardId}:${key}`;
  const field = key => document.querySelector(`.field[data-key="${CSS.escape(key)}"]`);
  const input = key => field(key)?.querySelector('.field-input');
  const display = key => field(key)?.querySelector('.read-value');

  const narrowQuery = matchMedia('(max-width: 760px)');
  const narrow = () => narrowQuery.matches;
  function updateBodyClasses() {
    document.body.classList.toggle('narrow', narrow());
    document.body.classList.toggle('reading', !narrow() && !!state.preferences.readMode);
    document.body.classList.toggle('sidebar-collapsed', !!state.preferences.sidebarCollapsed);
    document.body.classList.toggle('dense', state.rows.length > 7);
    document.body.style.setProperty('--text-scale', String(state.preferences.textScale || 1));
    $('read-mode').setAttribute('aria-pressed', String(!!state.preferences.readMode));
    $('read-mode').lastChild.textContent = state.preferences.readMode ? ' Edit' : ' Read';
    document.querySelectorAll('.narrow-only').forEach(el => { el.hidden = !narrow(); });
    document.querySelectorAll('.field-input').forEach(textareaHeight);
    fit();
  }
  function fit() {
    const body = document.body, canvas = $('canvas');
    if (!narrow()) { body.style.removeProperty('--fit'); return; }
    const areas = [...document.querySelectorAll('.field-input')];
    for (let f = 100; f >= 60; f -= 5) {
      body.style.setProperty('--fit', String(f / 100));
      areas.forEach(textareaHeight);
      if (canvas.scrollHeight <= canvas.clientHeight + 1) return;
    }
  }
  let fitFrame = 0;
  const fitSoon = () => { cancelAnimationFrame(fitFrame); fitFrame = requestAnimationFrame(fit); };
  function upper(el) {
    const up = el.value.toUpperCase();
    if (up === el.value) return;
    const start = el.selectionStart, end = el.selectionEnd;
    el.value = up; el.setSelectionRange(start, end);
  }
  function updateHeader() {
    const b = brief(), c = activeCard();
    $('template-name').textContent = b.title || b.short || '';
    const title = c?.name || b.title || 'Brief';
    if (document.activeElement !== $('brief-title')) $('brief-title').value = title;
    if (document.activeElement !== $('aircraft')) $('aircraft').value = state.context.aircraft || '';
    if (document.activeElement !== $('controller')) $('controller').value = state.context.mine || '';
    $('hail').textContent = (b.hail || '')
      .replace('{aircraft}', () => state.context.aircraft || 'AIRCRAFT')
      .replace('{controller}', () => state.context.mine || 'CONTROLLER');
    const filled = rowsFor().filter(r => (state.values.get(r.key) || '').trim()).length;
    $('filled-count').textContent = `${filled} / ${rowsFor().length} filled`;
  }
  function textareaHeight(el) {
    el.style.height = '0px';
    el.style.height = `${Math.max(narrow() ? 0 : 38, el.scrollHeight)}px`;
  }
  function updateField(key, value) {
    const previous = state.values.get(key), next = value || '';
    state.values.set(key, next);
    const row = field(key); if (!row) return;
    const area = input(key), read = display(key), isTyping = document.activeElement === area;
    if (!isTyping && !state.drafts.has(keyFor(key))) {
      area.value = next; textareaHeight(area);
    }
    read.textContent = next || '—';
    if (previous !== undefined && previous !== next) {
      row.classList.add('landed');
      clearTimeout(landTimers.get(key));
      landTimers.set(key, setTimeout(() => row.classList.remove('landed'), 950));
    }
    updateHeader(); renderSmart(); fitSoon();
  }
  function setValue(key, text) {
    const area = input(key); if (!area) return;
    area.value = text; textareaHeight(area); state.drafts.delete(keyFor(key));
    updateField(key, text); host('editLine', key, text, state.cardId);
  }
  function appendValue(key, item) {
    const current = (input(key)?.value || '').trim();
    setValue(key, current ? `${current}, ${item}` : item);
  }
  function saveCallsign(area) {
    const aircraft = area.value.trim().toUpperCase();
    if (aircraft !== (state.context.aircraft || '')) host('updateCardContext', { aircraft });
  }
  function callsignRow() {
    const el = document.createElement('section');
    el.className = 'field'; el.dataset.key = '__callsign'; el.dataset.kind = 'text';
    el.innerHTML = `<div class="field-number">CS</div><div class="field-label"><span>Callsign</span></div>
      <div class="field-value"><textarea class="field-input" rows="1" spellcheck="false" maxlength="40" placeholder="Who is checking in, e.g. ARCHER 31"></textarea><div class="read-value">—</div><div class="smart"></div></div>`;
    const area = el.querySelector('.field-input');
    area.setAttribute('aria-label', 'Callsign');
    area.value = state.context.aircraft || ''; el.querySelector('.read-value').textContent = area.value || '—';
    area.addEventListener('focus', () => { state.current = '__callsign'; markCurrent(); });
    area.addEventListener('input', () => { upper(area); textareaHeight(area); });
    area.addEventListener('blur', () => saveCallsign(area));
    area.addEventListener('keydown', event => {
      if (event.key === 'Escape') { area.value = state.context.aircraft || ''; area.blur(); }
      if (event.key === 'Enter') { event.preventDefault(); area.blur(); input(state.rows[0]?.key)?.focus(); }
    });
    return el;
  }
  function saveCheckIn() {
    document.activeElement?.blur?.();
    state.focusCallsign = true; host('saveCheckIn');
  }
  function renderSmart() {
    document.querySelectorAll('.field .smart').forEach(el => el.replaceChildren());
    const s = state.smart; if (!s) return;
    const add = (key, node) => field(key)?.querySelector('.smart')?.append(node);
    const pick = (text, onClick, pressed) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pick'; b.textContent = text;
      if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
      b.addEventListener('mousedown', event => event.preventDefault()); b.addEventListener('click', onClick); return b;
    };
    const note = text => { const p = document.createElement('p'); p.className = 'smart-note'; p.textContent = text; return p; };
    if (state.type === 'checkIn') {
      if (s.cardBlank) { const save = pick('+  Save as new aircraft', saveCheckIn); save.classList.add('save'); add('__callsign', save); }
      add('__callsign', pick('CAS', () => host('updateCardContext', { cas: !s.cardCas }), !!s.cardCas));
      const last = s.last, now = ['ci2', 'ci4', 'ci6'].map(k => state.values.get(k) || '');
      if (last && (last.n !== now[0] || last.o !== now[1] || last.c !== now[2])) {
        add('ci2', pick(`Last time: ${[last.n, last.o].filter(Boolean).join(' · ') || 'saved'}`, () => {
          [['ci2', last.n], ['ci4', last.o], ['ci6', last.c]].forEach(([k, v]) => { if (v) setValue(k, v); });
        }));
      }
      s.ordnance.forEach(item => add('ci4', pick(item, () => appendValue('ci4', item))));
      s.capabilities.forEach(item => add('ci6', pick(item, () => appendValue('ci6', item))));
      add('ci7', pick('In the clear', () => setValue('ci7', 'IN THE CLEAR')));
      const at = state.at.get('ci5');
      if (at && state.values.get('ci5')) add('ci5', note(`Written ${at}${s.cardUntil ? ` · until ${s.cardUntil}` : ''}`));
    } else if (CAS_BRIEFS.includes(state.type)) {
      const line = (head, text) => {
        const p = document.createElement('p'); p.className = 'smart-line';
        const b = document.createElement('strong'); b.textContent = head; p.append(b, text); return p;
      };
      s.cas.forEach(a => add(state.rows[0]?.key, line(`${a.callsign}${!s.airframeInCallsign && a.type ? ` (${a.type})` : ''}`, `${a.ordnance || 'no ordnance noted'}`)));
      s.cas.filter(a => a.codes.length).forEach(a => add(MARK_ROW[state.type], line(`Laser ${a.codes.join(', ')}`, a.callsign)));
      if (s.sit?.threats) add(REMARKS_ROW[state.type], line('Threats', s.sit.threats));
      if (s.sit?.hazards) add(REMARKS_ROW[state.type], line('Hazards', s.sit.hazards));
      s.cas.filter(a => a.abort).forEach(a => add(REMARKS_ROW[state.type], line(`Abort ${a.callsign}`, /in the clear/i.test(a.abort) ? 'in the clear' : a.abort)));
    }
  }
  function renderFields() {
    const root = $('fields');
    const focused = document.activeElement?.classList?.contains('field-input') ? {
      key: document.activeElement.closest('.field')?.dataset.key,
      start: document.activeElement.selectionStart,
      end: document.activeElement.selectionEnd
    } : null;
    root.querySelectorAll('.field').forEach(el => {
      const key = el.dataset.key, area = el.querySelector('.field-input');
      if (area && (document.activeElement === area || state.drafts.has(keyFor(key)))) {
        state.drafts.set(keyFor(key), area.value);
      }
    });
    root.replaceChildren(); state.rows = rowsFor(); state.values = new Map();
    document.body.classList.toggle('dense', state.rows.length > 7);
    state.rows.forEach((row, index) => {
      const el = document.createElement('section');
      el.className = 'field'; el.dataset.key = row.key; el.dataset.kind = row.kind || 'text';
      el.innerHTML = `<div class="field-number">${esc(row.number || '•')}</div>
        <div class="field-label"><span>${esc(row.label)}</span></div>
        <div class="field-value"><textarea class="field-input" rows="1" maxlength="8000" spellcheck="true" placeholder="${esc(row.placeholder || 'Type this field')}"></textarea><div class="read-value">—</div><div class="smart"></div></div>`;
      const area = el.querySelector('.field-input');
      area.setAttribute('aria-label', `${row.number ? `${row.number} ` : ''}${row.label}`);
      if (state.drafts.has(keyFor(row.key))) {
        area.value = state.drafts.get(keyFor(row.key));
      }
      area.addEventListener('focus', () => { state.current = row.key; markCurrent(); });
      area.addEventListener('input', event => {
        if (narrow() && !event.isComposing) upper(area);
        state.drafts.set(keyFor(row.key), area.value); textareaHeight(area); if (narrow()) fitSoon();
      });
      area.addEventListener('blur', () => {
        const draft = state.drafts.get(keyFor(row.key));
        if (draft !== undefined) { host('editLine', row.key, draft, state.cardId); state.drafts.delete(keyFor(row.key)); }
      });
      area.addEventListener('keydown', event => {
        if (event.key === 'Escape') { area.value = state.values.get(row.key) || ''; state.drafts.delete(keyFor(row.key)); textareaHeight(area); area.blur(); return; }
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault(); area.blur();
          const next = state.rows[index + 1]; if (next) input(next.key)?.focus();
        }
        if (event.key === 'Tab' && !event.shiftKey && index === state.rows.length - 1) { event.preventDefault(); area.blur(); }
      });
      root.appendChild(el); textareaHeight(area);
    });
    if (state.smart && state.type === 'checkIn') {
      root.prepend(callsignRow()); textareaHeight(input('__callsign'));
      if (state.focusCallsign) { state.focusCallsign = false; input('__callsign').focus(); }
    }
    if (focused?.key) {
      const restored = input(focused.key);
      if (restored) {
        restored.focus({ preventScroll: true });
        const end = Math.min(focused.end ?? restored.value.length, restored.value.length);
        const start = Math.min(focused.start ?? end, end);
        restored.setSelectionRange(start, end);
      }
    }
    updateHeader(); markCurrent(); renderSmart(); renderListen(); fit();
  }
  let listenTimer = 0;
  function renderListen() {
    const l = state.listen; $('listen').hidden = !l; if (!l) { $('heard').hidden = true; clearInterval(listenTimer); return; }
    $('record').setAttribute('aria-pressed', String(l.recording)); $('record').lastChild.textContent = l.recording ? 'Stop' : 'Record';
    $('listen-jtac').textContent = l.jtac || '';
    const labels = $('listen-labels'); labels.replaceChildren();
    l.labels.forEach(name => { const b = document.createElement('button'); b.type = 'button'; b.className = 'pick'; b.textContent = name;
      b.setAttribute('aria-pressed', String(l.label === name)); b.addEventListener('click', () => host('listen', 'label', name)); labels.appendChild(b); });
    $('heard-toggle').hidden = !l.heard; $('heard').textContent = l.heard || '';
    document.querySelectorAll('.field').forEach(el => el.classList.toggle('unsure', l.unsure.includes(el.dataset.key)));
    clearInterval(listenTimer);
    const tick = () => { const s = Math.floor((Date.now() - l.startedAt) / 1000); $('listen-state').textContent = l.recording ? `Recording ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Ready'; };
    tick(); if (l.recording) listenTimer = setInterval(tick, 500);
  }
  function markCurrent() {
    document.querySelectorAll('.field').forEach(el => el.classList.toggle('current', el.dataset.key === state.current));
  }
  function renderCards() {
    const root = $('cards'), query = $('search').value.trim().toLowerCase(); root.replaceChildren();
    const cards = state.cards.filter(c => !query || `${c.name} ${state.defs[c.type]?.title || ''}`.toLowerCase().includes(query));
    $('no-cards').hidden = cards.length > 0;
    let group = null;
    if (state.smart) cards.sort(byGroup);
    cards.forEach(c => {
      if (state.smart && groupOf(c) !== group) {
        group = groupOf(c);
        const head = document.createElement('p'); head.className = 'card-group'; head.textContent = group;
        root.appendChild(head);
      }
      const button = document.createElement('button'); button.className = 'card-item'; button.type = 'button'; button.setAttribute('aria-current', String(c.id === state.cardId));
      button.innerHTML = `<span><span class="card-title"></span><small></small></span><span class="card-count"></span>`;
      button.querySelector('.card-title').textContent = state.smart && c.blank ? 'Check-in' : state.smart && c.type === 'checkIn' && c.aircraft ? c.aircraft : c.name;
      button.querySelector('small').textContent = state.defs[c.type]?.short || c.type;
      button.querySelector('.card-count').textContent = `${c.filled}/${c.total}`;
      button.addEventListener('click', () => host('selectCard', c.id)); root.appendChild(button); });
    renderTabs();
  }
  const GROUPS = ['Aircraft', 'Close air support', 'Fires', 'Air movement', 'Medical', 'My briefs'];
  const SHORT_GROUPS = { 'Close air support': 'CAS', 'Air movement': 'Air', Medical: 'Med', 'My briefs': 'Mine' };
  const groupOf = c => c.type === 'checkIn' ? 'Aircraft' : (state.defs[c.type]?.group || 'My briefs');
  const byGroup = (a, b) => (GROUPS.indexOf(groupOf(a)) - GROUPS.indexOf(groupOf(b))) || (b.blank - a.blank);
  function renderTabs() {
    const root = $('tabs'), seen = new Map(); root.replaceChildren();
    const cards = state.smart ? [...state.cards].sort(byGroup) : state.cards;
    let group = null, set = root;
    cards.forEach(c => {
      if (state.smart && groupOf(c) !== group) {
        group = groupOf(c);
        set = document.createElement('span'); set.className = 'tab-set';
        const label = document.createElement('span'); label.className = 'tab-group'; label.textContent = SHORT_GROUPS[group] || group;
        const head = document.createElement('span'); head.className = 'tab-head'; head.appendChild(label);
        set.appendChild(head); root.appendChild(set); set.head = head;
      }
      const def = state.defs[c.type] || {}, n = (seen.get(c.type) || 0) + 1; seen.set(c.type, n);
      const many = state.cards.filter(o => o.type === c.type).length > 1;
      const tab = document.createElement('button'); tab.type = 'button'; tab.className = 'tab'; tab.title = c.name;
      if (state.smart && c.blank) { tab.textContent = 'Check-in'; tab.classList.add('add-aircraft'); tab.title = 'Always-there check-in'; }
      else tab.textContent = state.smart && c.type === 'checkIn' ? (c.aircraft || c.name) : `${def.short || def.title || c.name}${many ? ` ${n}` : ''}`;
      tab.setAttribute('aria-current', String(c.id === state.cardId));
      tab.addEventListener('click', () => { if (state.smart && c.blank) state.focusCallsign = true; host('selectCard', c.id); });
      (set.head?.childElementCount === 1 ? set.head : set).appendChild(tab);
    });
    fitSoon();
  }
  function renderPicker() {
    const root = $('template-picker'); root.replaceChildren();
    const own = document.createElement('button'); own.className = 'template-option'; own.type = 'button';
    own.innerHTML = `<span class="template-abbr">+</span><span><strong>Make your own brief</strong><small>Your own name and rows, with a guide for each</small></span>`;
    own.addEventListener('click', () => { $('new-dialog').close(); openLayout(true); }); root.appendChild(own);
    Object.values(state.defs).forEach(d => { const option = document.createElement('button'); option.className = 'template-option'; option.type = 'button';
      option.innerHTML = `<span class="template-abbr"></span><span><strong></strong><small></small></span>`;
      option.querySelector('.template-abbr').textContent = d.short || d.id; option.querySelector('strong').textContent = d.title || d.id; option.querySelector('small').textContent = d.description || '';
      option.addEventListener('click', () => { host('addCard', d.id, false); $('new-dialog').close(); }); root.appendChild(option); });
  }
  let layout = null;
  const blankRow = () => ({ key: '', number: '', label: '', placeholder: '', kind: 'text' });
  function renumber() { layout.rows.forEach((r, i) => { if (/^\d+$/.test(r.number)) r.number = String(i + 1); }); }
  function renderLayoutRows() {
    const root = $('layout-rows'); root.replaceChildren();
    layout.rows.forEach((row, index) => {
      const el = document.createElement('div'); el.className = 'layout-row';
      el.innerHTML = `<input class="l-number" maxlength="4" aria-label="Row number"><input class="l-label" maxlength="60" aria-label="Row name" spellcheck="false"><input class="l-hint" maxlength="160" aria-label="Guide" spellcheck="false"><select class="l-kind" aria-label="What the row holds"><option value="text">Text</option><option value="location">Grid</option><option value="number">Numbers</option></select><span class="layout-tools"><button class="icon-button" type="button" data-act="up" data-icon="up" aria-label="Move up"></button><button class="icon-button" type="button" data-act="down" data-icon="down" aria-label="Move down"></button><button class="icon-button" type="button" data-act="remove" data-icon="close" aria-label="Remove row"></button></span>`;
      const bind = (cls, name) => { const control = el.querySelector(cls); control.value = row[name]; control.addEventListener('input', () => { row[name] = control.value; }); };
      bind('.l-number', 'number'); bind('.l-label', 'label'); bind('.l-hint', 'placeholder'); bind('.l-kind', 'kind');
      el.querySelector('.l-number').placeholder = String(index + 1);
      el.querySelector('.l-label').placeholder = 'Row name';
      el.querySelector('.l-hint').placeholder = 'e.g. Direction, distance, type';
      el.querySelectorAll('[data-act]').forEach(button => button.addEventListener('click', () => {
        const act = button.dataset.act;
        if (act === 'remove') layout.rows.splice(index, 1);
        else { const to = index + (act === 'up' ? -1 : 1); if (to < 0 || to >= layout.rows.length) return; [layout.rows[index], layout.rows[to]] = [layout.rows[to], layout.rows[index]]; }
        if (!layout.rows.length) layout.rows.push(blankRow());
        renumber(); renderLayoutRows();
      }));
      root.appendChild(el);
    });
    decorate(root);
  }
  function openLayout(fresh) {
    const b = fresh ? { title: '', short: '', hail: '', rows: [blankRow()] } : brief();
    layout = { id: fresh ? '' : b.id, custom: !!b.custom, edited: !!b.edited, description: fresh ? '' : (b.description || ''),
      rows: (b.rows || []).map(r => ({ key: r.key, number: r.number || '', label: r.label || '', placeholder: r.placeholder || '', kind: r.kind || 'text' })) };
    $('layout-title').textContent = fresh ? 'New brief' : 'Edit layout';
    $('layout-name').value = b.title || ''; $('layout-short').value = b.short || ''; $('layout-hail').value = b.hail || '';
    $('layout-reset').hidden = fresh || layout.custom || !layout.edited; $('layout-delete').hidden = fresh || !layout.custom;
    renderLayoutRows(); $('layout-dialog').showModal(); $('layout-name').focus();
  }
  function saveLayout() {
    const title = $('layout-name').value.trim();
    if (!title) { toast('Give the brief a name.', 'error'); $('layout-name').focus(); return; }
    if (layout.rows.some(r => r.key && !r.label.trim())) { toast('Every existing row needs a name.', 'error'); return; }
    const rows = layout.rows.filter(r => r.label.trim());
    if (!rows.length) { toast('Add at least one row with a name.', 'error'); return; }
    host('saveBrief', { id: layout.id, title, short: $('layout-short').value.trim(), hail: $('layout-hail').value.trim(), description: layout.description, rows });
    $('layout-dialog').close();
  }
  function toggleReading() { state.preferences.readMode = !state.preferences.readMode; updateBodyClasses(); host('setViewPreferences', state.preferences); }
  function saveTitle() { const c = activeCard(), title = $('brief-title').value.trim(); if (c && title && title !== c.name) host('renameCard', c.id, title); }
  function saveContext() { host('updateCardContext', { aircraft: $('aircraft').value.trim().toUpperCase(), mine: $('controller').value.trim().toUpperCase() }); }

  $('new-brief').addEventListener('click', () => $('new-dialog').showModal());
  $('record').addEventListener('click', () => host('listen', 'toggle'));
  $('update-now').addEventListener('click', () => host('update', 'now'));
  $('update-later').addEventListener('click', () => { $('update').hidden = true; host('update', 'later'); });
  $('listen-jtac').addEventListener('click', () => host('listen', 'jtac'));
  $('heard-toggle').addEventListener('click', () => { $('heard').hidden = !$('heard').hidden; });
  $('new-close').addEventListener('click', () => $('new-dialog').close());
  $('settings').addEventListener('click', () => host('openSettings'));
  $('sidebar-toggle').addEventListener('click', () => { state.preferences.sidebarCollapsed = !state.preferences.sidebarCollapsed; updateBodyClasses(); host('setViewPreferences', state.preferences); });
  $('read-mode').addEventListener('click', toggleReading); $('copy').addEventListener('click', () => host('copyBrief'));
  const menuButtons = ['more', 'strip-more'];
  function setMenu(open) { $('brief-menu').hidden = !open; menuButtons.forEach(id => $(id).setAttribute('aria-expanded', String(open))); }
  menuButtons.forEach(id => $(id).addEventListener('click', () => setMenu($('brief-menu').hidden)));
  document.addEventListener('pointerdown', event => {
    if (!$('brief-menu').hidden && !event.target.closest('#brief-menu, #more, #strip-more')) setMenu(false);
  });
  $('menu-new').addEventListener('click', () => { setMenu(false); $('new-dialog').showModal(); });
  $('menu-settings').addEventListener('click', () => { setMenu(false); host('openSettings'); });
  [['size-compact', 'compact'], ['size-full', 'full']].forEach(([id, which]) => $(id).addEventListener('click', () => { setMenu(false); host('window', which); }));
  narrowQuery.addEventListener('change', updateBodyClasses);
  ['strip-clear', 'clear-bottom'].forEach(id => $(id).addEventListener('click', () => host('clear')));
  window.addEventListener('resize', fitSoon);
  $('duplicate').addEventListener('click', () => { host('addCard', state.type, true); $('brief-menu').hidden = true; });
  $('undo').addEventListener('click', () => host('undo')); $('redo').addEventListener('click', () => host('redo'));
  $('clear').addEventListener('click', () => { host('clear'); $('brief-menu').hidden = true; });
  $('edit-layout').addEventListener('click', () => { $('brief-menu').hidden = true; $('more').setAttribute('aria-expanded', 'false'); openLayout(false); });
  $('layout-add').addEventListener('click', () => { layout.rows.push(blankRow()); renderLayoutRows(); $('layout-rows').lastElementChild.querySelector('.l-label').focus(); });
  $('layout-save').addEventListener('click', saveLayout);
  ['layout-close', 'layout-cancel'].forEach(id => $(id).addEventListener('click', () => $('layout-dialog').close()));
  $('layout-reset').addEventListener('click', () => { if (confirm('Put this brief back to its original rows?')) { host('resetBrief', layout.id); $('layout-dialog').close(); } });
  $('layout-delete').addEventListener('click', () => { if (confirm('Delete this brief and every card made from it?')) { host('deleteBrief', layout.id); $('layout-dialog').close(); } });
  $('delete').addEventListener('click', () => { if (confirm(`Delete ${activeCard()?.name || 'this brief'}?`)) host('removeCard', state.cardId); });
  $('search').addEventListener('input', renderCards); $('brief-title').addEventListener('input', () => { clearTimeout(titleTimer); titleTimer = setTimeout(saveTitle, 400); }); $('brief-title').addEventListener('blur', saveTitle);
  ['aircraft', 'controller'].forEach(id => $(id).addEventListener('input', () => { clearTimeout(contextTimer); contextTimer = setTimeout(() => { contextTimer = null; saveContext(); }, 400); }));
  ['aircraft', 'controller'].forEach(id => $(id).addEventListener('blur', () => { if (!contextTimer) return; clearTimeout(contextTimer); contextTimer = null; saveContext(); }));
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.isComposing) return;
    if (event.key.toLowerCase() === 'n') { event.preventDefault(); if (!$('new-dialog').open) $('new-dialog').showModal(); }
    const typing = event.target.closest?.('input, textarea, [contenteditable="true"]');
    if (event.key.toLowerCase() === 'z' && !typing) {
      event.preventDefault(); host(event.shiftKey ? 'redo' : 'undo');
    }
  });

  bridge({
    setWorkspace(defs, type) { state.defs = defs || {}; state.type = type || ''; state.values.clear(); renderPicker(); renderFields(); },
    setCards(_mission, cards, cardId) { state.cards = cards || []; state.cardId = cardId || ''; renderCards(); updateHeader(); },
    setCardContext(context) {
      state.context = { ...state.context, ...(context || {}) }; updateHeader();
      const area = input('__callsign');
      if (area && document.activeElement !== area) { area.value = state.context.aircraft || ''; area.nextElementSibling.textContent = area.value || '—'; textareaHeight(area); }
    },
    setSmart(smart) { state.smart = smart || null; renderSmart(); renderCards(); },
    setViewPreferences(prefs) { state.preferences = { ...state.preferences, ...(prefs || {}) }; updateBodyClasses(); },
    setStatus(text) { if (text) toast(text); },
    setUpdate(u) {
      $('update').hidden = !u; if (!u) return;
      const busy = u.state === 'downloading';
      $('update-text').textContent = busy ? `Downloading JTAC Helper ${u.version}… ${u.percent || 0}%. It restarts by itself.` : `JTAC Helper ${u.version} is available.`;
      $('update-now').hidden = busy; $('update-later').hidden = busy; fitSoon();
    },
    setListen(listen) { state.listen = listen; renderListen(); fitSoon(); },
    setLine(key, value, at) { if (at) state.at.set(key, at); updateField(key, value); },
    setHistoryState(history) { state.history = history || {}; $('undo').disabled = !state.history.canUndo; $('redo').disabled = !state.history.canRedo; },
    resetBoard() { state.values.clear(); state.drafts.clear(); state.at.clear(); state.current = ''; $('fields').replaceChildren(); },
    setSaveError(error) { const el = $('save-error'); el.textContent = error ? 'Changes could not be saved' : ''; el.hidden = !error; if (error) toast('Changes could not be saved. Check disk access.', 'error'); }
  });
  decorate(); updateBodyClasses();
})();
