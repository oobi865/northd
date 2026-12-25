/* Veyra Live: floating agent bar, glove cursor, screen capture.
   Self-contained. Watches the existing Veyra/ClickGPT Stop buttons to know
   when an agent is running, and reuses them to stop it. */
(function () {
  'use strict';

  const css = `
  .vl-bar{position:fixed;left:50%;bottom:18px;transform:translate(-50%,12px);z-index:9000;
    display:flex;align-items:center;gap:10px;padding:7px 8px 7px 12px;border-radius:999px;
    background:color-mix(in srgb,var(--pa-panel,#0b1220) 88%,transparent);
    border:1px solid var(--border-strong,rgba(148,163,184,.34));
    box-shadow:0 10px 30px rgba(0,0,0,.35);backdrop-filter:blur(14px);
    font:500 13px/1 var(--pa-font,system-ui);color:var(--text,#e8eefc);
    opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease}
  .vl-bar.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}
  .vl-dot{width:8px;height:8px;border-radius:50%;background:var(--faint,#71809c)}
  .vl-bar.busy .vl-dot{background:var(--accent,#4f8cff);animation:vl-pulse 1.1s ease-in-out infinite}
  .vl-text{max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .vl-btn{border:0;border-radius:999px;padding:6px 10px;cursor:pointer;font:inherit;
    background:var(--glass,rgba(255,255,255,.06));color:inherit}
  .vl-btn:hover{background:var(--glass-strong,rgba(255,255,255,.11))}
  .vl-btn.stop{background:#e5484d;color:#fff}
  .vl-btn.stop[hidden]{display:none}
  .vl-glove{position:fixed;left:0;top:0;z-index:8999;pointer-events:none;opacity:0;
    transition:transform .7s cubic-bezier(.2,.8,.2,1),opacity .2s}
  .vl-glove.on{opacity:1}
  .vl-glove svg{display:block;filter:drop-shadow(0 3px 6px rgba(0,0,0,.4))}
  .vl-tag{position:absolute;left:26px;top:22px;padding:3px 7px;border-radius:6px;
    background:var(--accent,#4f8cff);color:#fff;font:600 11px/1 var(--pa-font,system-ui)}
  .vl-glove.click svg{transform:scale(.86);transition:transform .12s}
  @keyframes vl-pulse{50%{opacity:.35}}
  @media (prefers-reduced-motion:reduce){.vl-glove{transition:none}}`;

  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.className = 'vl-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML =
    '<span class="vl-dot"></span><span class="vl-text">Veyra is ready</span>' +
    '<button class="vl-btn" data-act="shot" title="Screenshot (Alt+S)">Screenshot</button>' +
    '<button class="vl-btn" data-act="rec" title="Record 3 seconds (Alt+R)">Record 3s</button>' +
    '<button class="vl-btn stop" data-act="stop" hidden>Stop</button>' +
    '<button class="vl-btn" data-act="hide" title="Hide (Alt+V)">✕</button>';
  document.body.appendChild(bar);

  const glove = document.createElement('div');
  glove.className = 'vl-glove';
  glove.innerHTML =
    '<svg width="30" height="34" viewBox="0 0 30 34" aria-hidden="true">' +
    '<path d="M9 3a2.5 2.5 0 0 1 5 0v9h1V5.5a2.5 2.5 0 0 1 5 0V13h1V8a2.5 2.5 0 0 1 5 0v12' +
    'c0 7-5 12-11 12-4.5 0-7.5-2.5-10-6.5L1.6 19a2.4 2.4 0 0 1 3.9-2.8L9 20Z" fill="#fff" ' +
    'stroke="#111" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M8 27h14" stroke="var(--accent,#4f8cff)" stroke-width="3" stroke-linecap="round"/></svg>' +
    '<span class="vl-tag">Veyra</span>';
  document.body.appendChild(glove);

  const text = bar.querySelector('.vl-text');
  const stopBtn = bar.querySelector('[data-act="stop"]');
  const say = (t) => { text.textContent = t; };
  const toast = (m, k) => (window.Pixel && window.Pixel.toast ? window.Pixel.toast(m, k) : say(m));

  /* ---- agent state: mirror the existing Stop buttons ---- */
  const sources = ['veyraStop', 'clickStop'];
  let running = false;
  let wander = null;

  function activeStop() {
    return sources.map((id) => document.getElementById(id)).find((b) => b && !b.hidden);
  }

  function lastActivity() {
    const log = document.getElementById('veyraActivity');
    const item = log && log.lastElementChild;
    return item ? item.textContent.trim() : '';
  }

  function moveGlove() {
    const vp = document.getElementById('viewport') || document.body;
    const r = vp.getBoundingClientRect();
    const x = r.left + 40 + Math.random() * Math.max(40, r.width - 120);
    const y = r.top + 40 + Math.random() * Math.max(40, r.height - 120);
    glove.style.transform = `translate(${x}px,${y}px)`;
    setTimeout(() => { glove.classList.add('click'); setTimeout(() => glove.classList.remove('click'), 140); }, 720);
  }

  function sync() {
    const now = Boolean(activeStop());
    if (now) say(lastActivity() || 'Veyra is working…');
    if (now === running) return;
    running = now;
    bar.classList.toggle('busy', now);
    stopBtn.hidden = !now;
    glove.classList.toggle('on', now);
    if (now) {
      bar.classList.add('on');
      moveGlove();
      wander = setInterval(moveGlove, 1800);
    } else {
      clearInterval(wander);
      say('Veyra is ready');
    }
  }

  new MutationObserver(sync).observe(document.body, {
    subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'],
  });

  /* ---- screen capture ---- */
  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  async function grab() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      throw new Error('Screen capture is not supported in this browser.');
    }
    return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
  }

  async function screenshot() {
    let stream;
    try {
      stream = await grab();
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 250));
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob((b) => { save(b, `northd-shot-${stamp()}.png`); toast('Screenshot saved.', 'done'); }, 'image/png');
    } catch (e) {
      if (e.name !== 'NotAllowedError') toast('Screenshot failed: ' + e.message, 'warn');
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    }
  }

  async function record(seconds = 3) {
    let stream;
    try {
      stream = await grab();
      const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
      if (!type) throw new Error('Recording is not supported in this browser.');
      const rec = new MediaRecorder(stream, { mimeType: type });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => { rec.onstop = r; });
      rec.start();
      for (let s = seconds; s > 0; s--) { say(`Recording… ${s}`); await new Promise((r) => setTimeout(r, 1000)); }
      rec.stop();
      await done;
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      save(new Blob(chunks, { type }), `northd-clip-${stamp()}.${ext}`);
      toast(`${seconds}-second clip saved.`, 'done');
    } catch (e) {
      if (e.name !== 'NotAllowedError') toast('Recording failed: ' + e.message, 'warn');
    } finally {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      sync();
      if (!running) say('Veyra is ready');
    }
  }

  /* ---- controls ---- */
  bar.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'shot') screenshot();
    if (a === 'rec') record(3);
    if (a === 'stop') { const s = activeStop(); if (s) s.click(); }
    if (a === 'hide') bar.classList.remove('on');
  });

  document.addEventListener('keydown', (e) => {
    if (!e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'v') { bar.classList.toggle('on'); e.preventDefault(); }
    if (k === 's') { screenshot(); e.preventDefault(); }
    if (k === 'r') { record(3); e.preventDefault(); }
    if (k === 'escape') { const s = activeStop(); if (s) s.click(); }
  });

  window.VeyraLive = { screenshot, record, show: () => bar.classList.add('on') };
  sync();
})();
