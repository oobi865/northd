/* NorthD/polish.js — Veyora cursor + a quieter NorthD UI. Self-contained: injects its own CSS. */
(function () {
  'use strict';
  if (window.__ndPolish) return; window.__ndPolish = 1;
  function $(id) { return document.getElementById(id); }

  var css = [
    /* Veyora cursor */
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

  /* ---------- Veyora cursor ---------- */
  var activity = $('veyoraActivity'), stop = $('veyoraStop');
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
    /* wait a tick so veyora-ui.js can restyle the item first */
    setTimeout(function () { muts.forEach(function (m) { m.addedNodes.forEach(onItem); }); }, 30);
  }).observe(activity, { childList: true });
  if (stop) new MutationObserver(function () {
    clearTimeout(idleTimer);
    if (running()) { var t = $('veyoraTask'); moveTo(t, 'reading task'); }
    else {
      var out = $('veyoraOutput');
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
  window.veyoraConfirm = function (plan, actionLabel) {
    var label = actionLabel || 'Start';
    return new Promise(function (resolve) {
      var out = document.getElementById('veyoraOutput');
      if (!out || !out.parentNode) { resolve(window.confirm(plan + '\n\n' + label + '?')); return; }
      var box = document.createElement('div'); box.className = 'vy-confirm';
      var pre = document.createElement('pre'); pre.textContent = String(plan || '').trim();
      var row = document.createElement('div'); row.className = 'vy-row';
      var go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = label;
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

/* ---------- Veyora's computer: a live screen that opens when computer use starts ---------- */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var stop = $('veyoraStop'), activity = $('veyoraActivity'), cu = $('veyoraComputerUse');
  var host = document.querySelector('.nd-viewport') || document.body;
  if (!stop || !activity) return;
  var css = [
    '.vc-win{position:absolute;right:16px;bottom:16px;z-index:40;width:min(560px,calc(100% - 32px));height:min(360px,calc(100% - 32px));display:flex;flex-direction:column;background:#0b0d10;color:#d7dce2;border:1px solid rgba(255,255,255,.14);border-radius:8px;overflow:hidden;font:12px/1.5 ui-monospace,"SF Mono",Menlo,monospace;opacity:0;transform:translateY(8px);transition:opacity .2s,transform .2s;pointer-events:none}',
    '.vc-win.on{opacity:1;transform:none;pointer-events:auto}',
    '.vc-bar{flex:none;display:flex;align-items:center;gap:8px;padding:6px 10px;background:#15181d;border-bottom:1px solid rgba(255,255,255,.08);font:500 11.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#9aa3ad;cursor:move;user-select:none}',
    '.vc-bar b{color:#e8eaed;font-weight:600}',
    '.vc-state{margin-left:auto;display:flex;align-items:center;gap:6px}',
    '.vc-state i{width:6px;height:6px;border-radius:50%;background:#6b7280}',
    '.vc-win.busy .vc-state i{background:#e8eaed;animation:vcBlink 1s steps(2) infinite}',
    '@keyframes vcBlink{50%{opacity:.25}}',
    '.vc-x{all:unset;cursor:pointer;padding:0 4px;color:#9aa3ad}',
    '.vc-x:hover{color:#e8eaed}',
    '.vc-screen{flex:1;overflow:auto;padding:10px 12px;white-space:pre-wrap;word-break:break-word}',
    '.vc-cmd{color:#e8eaed}',
    '.vc-cmd::before{content:"$ ";color:#6b7280}',
    '.vc-out{color:#9aa3ad}',
    '.vc-err{color:#ff9b9b}',
    '.vc-note{color:#6b7280}',
    '.vc-caret{display:inline-block;width:7px;height:13px;background:#e8eaed;vertical-align:-2px;animation:vcBlink 1s steps(2) infinite}',
    '@media (prefers-reduced-motion:reduce){.vc-win{transition:none}.vc-caret,.vc-win.busy .vc-state i{animation:none}}',
  ].join('\n');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var win = document.createElement('div'); win.className = 'vc-win'; win.setAttribute('role', 'log'); win.setAttribute('aria-label', "Veyora's computer");
  win.innerHTML = '<div class="vc-bar"><b>Veyora’s computer</b><span class="vc-where"></span><span class="vc-state"><i></i><span class="vc-status">idle</span></span><button class="vc-x" type="button" aria-label="Hide">✕</button></div><div class="vc-screen"></div>';
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(win);
  var screen = win.querySelector('.vc-screen'), statusEl = win.querySelector('.vc-status'), whereEl = win.querySelector('.vc-where');
  var caret = document.createElement('span'); caret.className = 'vc-caret';
  var queue = Promise.resolve(), runId = 0, liveNode = null;

  function line(cls, text) { var d = document.createElement('div'); d.className = cls; d.textContent = text; if (caret.parentNode !== screen) screen.appendChild(caret); screen.insertBefore(d, caret); screen.scrollTop = screen.scrollHeight; return d; }
  function status(t) { statusEl.textContent = t; }
  function typeCmd(cmd, id) {
    return new Promise(function (done) {
      var d = line('vc-cmd', ''), i = 0;
      var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) { d.textContent = cmd; return done(); }
      (function tick() {
        if (id !== runId) return done();
        d.textContent = cmd.slice(0, ++i); screen.scrollTop = screen.scrollHeight;
        if (i < cmd.length) setTimeout(tick, Math.max(8, 24 - cmd.length / 8)); else done();
      })();
    });
  }
  function isComputerRun() { return !cu || cu.checked; }
  function open() {
    runId++; screen.textContent = ''; screen.appendChild(caret); liveNode = null;
    var sb = $('veyoraSandbox');
    whereEl.textContent = sb && sb.checked ? '· Docker container' : '· this machine';
    win.classList.add('on', 'busy'); status('starting');
    line('vc-note', 'Task: ' + (($('veyoraTask') || {}).value || '').trim());
  }
  function finish() {
    var id = runId;
    queue = queue.then(function () {
      if (id !== runId) return;
      win.classList.remove('busy'); status('finished'); caret.remove();
      var out = $('veyoraOutput'); var a = out && out.querySelector('.answer');
      if (a && a.textContent.trim()) line('vc-note', '— ' + a.textContent.trim().split('\n')[0].slice(0, 200));
    });
  }

  new MutationObserver(function () {
    if (!stop.hidden && isComputerRun()) open();
    else if (stop.hidden && win.classList.contains('busy')) finish();
  }).observe(stop, { attributes: true, attributeFilter: ['hidden'] });

  new MutationObserver(function (muts) {
    if (!win.classList.contains('busy')) return;
    var id = runId;
    muts.forEach(function (m) { m.addedNodes.forEach(function (n) {
      if (n.nodeType !== 1) return;
      /* Items may arrive raw (from app.js) or already restyled by veyora-ui.js. */
      var title, body;
      if (n.classList.contains('vx-cmd')) { title = 'Step 0'; body = 'Running: ' + ((n.querySelector('code') || {}).textContent || ''); }
      else if (n.classList.contains('vx-out')) { title = 'Step 0'; body = (n.querySelector('pre') || n).textContent; }
      else if (n.classList.contains('vx-note')) { var m2 = /^(Error|Limit|Stopped|Cancelled)\b:?\s*(.*)$/i.exec(n.textContent.trim()); title = m2 ? m2[1] : ''; body = m2 ? m2[2] : n.textContent; if (!m2 && n.classList.contains('error')) { title = 'Error'; body = n.textContent; } }
      else { title = ((n.querySelector('.a-title') || {}).textContent || '').trim(); body = n.lastElementChild ? n.lastElementChild.textContent : n.textContent; }
      title = title.charAt(0).toUpperCase() + title.slice(1);
      if (/^Step \d+$/.test(title)) {
        if (/^Running: /.test(body)) {
          var cmd = body.replace(/^Running: /, '');
          queue = queue.then(function () { status('running'); liveNode = null; return typeCmd(cmd, id); });
        } else {
          var err = n.querySelector('.a-dot.error') != null || n.classList.contains('err');
          queue = queue.then(function () {
            if (id !== runId) return;
            if (!liveNode) line(err ? 'vc-out vc-err' : 'vc-out', body.trim() || '(no output)');
            liveNode = null; status('thinking');
          });
        }
      } else if (/^(Error|Limit|Stopped|Cancelled)$/.test(title)) {
        queue = queue.then(function () { if (id === runId) line('vc-note vc-err', title + ': ' + String(body).trim()); });
      } else if (/^Plan$/.test(title)) {
        queue = queue.then(function () { if (id === runId) status('waiting for Start'); });
      }
    }); });
  }).observe(activity, { childList: true });

  /* Stream live sandbox output into the screen as it arrives. */
  var out = $('veyoraOutput');
  if (out) new MutationObserver(function () {
    if (!win.classList.contains('busy')) return;
    var pre = out.querySelector('pre.live-out'); if (!pre) return;
    if (!liveNode) liveNode = line('vc-out', '');
    var seen = Number(pre.dataset.vcSeen || 0);
    liveNode.textContent += pre.textContent.slice(seen); pre.dataset.vcSeen = String(pre.textContent.length);
    screen.scrollTop = screen.scrollHeight;
  }).observe(out, { childList: true, subtree: true, characterData: true });

  win.querySelector('.vc-x').addEventListener('click', function () { win.classList.remove('on'); });
  /* Drag by the title bar. */
  var bar = win.querySelector('.vc-bar');
  bar.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.vc-x')) return;
    var r = win.getBoundingClientRect(), hr = host.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    function mv(ev) { win.style.left = Math.max(0, ev.clientX - hr.left - dx) + 'px'; win.style.top = Math.max(0, ev.clientY - hr.top - dy) + 'px'; win.style.right = 'auto'; win.style.bottom = 'auto'; }
    function up() { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); }
    bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
  });
  window.veyoraComputer = { show: function () { win.classList.add('on'); }, hide: function () { win.classList.remove('on'); } };
})();
