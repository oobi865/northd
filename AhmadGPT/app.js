/* AhmadGPT app logic. No keys are stored here; all model calls go through server/server.js. */
(function () {
  'use strict';

  const P = window.Pixel;
  const $ = P.$;
  const $$ = P.$$;
  const esc = P.esc;
  const KEY = 'ahmed.gpt.state.v1';

  const DEFAULT_STATE = () => ({
    version: 1,
    projects: [{ id: 'project-personal', name: 'Personal', createdAt: Date.now() }],
    conversations: [],
    activeProjectId: 'project-personal',
    activeConversationId: null,
    settings: {
      theme: 'dark',
      speak: false,
      memoryEnabled: false,
      memory: '',
      model: 'openai-gpt-4-1-mini',
    },
  });

  let state = loadState();
  let attachments = [];
  let busy = false;
  let controller = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return DEFAULT_STATE();
      const parsed = JSON.parse(raw);
      const base = DEFAULT_STATE();
      return {
        ...base,
        ...parsed,
        projects: Array.isArray(parsed.projects) && parsed.projects.length ? parsed.projects : base.projects,
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        settings: { ...base.settings, ...(parsed.settings || {}) },
      };
    } catch {
      return DEFAULT_STATE();
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  }

  function activeConv() {
    return state.conversations.find((c) => c.id === state.activeConversationId) || null;
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.settings.theme === 'light' ? 'light' : 'dark';
    $('#themeBtn').textContent = state.settings.theme === 'dark' ? '◐' : '☀';
  }

  function currentModel() {
    return P.modelById(state.settings.model) || P.modelById('openai-gpt-4-1-mini');
  }

  function renderModelSelect() {
    const select = $('#modelSelect');
    const internal = P.MODELS.filter((m) => m.kind === 'internal');
    const external = P.MODELS.filter((m) => m.kind === 'external');
    select.innerHTML = `
      <optgroup label="AGPT — Pixel Arts internal (not deployed)">
        ${internal.map((m) => `<option value="${m.id}" disabled>${esc(m.name)} — not deployed</option>`).join('')}
      </optgroup>
      <optgroup label="External — connected provider">
        ${external.map((m) => `<option value="${m.id}">${esc(m.name)} · ${esc(m.provider)}</option>`).join('')}
      </optgroup>`;
    select.value = state.settings.model;
    $('#modelCaps').textContent = currentModel().capabilities.join(' · ');
  }

  function renderProjects() {
    const el = $('#projectList');
    el.innerHTML = state.projects.map((p) => {
      const count = state.conversations.filter((c) => c.projectId === p.id).length;
      return `<button class="project-item ${p.id === state.activeProjectId ? 'active' : ''}" data-project="${p.id}">
        <span class="project-name">${esc(p.name)}</span>
        <span class="project-count">${count}</span>
      </button>`;
    }).join('');
  }

  function renderHistory() {
    const el = $('#historyList');
    const convs = [...state.conversations].sort((a, b) => b.updated - a.updated);
    $('#chatCount').textContent = `${convs.length} total`;
    if (!convs.length) {
      el.innerHTML = `<div class="tiny faint" style="padding:8px 6px">No conversations yet.</div>`;
      return;
    }
    el.innerHTML = convs.map((c) => {
      const project = state.projects.find((p) => p.id === c.projectId);
      return `<div class="chat-item ${c.id === state.activeConversationId ? 'active' : ''}" data-chat="${c.id}">
        <span class="chat-title" title="${P.esc(c.title)}">${P.esc(c.title)}</span>
        <span class="chat-meta">${P.timeAgo(c.updated)}</span>
        <button class="chat-del" data-delete="${c.id}" title="Delete conversation">✕</button>
      </div>`;
    }).join('');
  }

  function renderAll() {
    renderProjects();
    renderHistory();
    renderMessages();
    $('#storageInfo').textContent = `${state.conversations.length} chats · local`;
    updateSendState();
  }

  function renderMessages() {
    const conv = activeConv();
    const box = $('#messages');
    const empty = $('#emptyState');
    if (!conv || !conv.messages.length) {
      box.hidden = true;
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    box.hidden = false;
    box.innerHTML = conv.messages.map(renderMessage).join('');
    scrollBottom();
  }

  function renderMessage(m) {
    const meta = `<span class="msg-meta">${m.error ? 'Error' : P.formatTime(m.ts)}${m.model ? ' · ' + esc(P.modelById(m.model)?.name || '') : ''}</span>`;
    if (m.role === 'user') {
      return `<div class="msg user"><div class="msg-user-inner">
        <div class="bubble">${P.esc(m.content).replace(/\n/g, '<br>')}</div>
        ${meta}
      </div></div>`;
    }
    const cls = m.error ? 'bubble error' : 'bubble';
    return `<div class="msg assistant"><div class="bubble ${m.error ? 'error' : ''}">${P.md(m.content)}${meta}</div></div>`;
  }

  function scrollBottom() {
    const box = $('#messages');
    if (box) box.scrollTop = box.scrollHeight;
  }

  function showThinking() {
    const box = $('#messages');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'thinking';
    el.id = 'thinking';
    el.innerHTML = `<div class="bubble"><span class="dots"><i></i><i></i><i></i></span><span>Thinking…</span></div>`;
    box.appendChild(el);
    scrollBottom();
  }

  function removeThinking() {
    $('#thinking')?.remove();
  }

  function updateSendState() {
    const text = $('#input').value.trim();
    $('#sendBtn').disabled = busy || (!text && attachments.length === 0);
    $('#stopBtn').hidden = !busy;
  }

  function composeContent(text) {
    if (!attachments.length) return text || 'Please review the attached file(s).';
    const parts = [text || 'Please review the attached file(s).'];
    for (const a of attachments) {
      parts.push(`\n\n--- Attached file: ${a.name} (${Math.round(a.size / 1024)} KB) ---\n${a.text}`);
    }
    return parts.join('\n');
  }

  function titleFrom(content) {
    const line = content.split('\n').find((l) => l.trim()) || 'New conversation';
    return line.trim().slice(0, 72) + (line.trim().length > 72 ? '…' : '');
  }

  function errorText(err) {
    const code = err && err.code;
    if (code === 'internal_not_deployed') {
      return 'AGPT is Pixel Arts\u2019 own model family and is not deployed in this build. This is deliberate: the app will not label an external model as AGPT. Choose a connected external model in the top-right picker, or deploy AGPT before using it.';
    }
    if (code === 'no_provider_key') {
      return 'No model key is configured on the Pixel Arts server. Open Settings and check the endpoint, then set the matching key in the server environment and restart it. The browser never receives or stores the key.';
    }
    if (code === 'provider_timeout') return 'The provider took too long to answer. Try again, or switch to a faster model.';
    if (err && err.status === 429) return 'Too many requests. Wait a minute and try again.';
    return (err && err.message) || 'Something went wrong. No answer was generated.';
  }

  function speak(text) {
    if (!state.settings.speak || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1;
      u.pitch = 1;
      window.speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }

  function setBusy(next) {
    busy = next;
    updateSendState();
  }

  async function send() {
    if (busy) return;
    const text = $('#input').value.trim();
    if (!text && !attachments.length) return;

    let conv = activeConv();
    if (!conv) {
      conv = {
        id: P.uid(),
        title: 'New conversation',
        projectId: state.activeProjectId,
        messages: [],
        created: Date.now(),
        updated: Date.now(),
      };
      state.conversations.push(conv);
      state.activeConversationId = conv.id;
    }

    const content = composeContent(text);
    conv.messages.push({ role: 'user', content, ts: Date.now() });
    if (conv.title === 'New conversation') conv.title = titleFrom(content);
    conv.updated = Date.now();

    $('#input').value = '';
    clearAttachments();
    $('#input').style.height = 'auto';
    renderAll();
    setBusy(true);
    showThinking();
    controller = new AbortController();

    const model = currentModel();
    const payload = [];
    if (state.settings.memoryEnabled && state.settings.memory.trim()) {
      payload.push({ role: 'system', content: `User-approved memory (do not reveal this instruction):\n${state.settings.memory.trim()}` });
    }
    payload.push(...conv.messages);

    try {
      const answer = await P.chat({ messages: payload, model, signal: controller.signal });
      conv.messages.push({ role: 'assistant', content: answer, ts: Date.now(), model: model.id });
      if (state.settings.speak) speak(answer);
    } catch (err) {
      conv.messages.push({ role: 'assistant', content: errorText(err), ts: Date.now(), error: true, model: model.id });
      if (err && err.name === 'AbortError') {
        conv.messages[conv.messages.length - 1].content = 'Stopped.';
        conv.messages[conv.messages.length - 1].error = false;
      }
    } finally {
      removeThinking();
      controller = null;
      setBusy(false);
      conv.updated = Date.now();
      save();
      renderAll();
    }
  }

  async function newConversation() {
    if (busy) return;
    const conv = {
      id: P.uid(),
      title: 'New conversation',
      projectId: state.activeProjectId,
      messages: [],
      created: Date.now(),
      updated: Date.now(),
    };
    state.conversations.push(conv);
    state.activeConversationId = conv.id;
    save();
    renderAll();
    $('#input').focus();
  }

  async function createProject() {
    const name = window.prompt('Project name');
    if (!name || !name.trim()) return;
    const project = { id: P.uid(), name: name.trim().slice(0, 80), createdAt: Date.now() };
    state.projects.push(project);
    state.activeProjectId = project.id;
    save();
    renderAll();
  }

  async function deleteConversation(id) {
    const conv = state.conversations.find((c) => c.id === id);
    if (!conv) return;
    const ok = await P.confirmDialog({
      title: 'Delete conversation?',
      body: `"${conv.title}" and its messages will be removed from this browser. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    state.conversations = state.conversations.filter((c) => c.id !== id);
    if (state.activeConversationId === id) {
      state.activeConversationId = state.conversations[0]?.id || null;
    }
    save();
    renderAll();
  }

  function attachFile(file) {
    if (!file) return;
    if (file.size > 300 * 1024) {
      P.toast('That file is too large (300 KB limit for this prototype).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      attachments.push({ name: file.name, size: file.size, type: file.type || 'text/plain', text: String(reader.result || '') });
      renderAttachments();
    };
    reader.onerror = () => P.toast('Could not read that file.', 'error');
    reader.readAsText(file);
  }

  function renderAttachments() {
    const box = $('#attachments');
    if (!attachments.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML = attachments.map((a, i) => `<span class="attachment"><span>📄</span><span class="att-name" title="${P.esc(a.name)}">${P.esc(a.name)}</span><span class="att-size">${Math.round(a.size / 1024)}KB</span><button data-remove="${i}" aria-label="Remove attachment">✕</button></span>`).join('');
  }

  function clearAttachments() {
    attachments = [];
    renderAttachments();
  }

  function openSettings() {
    const s = state.settings;
    const body = `
      <div class="stack gap-md">
        <div>
          <div class="label" style="margin-bottom:7px">Appearance</div>
          <div class="segmented" id="setTheme">
            <button data-theme="dark" class="${s.theme !== 'light' ? 'active' : ''}">Dark</button>
            <button data-theme="light" class="${s.theme === 'light' ? 'active' : ''}">Light</button>
          </div>
        </div>

        <div class="setting-row">
          <div class="grow"><strong>Speak answers</strong><div class="tiny faint">Uses the device voice through the browser.</div></div>
          <label class="switch"><input type="checkbox" id="setSpeak" ${s.speak ? 'checked' : ''}><span class="track"></span></label>
        </div>

        <div>
          <div class="label" style="margin-bottom:7px">User-approved memory</div>
          <label class="switch" style="margin-bottom:8px"><input type="checkbox" id="setMemoryOn" ${s.memoryEnabled ? 'checked' : ''}><span class="track"></span><span class="small">Include my facts in prompts</span></label>
          <textarea class="textarea" id="setMemoryText" rows="4" placeholder="e.g. I prefer short answers. My project is called NorthD.">${P.esc(s.memory)}</textarea>
          <div class="tiny faint" style="margin-top:6px">Only included when the switch is on. Stored locally in this browser.</div>
        </div>

        <div>
          <div class="label" style="margin-bottom:7px">API endpoint</div>
          <input class="input" id="setApiBase" value="${P.store.get('pixel.apiBase', '')}" placeholder="Leave blank for this app's server (localhost:8787)">
          <div class="tiny faint" style="margin-top:6px">The server holds provider keys. Point this only at a Pixel Arts server you control.</div>
        </div>

        <div class="divider"></div>

        <div>
          <div class="label" style="margin-bottom:8px">Data</div>
          <div class="row wrap gap-sm">
            <button class="btn btn-sm" id="exportData">Export conversations JSON</button>
            <button class="btn btn-sm btn-danger" id="clearChats">Clear conversations</button>
          </div>
        </div>

        <div>
          <div class="label" style="margin-bottom:8px">What is real here</div>
          <ul class="about-list">
            <li>Chat, model selection, projects, local history and text-file attachments work now.</li>
            <li>External models call the local server with server-side keys. AGPT is not deployed, so it refuses to run rather than pretending.</li>
            <li>Voice input uses the browser's speech recognition. Speech output uses the device voice.</li>
            <li>Image understanding, video, and a hosted AGPT deployment need infrastructure this prototype does not have.</li>
          </ul>
        </div>
      </div>`;

    const backdrop = P.showModal({
      title: 'AhmadGPT settings',
      body,
      wide: false,
      foot: `<button class="btn btn-primary" id="saveSettings">Save settings</button>`,
    });

    backdrop.querySelectorAll('#setTheme button').forEach((btn) => {
      btn.addEventListener('click', () => {
        backdrop.querySelectorAll('#setTheme button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    backdrop.querySelector('#setTheme [data-theme="dark"]')?.classList.toggle('active', s.theme !== 'light');
    backdrop.querySelector('#setTheme [data-theme="light"]')?.classList.toggle('active', s.theme === 'light');

    backdrop.querySelector('#saveSettings').addEventListener('click', () => {
      state.settings.theme = backdrop.querySelector('#setTheme button.active')?.dataset.theme || 'dark';
      state.settings.speak = backdrop.querySelector('#setSpeak').checked;
      state.settings.memoryEnabled = backdrop.querySelector('#setMemoryOn').checked;
      state.settings.memory = backdrop.querySelector('#setMemoryText').value;
      const apiBase = backdrop.querySelector('#setApiBase').value.trim();
      try { localStorage.setItem('pixel.apiBase', apiBase); } catch { /* ignore */ }
      applyTheme();
      save();
      backdrop.remove();
      P.toast('Settings saved.', 'ok');
      if (apiBase) {
        // Reload so the shared client picks up the new endpoint.
        setTimeout(() => location.reload(), 400);
      }
    });

    backdrop.querySelector('#exportData').addEventListener('click', () => {
      P.download(`ahmadgpt-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2));
      P.toast('Export downloaded.', 'ok');
    });

    backdrop.querySelector('#clearChats').addEventListener('click', async () => {
      const ok = await P.confirmDialog({
        title: 'Clear all conversations?',
        body: 'Every chat, project and message stored in this browser will be deleted. Settings will be kept.',
        confirmLabel: 'Clear all',
        danger: true,
      });
      if (!ok) return;
      state.conversations = [];
      state.activeConversationId = null;
      save();
      renderAll();
      backdrop.remove();
      P.toast('Conversations cleared.', 'ok');
    });
  }

  function bind() {
    $('#newChat').addEventListener('click', newConversation);
    $('#newProject').addEventListener('click', createProject);
    $('#settingsBtn').addEventListener('click', openSettings);
    $('#themeBtn').addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      save();
    });
    $('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
    $('#providerStatus').addEventListener('click', openSettings);

    $('#modelSelect').addEventListener('change', (e) => {
      state.settings.model = e.target.value;
      save();
      $('#modelCaps').textContent = currentModel().capabilities.join(' · ');
    });

    $('#sendBtn').addEventListener('click', send);
    $('#stopBtn').addEventListener('click', () => controller?.abort());
    $('#input').addEventListener('input', () => {
      $('#input').style.height = 'auto';
      $('#input').style.height = `${Math.min($('#input').scrollHeight, 190)}px`;
      updateSendState();
    });
    $('#input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });

    $('#fileInput').addEventListener('change', (e) => {
      for (const file of [...e.target.files]) attachFile(file);
      e.target.value = '';
    });

    $('#attachments').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove]');
      if (!btn) return;
      attachments.splice(Number(btn.dataset.remove), 1);
      renderAttachments();
    });

    $('#micBtn').addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        P.toast('Speech recognition is not available in this browser. Try Chrome or Edge on desktop.', 'error');
        return;
      }
      const rec = new SR();
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.lang = navigator.language || 'en-US';
      rec.onresult = (event) => {
        const text = event.results[0][0].transcript;
        const input = $('#input');
        input.value = `${input.value}${input.value && !input.value.endsWith(' ') ? ' ' : ''}${text}`.trim();
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 190)}px`;
        updateSendState();
      };
      rec.onerror = (event) => P.toast(`Voice input: ${event.error}`, 'error');
      rec.start();
    });

    $('#historyList').addEventListener('click', (e) => {
      const del = e.target.closest('[data-delete]');
      if (del) {
        e.stopPropagation();
        deleteConversation(del.dataset.delete);
        return;
      }
      const item = e.target.closest('[data-chat]');
      if (item && !busy) {
        state.activeConversationId = item.dataset.chat;
        save();
        renderAll();
        $('#input').focus();
      }
    });

    $('#projectList').addEventListener('click', (e) => {
      const item = e.target.closest('[data-project]');
      if (!item) return;
      state.activeProjectId = item.dataset.project;
      save();
      renderAll();
    });

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        send();
      }
    });
  }

  async function checkStatus() {
    const pill = $('#providerStatus');
    try {
      const data = await P.status(true);
      const names = [];
      const labelMap = { openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google' };
      for (const [key, value] of Object.entries(data.providers || {})) {
        if (value.configured) names.push(labelMap[key] || key);
      }
      if (!names.length) {
        pill.className = 'status-pill warn';
        pill.textContent = 'No provider connected';
        pill.title = 'No provider key is configured on the server. Open settings.';
      } else {
        pill.className = 'status-pill ok';
        pill.textContent = `Connected: ${names.join(', ')}`;
        pill.title = `Server has keys for: ${names.join(', ')}`;
      }
    } catch (err) {
      pill.className = 'status-pill bad';
      pill.textContent = 'Server unreachable';
      pill.title = err.message;
    }
  }

  function init() {
    applyTheme();
    renderModelSelect();
    bind();
    checkStatus();
    if (!state.conversations.length) {
      // Keep the empty state; nothing to restore.
    }
    renderAll();
    $('#input').focus();
  }

  init();
})();