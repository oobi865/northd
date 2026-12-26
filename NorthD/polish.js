/* NorthD/polish.js — Veyra cursor + a quieter NorthD UI. Self-contained: injects its own CSS. */
(function () {
  'use strict';
  if (window.__ndPolish) return; window.__ndPolish = 1;
  function $(id) { return document.getElementById(id); }

  var css = [
    /* Veyra cursor */
    '.vy-cursor{position:fixed;left:0;top:0;z-index:99999;pointer-events:none;opacity:0;transform:translate(-100px,-100px);transition:transform .55s cubic-bezier(.2,.8,.2,1),opacity .25s;}',
    '.vy-cursor.on{opacity:1}',
    '.vy-cursor svg{display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}',
    '.vy-cursor .vy-tag{position:absolute;left:18px;top:16px;white-space:nowrap;max-width:240px;overflow:hidden;text-overflow:ellipsis;font:500 11px/1 ui-monospace,"SF Mono",Menlo,monospace;color:#0b0d10;background:#e8eaed;padding:4px 6px;border-radius:4px}',
    '.vy-cursor .vy-ring{position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;border:2px solid #e8eaed;opacity:0}',
    '.vy-cursor.click .vy-ring{animation:vyRing .45s ease-out}',
    '@keyframes vyRing{0%{opacity:.9;transform:scale(.4)}100%{opacity:0;transform:scale(2.4)}}',
    '.vy-target{outline:1px solid rgba(232,234,237,.55);outline-offset:2px;border-radius:6px;transition:outline-color .3s}',
    '@media (prefers-reduced-motion:reduce){.vy-cursor{transition:opacity .2s}.vy-cursor.click .vy-ring{animation:none}}',
    /* Quieter chrome */
    '.nd-ads{display:none!important}',
    '.nt-strip,.nt-logo-text em{display:none!important}',
    '.nd-polish-bg{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:12px auto 0}',
    '.nd-polish-bg button{all:unset;cursor:pointer;font-size:12px;color:var(--muted);padding:5px 10px;border:1px solid var(--border);border-radius:6px}',
    '.nd-polish-bg button:hover{color:var(--text);border-color:var(--border-strong,var(--border))}',
    '.nd-side-tabs button{letter-spacing:0}',
  ].join('\n');
  var st = document.createElement('style'); st.id = 'nd-polish-css'; st.textContent = css; document.head.appendChild(st);

  /* ---------- Quieter UI ---------- */
  var EMOJI = /^[←-⯿☀-➿️\u{1F300}-\u{1FAFF}\s]+/u;
  function strip(el) { if (el && el.firstChild && el.firstChild.nodeType === 3) el.firstChild.textContent = el.firstChild.textContent.replace(EMOJI, ''); }
  var bgIds = ['ntRandomBg', 'ntAutoCycle', 'ntSurprise', 'ntSaveBg', 'ntOsBg'];
  var first = $(bgIds[0]);
  if (first) {
    var row = document.createElement('div'); row.className = 'nd-polish-bg';
    first.parentNode.insertBefore(row, first);
    var names = { ntRandomBg: 'Random backdrop', ntSurprise: 'Surprise me', ntSaveBg: 'Save as PNG', ntOsBg: 'Set as wallpaper' };
    bgIds.forEach(function (id) {
      var b = $(id); if (!b) return;
      b.removeAttribute('style'); strip(b);
      if (names[id]) b.textContent = names[id];
      row.appendChild(b);
    });
    var auto = $('ntAutoCycle');
    if (auto) new MutationObserver(function () { var t = auto.textContent, c = t.replace(EMOJI, ''); if (c !== t) auto.textContent = c; }).observe(auto, { childList: true, characterData: true, subtree: true });
  }
  var prof = $('profileBtn'); if (prof && prof.firstChild && prof.firstChild.nodeType === 3) prof.firstChild.textContent = '';
  var nb = $('newTabBtn'); if (nb && nb.textContent.trim() === '＋') nb.textContent = '+';
  document.querySelectorAll('.nt-quick button > span:first-child').forEach(function (s) { s.remove(); });
  document.querySelectorAll('.nt-shortcut span').forEach(function (s) { if (/[↗]/.test(s.textContent)) s.remove(); });
  var tag = document.querySelector('.nt-tag');
  if (tag && /intelligent companion/i.test(tag.textContent)) tag.textContent = 'A browser with an agent that reads pages and runs commands.';

  /* ---------- Veyra cursor ---------- */
  var activity = $('veyraActivity'), stop = $('veyraStop');
  if (!activity) return;
  var cur = document.createElement('div'); cur.className = 'vy-cursor'; cur.setAttribute('aria-hidden', 'true');
  cur.innerHTML = '<span class="vy-ring"></span><svg width="18" height="22" viewBox="0 0 18 22"><path d="M1 1l15 9.2-6.6 1.4L13 20l-3 1.3-3.5-8.2L1 17.5z" fill="#e8eaed" stroke="#0b0d10" stroke-width="1.2" stroke-linejoin="round"/></svg><span class="vy-tag"></span>';
  document.body.appendChild(cur);
  var tagEl = cur.querySelector('.vy-tag'), lastTarget = null, idleTimer = 0;

  function running() { return stop && !stop.hidden; }
  function moveTo(el, label) {
    if (!el || !el.getBoundingClientRect) return;
    var r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
    var x = Math.round(r.left + Math.min(r.width - 6, 28)), y = Math.round(r.top + r.height / 2);
    cur.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    cur.classList.add('on');
    if (label != null) { tagEl.textContent = label; tagEl.style.display = label ? '' : 'none'; }
    if (lastTarget && lastTarget !== el) lastTarget.classList.remove('vy-target');
    el.classList.add('vy-target'); lastTarget = el;
    setTimeout(function () { cur.classList.remove('click'); void cur.offsetWidth; cur.classList.add('click'); }, 520);
  }
  function hide() {
    cur.classList.remove('on');
    if (lastTarget) { lastTarget.classList.remove('vy-target'); lastTarget = null; }
  }
  function onItem(n) {
    if (!running() || n.nodeType !== 1) return;
    var code = n.querySelector && n.querySelector('code');
    var text = (code ? code.textContent : n.textContent || '').trim();
    var label = /vx-cmd/.test(n.className) ? '$ ' + text : /vx-out/.test(n.className) ? 'reading output' : text.slice(0, 40);
    var addr = $('address');
    if (/^(fetch|search)/i.test(text) && addr) moveTo(addr, text.slice(0, 40));
    else moveTo(n, label);
    n.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  new MutationObserver(function (muts) {
    /* wait a tick so veyra-ui.js can restyle the item first */
    setTimeout(function () { muts.forEach(function (m) { m.addedNodes.forEach(onItem); }); }, 30);
  }).observe(activity, { childList: true });
  if (stop) new MutationObserver(function () {
    clearTimeout(idleTimer);
    if (running()) { var t = $('veyraTask'); moveTo(t, 'reading task'); }
    else {
      var out = $('veyraOutput');
      if (out && out.textContent.trim()) moveTo(out, 'done');
      idleTimer = setTimeout(hide, 1400);
    }
  }).observe(stop, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('resize', function () { if (lastTarget && cur.classList.contains('on')) moveTo(lastTarget, null); });
})();


/* ---------- Calmer look + in-panel start prompt ---------- */
(function () {
  'use strict';
  var css = [
    '.nt-card,.nt-search,.nd-overlay-note,.cmd-palette{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}',
    '.nt-card,.nt-search,.buddy-card,.nt-theme-chip{box-shadow:none!important}',
    '.nt-card{border-radius:10px}',
    '.nt-search{border-radius:10px;border-color:var(--border)}',
    '.nt-search:focus-within,.nd-address-form:focus-within{box-shadow:none!important;border-color:var(--border-strong,var(--border))!important}',
    '.nt-mark{background:var(--text)!important;color:var(--pa-bg)!important}',
    '.nt-logo-mark rect{fill:var(--text)}',
    '.nt-logo-mark text{fill:var(--pa-bg)}',
    '.nt-quick button:hover{border-color:var(--border-strong,var(--border));background:var(--glass-strong,var(--glass))}',
    '.nt-quick span{color:inherit}',
    '.nd-side-tabs button{font-weight:500}',
    '.nd-side-tabs button.active{background:var(--glass-strong,var(--glass));font-weight:600}',
    '.nd-tier-pill{font-weight:600;letter-spacing:0}',
    '.nt-name{font-weight:650;letter-spacing:-.01em}',
    '.dot.ok{box-shadow:none}',
    '.vy-confirm{border:1px solid var(--border);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px;font-size:12.5px;line-height:1.45;color:var(--text)}',
    '.vy-confirm pre{margin:0;white-space:pre-wrap;font:inherit;color:var(--muted)}',
    '.vy-confirm .vy-row{display:flex;gap:6px}',
    '.vy-confirm button{all:unset;cursor:pointer;padding:6px 12px;border-radius:6px;font-weight:600;border:1px solid var(--border)}',
    '.vy-confirm button.go{background:var(--text);color:var(--pa-bg);border-color:transparent}',
  ].join('\n');
  var st = document.createElement('style'); st.id = 'nd-polish-css-2'; st.textContent = css; document.head.appendChild(st);

  /* Replaces the browser pop-up before a computer-use run. Resolves true/false. */
  window.veyraConfirm = function (plan) {
    return new Promise(function (resolve) {
      var out = document.getElementById('veyraOutput');
      if (!out || !out.parentNode) { resolve(window.confirm(plan + '\n\nStart?')); return; }
      var box = document.createElement('div'); box.className = 'vy-confirm';
      var pre = document.createElement('pre'); pre.textContent = String(plan || '').trim();
      var row = document.createElement('div'); row.className = 'vy-row';
      var go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = 'Start';
      var no = document.createElement('button'); no.type = 'button'; no.textContent = 'Cancel';
      row.appendChild(go); row.appendChild(no); box.appendChild(pre); box.appendChild(row);
      out.parentNode.insertBefore(box, out);
      function done(v) { box.remove(); document.removeEventListener('keydown', key); resolve(v); }
      function key(e) { if (e.key === 'Escape') done(false); }
      go.addEventListener('click', function () { done(true); });
      no.addEventListener('click', function () { done(false); });
      document.addEventListener('keydown', key);
      go.focus();
    });
  };
})();
