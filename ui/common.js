'use strict';
window.UI = (() => {
  const icons={
    minimize:'<path d="M5 12h14"/>',maximize:'<rect x="5" y="5" width="14" height="14" rx="1"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',
    sidebar:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    read:'<path d="M3 5h6a4 4 0 0 1 3 1 4 4 0 0 1 3-1h6v14h-6a4 4 0 0 0-3 1 4 4 0 0 0-3-1H3Z M12 6v14"/>',
    copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="var(--sidebar)"/><circle cx="15" cy="17" r="3" fill="var(--sidebar)"/>',
    up:'<path d="m6 15 6-6 6 6"/>',down:'<path d="m6 9 6 6 6-6"/>'
  };
  const $=id=>document.getElementById(id);
  const host=(name,...args)=>window.host?.[name]?.(...args);
  function decorate(root=document){
    root.querySelectorAll('[data-icon]').forEach(el=>{
      if(el.querySelector('svg'))return;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
      svg.innerHTML=icons[el.dataset.icon]||'';el.prepend(svg);
    });
  }
  function bridge(api){
    window.JTAC=api;
    window.__JTACBridge?.ready(call=>{
      if(Object.prototype.hasOwnProperty.call(api,call.fn)&&typeof api[call.fn]==='function')
        api[call.fn](...(Array.isArray(call.args)?call.args:[]));
    });
  }
  let timer;
  function toast(message,tone=''){
    const el=$('toast');if(!el)return;
    clearTimeout(timer);el.textContent=message;el.dataset.tone=tone;el.hidden=!message;
    if(message)timer=setTimeout(()=>{el.hidden=true},4500);
  }
  document.querySelectorAll('[data-window]').forEach(b=>b.addEventListener('click',()=>host('window',b.dataset.window)));
  decorate();
  // 'needs-mod': a plain letter, digit, space, arrow or symbol, which is only allowed with Ctrl or Alt
  // the next key press as an Electron accelerator ("Ctrl+F9"); '' clears (Backspace, Delete), null cancels (Escape)
  // also a mouse button: middle, back (Mouse4) or forward (Mouse5); a left click cancels
  const CODES = { NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
    Space: 'Space', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down',
    ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' };
  const BUTTONS = { 1: 'Middle', 3: 'Mouse4', 4: 'Mouse5' };
  function captureKey(done, arrows = false) {
    const finish = value => { window.removeEventListener('keydown', key, true); window.removeEventListener('mousedown', mouse, true); done(value); };
    const key = event => {
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Escape') return finish(null);
      if (['Backspace', 'Delete'].includes(event.key)) return finish('');
      const c = event.code;
      const name = /^F\d{1,2}$/.test(c) ? c : /^Key[A-Z]$/.test(c) ? c.slice(3) : /^Digit\d$/.test(c) ? c.slice(5) : /^Numpad\d$/.test(c) ? `num${c.slice(6)}` : CODES[c];
      if (!name) return;
      // games and typing need these keys; taken globally they would stop working everywhere
      if (!/^(?:F\d+|num\w+|Insert|Home|End|PageUp|PageDown)$/.test(name) && !(arrows && /^(?:Left|Right|Up|Down)$/.test(name)) && !event.ctrlKey && !event.altKey) return finish('needs-mod');
      finish([event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('+'));
    };
    const mouse = event => {
      event.preventDefault(); event.stopPropagation();
      finish(BUTTONS[event.button] || null);
    };
    window.addEventListener('keydown', key, true);
    setTimeout(() => window.addEventListener('mousedown', mouse, true));
  }
  const ARROWS = { Left: '←', Right: '→', Up: '↑', Down: '↓' };
  const keyLabel = k => (k || '').split('+').map(p => ARROWS[p] || p).join('+');
  // one key, one job: a key given to one job is taken off any other
  const giveKey = (keys, job, key) => ({ ...Object.fromEntries(Object.entries(keys || {}).map(([j, k]) => [j, key && k === key ? '' : k])), [job]: key });
  return {$,host,decorate,bridge,toast,captureKey,keyLabel,giveKey};
})();
