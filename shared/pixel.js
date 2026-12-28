/* Shared Pixel Arts helpers: model catalog, API client, storage, markdown, UI. */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  function md(source) {
    const safe = esc(source || '');
    const codeBlocks = [];
    const withFences = safe.replace(/```([\s\S]*?)```/g, (_, code) => {
      codeBlocks.push(`<pre><code>${code.trimEnd()}</code></pre>`);
      return `\n@@PA_CODE_${codeBlocks.length - 1}@@\n`;
    });
    let html = withFences
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\\n/g, '\n')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/^### (.+)$/gm, '<h3>$1</h3>')
      .replace(/^## (.+)$/gm, '<h2>$1</h2>')
      .replace(/^# (.+)$/gm, '<h1>$1</h1>')
      .replace(/^> (.+)$/gm, '<blockquote>$1</blockquote>')
      .replace(/\n{2,}/g, '</p><p>')
      .replace(/\n/g, '<br>');
    html = html.replace(/@@PA_CODE_(\d+)@@/g, (_, i) => codeBlocks[Number(i)] || '');
    if (!/<(p|h[1-3]|ul|ol|pre|blockquote|div)/.test(html)) html = `<p>${html}</p>`;
    return html;
  }

  const MODELS = [
    {
      id: 'agpt-chat', name: 'AGPT Chat', short: 'AGPT Chat', family: 'AGPT', provider: 'Pixel Arts',
      providerId: 'agpt', upstream: 'agpt-chat', kind: 'internal', deployed: false,
      capabilities: ['chat', 'write', 'research'],
      description: 'General conversations, explanations, brainstorming and everyday assistance.',
    },
    {
      id: 'agpt-reason', name: 'AGPT Reason', short: 'AGPT Reason', family: 'AGPT', provider: 'Pixel Arts',
      providerId: 'agpt', upstream: 'agpt-reason', kind: 'internal', deployed: false,
      capabilities: ['reasoning', 'research', 'analysis'],
      description: 'Extended reasoning for complex problems and multi-step analysis.',
    },
    {
      id: 'agpt-code', name: 'AGPT Code', short: 'AGPT Code', family: 'AGPT', provider: 'Pixel Arts',
      providerId: 'agpt', upstream: 'agpt-code', kind: 'internal', deployed: false,
      capabilities: ['code', 'debug', 'refactor'],
      description: 'Programming, debugging, refactoring and code review.',
    },
    {
      id: 'agpt-vision', name: 'AGPT Vision', short: 'AGPT Vision', family: 'AGPT', provider: 'Pixel Arts',
      providerId: 'agpt', upstream: 'agpt-vision', kind: 'internal', deployed: false,
      capabilities: ['vision', 'image-reading'],
      description: 'Image and visual understanding.',
    },
    {
      id: 'agpt-voice', name: 'AGPT Voice', short: 'AGPT Voice', family: 'AGPT', provider: 'Pixel Arts',
      providerId: 'agpt', upstream: 'agpt-voice', kind: 'internal', deployed: false,
      capabilities: ['voice', 'speech'],
      description: 'Voice-first conversations and speech processing.',
    },
    {
      id: 'pollinations-free', name: 'Free (Pollinations)', short: 'Free', family: 'External', provider: 'Free',
      providerId: 'pollinations', upstream: 'openai', kind: 'external',
      capabilities: ['chat', 'write', 'code', 'research'],
      description: 'Free no-key model via Pollinations. Rate-limited (1 reply/45s) and capped near 16k prompt chars.',
    },
    {
      id: 'openai-gpt-4-1-mini', name: 'GPT-4.1 mini', short: 'GPT-4.1 mini', family: 'External', provider: 'OpenAI',
      providerId: 'openai', upstream: 'gpt-4.1-mini', kind: 'external',
      capabilities: ['chat', 'write', 'code', 'research'],
      description: 'Fast everyday assistant through a connected OpenAI-compatible endpoint.',
    },
    {
      id: 'openai-gpt-4-1', name: 'GPT-4.1', short: 'GPT-4.1', family: 'External', provider: 'OpenAI',
      providerId: 'openai', upstream: 'gpt-4.1', kind: 'external',
      capabilities: ['chat', 'write', 'code', 'research', 'reasoning'],
      description: 'Stronger OpenAI model for detailed work and reasoning.',
    },
    {
      id: 'anthropic-sonnet-4-5', name: 'Claude Sonnet 4.5', short: 'Sonnet 4.5', family: 'External', provider: 'Anthropic',
      providerId: 'anthropic', upstream: 'claude-sonnet-4-5', kind: 'external',
      capabilities: ['chat', 'write', 'code', 'research', 'reasoning'],
      description: 'Long-context assistant through Anthropic\u2019s API.',
    },
    {
      id: 'google-gemini-2-5-pro', name: 'Gemini 2.5 Pro', short: 'Gemini Pro', family: 'External', provider: 'Google',
      providerId: 'google', upstream: 'gemini-2.5-pro', kind: 'external',
      capabilities: ['chat', 'write', 'code', 'research', 'reasoning', 'vision'],
      description: 'Multimodal research and reasoning through Google AI Studio.',
    },
  ];

  const modelById = (id) => MODELS.find((m) => m.id === id) || null;

  let apiBase = '';
  try { apiBase = localStorage.getItem('pixel.apiBase') || ''; } catch { apiBase = ''; }

  async function request(path, options = {}) {
    const url = `${apiBase}${path}`;
    const res = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      err.payload = data;
      throw err;
    }
    return data;
  }

  async function chat({ messages, model, signal } = {}) {
    const modelId = typeof model === 'string' ? model : model?.id;
    const meta = modelById(modelId);
    if (!meta) throw new Error('Unknown model selected.');
    if (meta.kind === 'internal') {
      throw Object.assign(new Error('AGPT is Pixel Arts\u2019 own model family and is not deployed in this build. Choose a connected external model or deploy AGPT first.'), {
        code: 'internal_not_deployed',
      });
    }
    return request('/api/chat', {
      method: 'POST',
      signal,
      body: JSON.stringify({
        messages,
        model: meta.id,
        provider: meta.providerId,
        upstreamModel: meta.upstream,
      }),
    }).then((data) => data.content);
  }

  async function fetchPage(url, signal) {
    return request('/api/fetch', { method: 'POST', signal, body: JSON.stringify({ url }) });
  }

  async function search(query, signal) {
    return request('/api/search', { method: 'POST', signal, body: JSON.stringify({ query }) });
  }

  let statusCache = { at: 0, data: null };
  async function status(force = false) {
    if (!force && statusCache.data && Date.now() - statusCache.at < 15000) return statusCache.data;
    const data = await request('/api/status', { method: 'GET' });
    statusCache = { at: Date.now(), data };
    return data;
  }

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode or full */ }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    },
  };

  function timeAgo(ts) {
    const diff = Math.max(0, Date.now() - Number(ts || 0));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  }

  function formatTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function toast(message, type = '') {
    let box = $('#toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toast';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`.trim();
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity .2s ease';
      setTimeout(() => el.remove(), 220);
    }, 4200);
  }

  function showModal({ title, body, foot = '', wide = false, onMount } = {}) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop open';
    backdrop.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div><h2 style="font-size:17px">${esc(title)}</h2></div>
          <button class="icon-btn" data-close aria-label="Close">✕</button>
        </div>
        <div class="modal-body">${body}</div>
        ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
      </div>`;
    document.body.appendChild(backdrop);
    const close = () => backdrop.remove();
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelector('[data-close]')?.addEventListener('click', close);
    document.addEventListener('keydown', function onKey(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); }
    });
    if (onMount) onMount(backdrop);
    return backdrop;
  }

  function closeModal() {
    $$('.modal-backdrop.open').forEach((el) => el.remove());
  }

  function confirmDialog({ title, body, confirmLabel = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      const backdrop = showModal({
        title,
        body: `<p class="muted small" style="line-height:1.6">${body}</p>`,
        foot: `<button class="btn" data-cancel>Cancel</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmLabel)}</button>`,
      });
      const done = (val) => { backdrop.remove(); resolve(val); };
      backdrop.querySelector('[data-cancel]').addEventListener('click', () => done(false));
      backdrop.querySelector('[data-ok]').addEventListener('click', () => done(true));
    });
  }

  function debounce(fn, wait = 200) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
  }

  function download(filename, content, type = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  window.Pixel = {
    $, $$, uid, esc, md, MODELS, modelById,
    chat, fetchPage, search, status,
    store, timeAgo, formatTime, toast, showModal, closeModal, confirmDialog, debounce, download,
  };
})();