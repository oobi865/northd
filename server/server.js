#!/usr/bin/env node
/**
 * Pixel Arts local API proxy.
 *
 * Runs the two prototype apps and keeps provider keys server-side.
 *
 *   PORT=8787 node server.js
 *
 * Optional env:
 *   OPENAI_API_KEY, OPENAI_BASE_URL (default https://api.openai.com/v1), OPENAI_MODEL
 *   ANTHROPIC_API_KEY, ANTHROPIC_MODEL
 *   GEMINI_API_KEY, GEMINI_MODEL
 *
 * AGPT is Pixel Arts' own model family. It is not deployed in this build, so the
 * API refuses AGPT model IDs instead of presenting an external model as AGPT.
 */
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execSync, execFileSync } = require('node:child_process');
const { randomUUID, timingSafeEqual } = require('node:crypto');
const PollCore = require('./poll-core');
const AuthCore = require('./auth-core');
const CallCore = require('./call-core');
const CloudCore = require('./cloud-core');
const MailCore = require('./mail-core');
const AgentCore = require('./agent-core');
const RoutineCore = require('./routine-core');
const SkillCore = require('./skill-core');
const ApprovalCore = require('./approval-core');
const ROOT = path.resolve(__dirname, '..');
const ARTIFACTS = path.join(ROOT, 'NorthD', 'Apple', 'dist');
const DATA_DIR = process.env.NORTHD_DATA_DIR || path.join(__dirname, 'data');
const PORT = Number(process.env.PORT || 8787);
const MAX_BODY = 1024 * 1024;
const FETCH_BYTES = 400 * 1024;
const FETCH_TIMEOUT = 12000;

  // Load local .env (gitignored) so provider keys stay out of the repo/command line.
  try {
    const envPath = path.join(ROOT, '.env');
    if (fs.existsSync(envPath)) {
      for (const raw of fs.readFileSync(envPath, 'utf8').split('\n')) {
        const line = raw.replace(/\r$/, '');
        const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
        if (!m) continue;
        let val = m[2].trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
        if (process.env[m[1]] === undefined) process.env[m[1]] = val;
      }
    }
  } catch (e) {}

const PROVIDERS = {
  pollinations: {
    key: process.env.POLLINATIONS_API_KEY || '',
    optionalKey: true,
    endpoint: (process.env.POLLINATIONS_ENDPOINT || 'https://text.pollinations.ai/openai').replace(/\/+$/, ''),
    model: process.env.POLLINATIONS_MODEL || 'openai',
  },
  openai: {
    key: process.env.OPENAI_API_KEY || '',
    base: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
  },
  anthropic: {
    key: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
  },
  google: {
    key: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-pro',
  },
};

const AGPT_IDS = new Set([
  'agpt-chat', 'agpt-reason', 'agpt-code', 'agpt-vision', 'agpt-voice',
]);

const rateBuckets = new Map();

function rateLimit(req, limit, scope = '') {
  const ip = (scope ? `${scope}:` : '') + (req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { count: 0, reset: now + 60000 };
  if (now > bucket.reset) {
    bucket.count = 0;
    bucket.reset = now + 60000;
  }
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  return bucket.count <= limit;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function cleanMessages(messages) {
  if (!Array.isArray(messages)) return null;
  const out = [];
  for (const m of messages) {
    if (!m || (m.role !== 'system' && m.role !== 'user' && m.role !== 'assistant')) continue;
    if (typeof m.content !== 'string') continue;
    out.push({ role: m.role, content: m.content.slice(0, 120000) });
  }
  return out.length ? out : null;
}

async function callOpenAI(provider, messages, upstreamModel, signal) {
  const endpoint = provider.endpoint || `${provider.base}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (provider.key) headers.Authorization = `Bearer ${provider.key}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    signal,
    headers,
    body: JSON.stringify({
      model: upstreamModel,
      messages,
      temperature: 0.7,
      max_tokens: 4000,
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Provider error ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Unexpected provider response shape');
  return content;
}

async function callAnthropic(provider, messages, upstreamModel, signal) {
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const rest = messages.filter((m) => m.role !== 'system');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'x-api-key': provider.key,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: upstreamModel,
      max_tokens: 4000,
      system,
      messages: rest,
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Provider error ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  const content = data?.content?.find((p) => p.type === 'text')?.text;
  if (typeof content !== 'string') throw new Error('Unexpected provider response shape');
  return content;
}

async function callGoogle(provider, messages, upstreamModel, signal) {
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const rest = messages.filter((m) => m.role !== 'system').map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(upstreamModel)}:generateContent?key=${encodeURIComponent(provider.key)}`;
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: rest,
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Provider error ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  const content = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
  if (typeof content !== 'string') throw new Error('Unexpected provider response shape');
  return content;
}

async function handleChat(req, res) {
  if (!rateLimit(req, 60)) return sendJson(res, 429, { error: 'Rate limit exceeded. Try again in a minute.' });

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const messages = cleanMessages(body.messages);
  if (!messages) return sendJson(res, 400, { error: 'messages must be a non-empty array' });
  // Optional agent id: prepend the agent's identity, soul, memory and saved skills.
  let chatMessages = messages;
  const chatAgent = typeof body.agent === 'string' ? body.agent.trim() : '';
  if (chatAgent && AgentCore.validId(chatAgent)) {
    const agentBlock = veyoraSystemPromptFor(chatAgent);
    if (agentBlock) chatMessages = [{ role: 'system', content: agentBlock }].concat(messages);
  }

  const modelId = String(body.model || '');
  if (AGPT_IDS.has(modelId)) {
    return sendJson(res, 501, {
      error: 'AGPT is Pixel Arts\u2019 own model family and is not deployed in this build. Connect a supported external provider or deploy AGPT before using it.',
      code: 'internal_not_deployed',
    });
  }

  const providerId = String(body.provider || '');
  const provider = PROVIDERS[providerId];
  if (!provider) return sendJson(res, 400, { error: `Unknown provider: ${providerId}` });
  if (!provider.key && !provider.optionalKey) {
    return sendJson(res, 503, {
      error: `No ${providerId} API key is configured on the server. Set the matching environment variable and restart the server; keys are never sent from the browser.`,
      code: 'no_provider_key',
      provider: providerId,
    });
  }

  const upstreamModel = String(body.upstreamModel || provider.model || '');
  if (!upstreamModel) return sendJson(res, 400, { error: 'Missing upstream model' });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  try {
    const content = await (providerId === 'openai' || providerId === 'pollinations'
      ? callOpenAI(provider, chatMessages, upstreamModel, controller.signal)
      : providerId === 'anthropic'
        ? callAnthropic(provider, chatMessages, upstreamModel, controller.signal)
        : callGoogle(provider, chatMessages, upstreamModel, controller.signal));
    clearTimeout(timeout);
    return sendJson(res, 200, { content, model: upstreamModel, provider: providerId });
  } catch (err) {
    clearTimeout(timeout);
    const aborted = err.name === 'AbortError';
    return sendJson(res, aborted ? 504 : 502, {
      error: aborted ? 'The provider request timed out.' : err.message.slice(0, 800),
      code: aborted ? 'provider_timeout' : 'provider_error',
    });
  }
}

function extractText(html) {
  const noScripts = html.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const title = noScripts.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
  const text = noScripts
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title: title.slice(0, 300), text: text.slice(0, 60000) };
}

async function handleFetch(req, res) {
  if (!rateLimit(req, 30)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  let target;
  try {
    target = new URL(String(body.url || ''));
  } catch {
    return sendJson(res, 400, { error: 'A valid http(s) URL is required.' });
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return sendJson(res, 400, { error: 'Only http(s) URLs are supported.' });
  }
  // Keep this prototype away from local network services.
  if (isPrivateHost(target.hostname)) {
    return sendJson(res, 400, { error: 'Local and private-network addresses are blocked.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const upstream = await safeFetch(target, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PixelArtsNorthD/1.0 prototype',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
    });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    const slice = buffer.subarray(0, FETCH_BYTES);
    const type = upstream.headers.get('content-type') || '';
    const html = type.includes('text') ? slice.toString('utf8') : slice.toString('utf8');
    const { title, text } = extractText(html);
    clearTimeout(timeout);
    return sendJson(res, 200, {
      url: target.href,
      finalUrl: upstream.url || target.href,
      title,
      text,
      truncated: buffer.length > FETCH_BYTES,
    });
  } catch (err) {
    clearTimeout(timeout);
    const aborted = err.name === 'AbortError';
    const status = err.status || (aborted ? 504 : 502);
    return sendJson(res, status, {
      error: err.status ? err.message : (aborted ? 'Fetch timed out.' : `Could not read page: ${err.message.slice(0, 300)}`),
    });
  }
}


function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '0.0.0.0' || h === '::1' || h === '::' || h === '169.254.169.254') return true;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = +v4[1], b = +v4[2];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('ff') || h.startsWith('::')) return true;
  return false;
}

// Fetch a public http(s) URL and follow redirects manually, re-checking every
// hop so a public URL cannot bounce the server into a private or link-local
// address. Throws an Error with `status`/`code` on validation failures.
async function safeFetch(target, { signal, headers = {}, maxRedirects = 5 } = {}) {
  let current = target instanceof URL ? target : new URL(String(target || ''));
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (current.protocol !== 'http:' && current.protocol !== 'https:') {
      throw Object.assign(new Error('Only http(s) URLs are supported.'), { status: 400, code: 'bad_protocol' });
    }
    if (isPrivateHost(current.hostname)) {
      throw Object.assign(new Error('Local and private-network addresses are blocked.'), { status: 400, code: 'private_host' });
    }
    const upstream = await fetch(current, { signal, headers, redirect: 'manual' });
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get('location');
      if (!location) return upstream;
      if (hop === maxRedirects) throw Object.assign(new Error('Too many redirects.'), { status: 502, code: 'too_many_redirects' });
      let next;
      try { next = new URL(location, current); } catch {
        throw Object.assign(new Error('Invalid redirect target.'), { status: 502, code: 'bad_redirect' });
      }
      current = next;
      continue;
    }
    return upstream;
  }
  throw Object.assign(new Error('Too many redirects.'), { status: 502, code: 'too_many_redirects' });
}

async function handleProxy(req, res) {
  if (!rateLimit(req, 30)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  let target;
  try { target = new URL(String(body.url || '')); } catch { return sendJson(res, 400, { error: 'A valid http(s) URL is required.' }); }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') return sendJson(res, 400, { error: 'Only http(s) URLs are supported.' });
  if (isPrivateHost(target.hostname)) return sendJson(res, 400, { error: 'Local and private-network addresses are blocked.' });
  const method = String(body.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)) return sendJson(res, 400, { error: 'Unsupported method.' });
  const headers = (body.headers && typeof body.headers === 'object') ? body.headers : {};
  const clean = {};
  for (const [k, v] of Object.entries(headers)) {
    const kk = String(k).toLowerCase();
    if (['host', 'connection', 'content-length', 'transfer-encoding'].includes(kk)) continue;
    clean[String(k)] = String(v);
  }
  clean['User-Agent'] = clean['User-Agent'] || 'NorthD-Integration/1.0';
  const hasBody = !(method === 'GET' || method === 'HEAD') && body.body != null;
  if (hasBody && !clean['Content-Type']) clean['Content-Type'] = 'text/plain';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const upstream = await fetch(target, {
      method, headers: clean,
      body: hasBody ? String(body.body) : undefined,
      redirect: 'manual',
      signal: controller.signal,
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const slice = buf.subarray(0, 20000);
    const ctype = upstream.headers.get('content-type') || '';
    clearTimeout(timeout);
    return sendJson(res, 200, {
      ok: upstream.status < 400, status: upstream.status, contentType: ctype,
      body: slice.toString('utf8'), location: upstream.headers.get('location') || null,
    });
  } catch (err) {
    clearTimeout(timeout);
    return sendJson(res, 502, { ok: false, status: 0, error: err.name === 'AbortError' ? 'Proxy timed out.' : err.message.slice(0, 400) });
  }
}

async function handleView(req, res) {
  if (!rateLimit(req, 40)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let target;
  try {
    target = new URL(url.searchParams.get('url') || '');
  } catch {
    return sendJson(res, 400, { error: 'A valid http(s) URL is required.' });
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return sendJson(res, 400, { error: 'Only http(s) URLs are supported.' });
  }
  if (isPrivateHost(target.hostname)) {
    return sendJson(res, 400, { error: 'Local and private-network addresses are blocked.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const upstream = await safeFetch(target, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) NorthD/1.0 prototype',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    clearTimeout(timeout);
    const type = upstream.headers.get('content-type') || '';
    const finalUrl = upstream.url || target.href;

    if (!type.includes('text/html') && !type.includes('application/xhtml')) {
      const text = buffer.subarray(0, 20000).toString('utf8');
      const page = `<!doctype html><meta charset="utf-8"><title>Content viewer</title>
        <style>body{font:14px/1.6 system-ui;background:#0d1524;color:#e8eefc;margin:0;padding:28px}
        pre{white-space:pre-wrap;word-wrap:break-word;color:#b9c6dd}</style>
        <h1>${extractText(buffer.toString('utf8')).title || 'Content viewer'}</h1>
        <p class="hint">Non-HTML content shown as text.</p><pre>${esc(text)}</pre>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      return res.end(page);
    }

    let html = buffer.subarray(0, 1200 * 1024).toString('utf8');
    // Strip the site's own CSP so the sandboxed viewer can load its resources.
    html = html.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy[^>]*>/gi, '');
    // Replace any existing base element with ours.
    html = html.replace(/<base\b[^>]*>/gi, '');
    const safeBase = finalUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    if (/<head([^>]*)>/i.test(html)) {
      html = html.replace(/(<head[^>]*>)/i, `$1<base href="${safeBase}">`);
    } else {
      html = `<head><base href="${safeBase}"></head>` + html;
    }
    const document = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(extractText(buffer.toString('utf8')).title || finalUrl)}</title>
</head>
<body>
${html}
</body>
</html>`;

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      // Sandboxed: scripts may run, but the page is on an opaque origin and
      // cannot access NorthD, its cookies, or the parent DOM.
      'Content-Security-Policy': "sandbox allow-scripts allow-forms allow-popups allow-downloads; default-src 'none'; style-src 'unsafe-inline' https: data:; img-src https: data: blob:; font-src https: data:; script-src 'unsafe-inline' https:; connect-src https:; frame-src https:; object-src 'none'",
      'Referrer-Policy': 'no-referrer',
    });
    res.end(document);
  } catch (err) {
    clearTimeout(timeout);
    const aborted = err.name === 'AbortError';
    const status = err.status || (aborted ? 504 : 502);
    return sendJson(res, status, {
      error: err.status ? err.message : (aborted ? 'Fetch timed out.' : `Could not read page: ${err.message.slice(0, 300)}`),
    });
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function handleTitle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let target;
  try {
    target = new URL(url.searchParams.get('url') || '');
  } catch {
    return sendJson(res, 400, { error: 'A valid http(s) URL is required.' });
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return sendJson(res, 400, { error: 'Only http(s) URLs are supported.' });
  }
  if (isPrivateHost(target.hostname)) {
    return sendJson(res, 400, { error: 'Local and private-network addresses are blocked.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const upstream = await safeFetch(target, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PixelArtsNorthD/1.0 prototype', Accept: 'text/html;q=0.9,*/*;q=0.5' },
    });
    const buffer = Buffer.from(await upstream.arrayBuffer());
    clearTimeout(timeout);
    const html = buffer.subarray(0, 128 * 1024).toString('utf8');
    const title = extractText(html).title || target.hostname;
    return sendJson(res, 200, { url: target.href, title: title.slice(0, 300) });
  } catch (err) {
    clearTimeout(timeout);
    return sendJson(res, 502, { error: `Could not read page: ${err.message.slice(0, 300)}` });
  }
}

async function handleSearch(req, res) {
  if (!rateLimit(req, 30)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });

  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err.message });
  }

  const query = String(body.query || '').trim();
  if (!query) return sendJson(res, 400, { error: 'query is required' });

  const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  try {
    const upstream = await fetch(endpoint, {
      headers: { 'User-Agent': 'Mozilla/5.0 PixelArtsNorthD/1.0 prototype' },
    });
    const html = (await upstream.text()).slice(0, 800000);
    const results = [];
    const re = /<a rel="nofollow" class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(html)) && results.length < 10) {
      const rawUrl = m[1].replace(/&amp;/g, '&');
      let href = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
      if (rawUrl.includes('uddg=')) {
        try {
          const redirect = new URL(rawUrl, 'https://duckduckgo.com/');
          const target = redirect.searchParams.get('uddg');
          if (target) href = target;
        } catch { /* keep the redirect URL */ }
      }
      const title = m[2].replace(/<[^>]+>/g, '').trim()
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      results.push({ title, url: href });
    }
    if (!results.length) return sendJson(res, 502, { error: 'No search results could be parsed. Try a different query or provider.' });
    return sendJson(res, 200, { query, results });
  } catch (err) {
    return sendJson(res, 502, { error: `Search failed: ${err.message.slice(0, 300)}` });
  }
}

const terminalSessions = new Map();

function broadcastTerminal(session, payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of [...session.subscribers]) {
    try {
      res.write(frame);
    } catch {
      session.subscribers.delete(res);
    }
  }
}

function handleTerminalCreate(req, res) {
  readBody(req)
    .then((body) => {
      const shell = ['bash', 'zsh', 'sh'].includes(body.shell) ? body.shell : 'bash';
      const id = randomUUID();
      const child = spawn('python3', [path.join(__dirname, 'pty-relay.py'), shell], {
        cwd: process.env.HOME || '/',
        env: process.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const session = { id, child, subscribers: new Set(), buffer: '' };

      const push = (chunk) => {
        const text = chunk.toString();
        if (!text) return;
        session.buffer += text;
        if (session.buffer.length > 300000) session.buffer = session.buffer.slice(-300000);
        broadcastTerminal(session, { chunk: text });
      };

      child.stdout.on('data', push);
      child.stderr.on('data', push);
      child.on('error', (err) => {
        broadcastTerminal(session, { chunk: `\r\nCould not start ${shell}: ${err.message}\r\n` });
        terminalSessions.delete(id);
      });
      child.on('exit', (code, signal) => {
        broadcastTerminal(session, { type: 'exit', code, signal });
        session.subscribers.clear();
        terminalSessions.delete(id);
      });

      terminalSessions.set(id, session);
      sendJson(res, 201, { id, shell });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleTerminalInput(req, res, url) {
  const match = url.pathname.match(/^\/api\/terminal\/sessions\/([^/]+)\/input$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  readBody(req)
    .then((body) => {
      const session = terminalSessions.get(match[1]);
      if (!session) return sendJson(res, 404, { error: 'Unknown session' });
      if (typeof body.data !== 'string') return sendJson(res, 400, { error: 'data must be a string' });
      session.child.stdin.write(body.data);
      return sendJson(res, 202, { ok: true });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleTerminalKill(req, res, url) {
  const match = url.pathname.match(/^\/api\/terminal\/sessions\/([^/]+)\/kill$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const session = terminalSessions.get(match[1]);
  if (!session) return sendJson(res, 404, { error: 'Unknown session' });
  broadcastTerminal(session, { type: 'exit', code: null, signal: 'kill' });
  session.subscribers.clear();
  try { session.child.kill('SIGHUP'); } catch { /* ignore */ }
  terminalSessions.delete(match[1]);
  return sendJson(res, 202, { ok: true });
}

function handleTerminalOutput(req, res, url) {
  const match = url.pathname.match(/^\/api\/terminal\/sessions\/([^/]+)\/output$/);
  if (!match) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const session = terminalSessions.get(match[1]);
  if (!session) {
    res.writeHead(404);
    res.end('Unknown session');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  session.subscribers.add(res);
  if (session.buffer) {
    res.write(`data: ${JSON.stringify({ chunk: session.buffer })}\n\n`);
  }
  req.on('close', () => session.subscribers.delete(res));
}

// ---------- Cloud computer: one-shot commands + named virtual machines ----------
// A VM is a persistent PTY session on the host (same PTY machinery as the
// Terminal panel). /api/cloud/run executes one command and returns its output.

const cloudVms = new Map(); // id -> { id, name, type, shell, createdAt, child, subscribers, buffer }

// VM types. Each maps to a shell that must exist on the host running the server.
// Linux and macOS run locally; Windows Server needs PowerShell on that host, so
// creation fails loudly instead of pretending a Windows machine exists.
const CLOUD_TYPES = {
  linux: { label: 'Linux server', shell: 'bash' },
  mac: { label: 'macOS', shell: 'zsh' },
  posix: { label: 'POSIX (sh)', shell: 'sh' },
  windows: { label: 'Windows Server', shell: 'powershell' },
};

function shellExists(shell) {
  try {
    execSync(`command -v ${shell}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function broadcastCloud(session, payload) {
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of [...session.subscribers]) {
    try { res.write(frame); } catch { session.subscribers.delete(res); }
  }
}

function spawnCloudVm(name, type, shell, { cwd = process.env.HOME || '/', workspace = '' } = {}) {
  const id = randomUUID();
  const child = spawn('python3', [path.join(__dirname, 'pty-relay.py'), shell], {
    cwd: cwd || (process.env.HOME || '/'),
    env: workspace ? { ...process.env, NORTHD_HOME: workspace, HOME: workspace } : process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const session = { id, name, type, shell, workspace, createdAt: Date.now(), child, subscribers: new Set(), buffer: '' };
  const push = (chunk) => {
    const text = chunk.toString();
    if (!text) return;
    session.buffer += text;
    if (session.buffer.length > 300000) session.buffer = session.buffer.slice(-300000);
    broadcastCloud(session, { chunk: text });
  };
  child.stdout.on('data', push);
  child.stderr.on('data', push);
  child.on('error', (err) => {
    broadcastCloud(session, { chunk: `\r\nCould not start ${shell}: ${err.message}\r\n` });
    cloudVms.delete(id); terminalSessions.delete(id);
  });
  child.on('exit', (code, signal) => {
    broadcastCloud(session, { type: 'exit', code, signal });
    session.subscribers.clear();
    cloudVms.delete(id); terminalSessions.delete(id);
  });
  cloudVms.set(id, session);
  terminalSessions.set(id, session);
  return session;
}

function runCloudCommand(command, { shell = 'bash', timeoutMs = 15000, cwd = process.env.HOME || '/', env = process.env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(shell, ['-lc', command], { cwd: cwd || (process.env.HOME || '/'), env: env || process.env });
    let out = '';
    let err = '';
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      finish({ output: (out + err).slice(-200000), exitCode: null, timedOut: true, truncated: (out + err).length > 200000 });
    }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => finish({ output: '', exitCode: null, error: e.message }));
    child.on('close', (code) => finish({ output: (out + err).slice(-200000), exitCode: code, timedOut: false, truncated: (out + err).length > 200000 }));
  });
}

// ---------- workspace files + destructive-command guard (Claude-Code-style) ----------

const WORKSPACE = process.env.NORTHD_WORKSPACE || path.join(os.homedir(), '.northd-workspace');
try { fs.mkdirSync(WORKSPACE, { recursive: true }); } catch { /* ignore */ }

// Resolve a client-supplied relative path inside WORKSPACE, or null if it escapes.
function workspacePath(p) {
  const rel = String(p || '').replace(/^\/+/, '');
  const full = path.resolve(WORKSPACE, rel);
  if (full === WORKSPACE || full.startsWith(WORKSPACE + path.sep)) return full;
  return null;
}

// Commands that can destroy data or take over the machine. These require an
// explicit confirmation from the client before /api/cloud/run will execute them.
const DESTRUCTIVE_PATTERNS = [
  /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+/ ,        // rm -rf / rm -r
  /\brmdir\b/, /\bunlink\b/,
  /\bsudo\b/, /\bdoas\b/,
  /\bmkfs\b/, /\bdd\s+.*\bof=/, /\bshred\b/, /\btruncate\b/,
  /\bformat\b/, /\bdiskpart\b/,
  /:\(\)\s*\{/, /fork\s*bomb/i,
  /\bshutdown\b/, /\breboot\b/, /\bhalt\b/, /\bpoweroff\b/,
  /\bkill\s+-9\s+1\b/, /\bkillall9?\b/,
  /curl[^|]*\|\s*(ba)?sh/, /wget[^|]*\|\s*(ba)?sh/, /curl\s+[^\n]*\|\s*zsh/,
  />\s*\/dev\/(sd|disk|nvme)/, />\s*\/etc\//,
  /\bchmod\s+777\b/, /\bchown\s+root\b/,
  /\bgit\s+reset\s+--hard\b/, /\bgit\s+push\s+(--force|-f)\b/,
];

function looksDestructive(command) {
  return DESTRUCTIVE_PATTERNS.some((re) => re.test(command));
}

// Minimal LCS diff over lines. Capped so huge files can't blow the response.
function diffLines(before, after, maxLines = 400) {
  const a = String(before || '').split('\n');
  const b = String(after || '').split('\n');
  const n = a.length, m = b.length;
  if (n * m > 400000) { // very large: fall back to a summary
    return [{ type: 'eq-summary', line: `(${n} -> ${m} lines; diff skipped for size)` }];
  }
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ type: 'equal', line: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ type: 'del', line: a[i] }); i++; }
    else { out.push({ type: 'add', line: b[j] }); j++; }
  }
  while (i < n) { out.push({ type: 'del', line: a[i] }); i++; }
  while (j < m) { out.push({ type: 'add', line: b[j] }); j++; }
  const added = out.filter((x) => x.type === 'add').length;
  const removed = out.filter((x) => x.type === 'del').length;
  return { lines: out.slice(0, maxLines), added, removed, truncated: out.length > maxLines };
}

function handleCloudFiles(req, res, url) {
  const p = new URLSearchParams(url.search);
  const target = workspacePath(p.get('path') || '.');
  if (!target) return sendJson(res, 400, { error: 'Invalid path' });
  try {
    const st = fs.statSync(target);
    if (st.isDirectory()) {
      const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 500).map((e) => ({
        name: e.name, type: e.isDirectory() ? 'dir' : 'file',
      }));
      return sendJson(res, 200, { path: '.', entries });
    }
    if (!st.isFile()) return sendJson(res, 400, { error: 'Not a file or directory' });
    if (st.size > 2 * 1024 * 1024) return sendJson(res, 413, { error: 'File too large to preview (>2 MB)' });
    const content = fs.readFileSync(target, 'utf8');
    return sendJson(res, 200, { path: path.relative(WORKSPACE, target) || '.', content, size: st.size });
  } catch (err) {
    return sendJson(res, 404, { error: err.message });
  }
}

function handleCloudFileWrite(req, res) {
  readBody(req)
    .then((body) => {
      const full = workspacePath(body.path);
      if (!full) return sendJson(res, 400, { error: 'Invalid path (escapes workspace)' });
      const content = typeof body.content === 'string' ? body.content : '';
      if (Buffer.byteLength(content) > 2 * 1024 * 1024) return sendJson(res, 413, { error: 'Content too large (>2 MB)' });
      let before = '';
      try { before = fs.readFileSync(full, 'utf8'); } catch { before = ''; }
      const mode = body.mode === 'append' ? 'append' : 'write';
      if (mode === 'append' && fs.existsSync(full) && !before.endsWith('\n') && before !== '') {
        // ensure newline separation on append
      }
      fs.writeFileSync(full, mode === 'append' ? before + content : content, 'utf8');
      const after = fs.readFileSync(full, 'utf8');
      return sendJson(res, 200, {
        ok: true, path: path.relative(WORKSPACE, full) || '.', size: after.length,
        mode, diff: diffLines(before, after),
      });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleCloudRun(req, res) {
  readBody(req)
    .then((body) => {
      const command = typeof body.command === 'string' ? body.command.trim() : '';
      if (!command) return sendJson(res, 400, { error: 'command must be a non-empty string' });
      const timeoutMs = Math.max(1000, Math.min(120000, Number(body.timeoutMs) || 15000));
      const shell = ['bash', 'zsh', 'sh'].includes(body.shell) ? body.shell : 'bash';
      const confirmed = body.confirm === true;

      // Destructive commands require explicit confirmation (two-step).
      if (looksDestructive(command) && !confirmed) {
        return sendJson(res, 200, {
          dangerous: true,
          command,
          message: 'This command looks destructive. Re-send with { "confirm": true } to run it.',
        });
      }
      if (ApprovalCore.needsApproval(DATA_DIR, 'shell')) {
        return queueApproval(res, 'shell', { command, shell, timeoutMs, via: body.via });
      }
      return runCloudCommand(command, { shell, timeoutMs }).then((r) => sendJson(res, 200, r));
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleCloudRunVm(req, res) {
  readBody(req)
    .then((body) => {
      const type = CLOUD_TYPES[body.type] ? body.type : 'linux';
      const t = CLOUD_TYPES[type];
      if (!t) return sendJson(res, 400, { error: 'Unknown computer type' });
      if (type === 'windows') return sendJson(res, 409, { error: 'Windows Server needs PowerShell on the host, which is not available here. Pick Linux or macOS.' });
      if (!shellExists(t.shell)) return sendJson(res, 409, { error: `No ${t.shell} on the host, so a ${t.label} computer cannot start here.` });
      const command = typeof body.command === 'string' ? body.command : '';
      if (!command.trim()) return sendJson(res, 400, { error: 'command must be a non-empty string' });
      const timeoutMs = Math.max(1000, Math.min(120000, Number(body.timeoutMs) || 30000));
      const confirmed = body.confirm === true;

      // Same destructive-command guard as /api/cloud/run.
      if (looksDestructive(command) && !confirmed) {
        return sendJson(res, 200, {
          dangerous: true,
          command,
          message: 'This command looks destructive. Re-send with { "confirm": true } to run it in a fresh computer.',
        });
      }

      // Fresh shell process of the requested type (auto-cleaned on exit).
      return runCloudCommand(command, { shell: t.shell, timeoutMs }).then((r) => sendJson(res, 200, {
        output: r.output,
        exitCode: r.exitCode,
        timedOut: r.timedOut,
        truncated: r.truncated,
        type,
        shell: t.shell,
      }));
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleOsWallpaper(req, res) {
  readBody(req)
    .then((body) => {
      const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
      const dryRun = body.dryRun === true;
      const m = /^data:image\/(png|jpeg|jpe|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!m) return sendJson(res, 400, { error: 'dataUrl must be a base64 PNG/JPEG image.' });
      if (dataUrl.length > 24 * 1024 * 1024) return sendJson(res, 413, { error: 'Image too large (max 24 MB).' });
      const platform = process.platform;
      const ext = (m[1] === 'jpeg' || m[1] === 'jpe') ? 'jpg' : m[1];
      const dir = path.join(os.homedir(), 'Pictures');
      fs.mkdirSync(dir, { recursive: true });
      const outPath = path.join(dir, `northd-wallpaper-${Date.now()}.${ext}`);
      if (platform === 'win32') return sendJson(res, 409, { error: 'Windows wallpaper setting needs PowerShell on the host, which is not available here. The image was not changed.', platform, dryRun });
      if (dryRun) {
        const command = platform === 'darwin'
          ? `osascript -e 'tell application "System Events" to set picture of every desktop to POSIX file "${outPath}"'`
          : `gsettings set org.gnome.desktop.background picture-uri "file://${outPath}"`;
        return sendJson(res, 200, { ok: true, dryRun: true, platform, path: outPath, method: platform === 'darwin' ? 'osascript' : 'gsettings', command });
      }
      try {
        fs.writeFileSync(outPath, Buffer.from(m[2], 'base64'));
        if (platform === 'darwin') {
          execFileSync('osascript', ['-e', `tell application "System Events" to set picture of every desktop to POSIX file "${outPath}"`]);
          return sendJson(res, 200, { ok: true, platform, path: outPath, method: 'osascript' });
        }
        try {
          execFileSync('gsettings', ['set', 'org.gnome.desktop.background picture-uri', 'file://' + outPath]);
          try { execFileSync('gsettings', ['set', 'org.gnome.desktop.background picture-uri-dark', 'file://' + outPath]); } catch {}
          return sendJson(res, 200, { ok: true, platform, path: outPath, method: 'gsettings' });
        } catch {
          try {
            execFileSync('feh', ['--bg-fill', outPath]);
            return sendJson(res, 200, { ok: true, platform, path: outPath, method: 'feh' });
          } catch (e2) {
            return sendJson(res, 200, { ok: false, platform, path: outPath, method: 'none', error: 'No supported desktop setter found (gsettings/feh). The image is saved; set it manually.' });
          }
        }
      } catch (err) {
        return sendJson(res, 200, { ok: false, platform, path: outPath, method: platform === 'darwin' ? 'osascript' : 'gsettings', error: String(err.message || err) });
      }
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleCloudVmsList(req, res) {
  // Cloud computer shells are listed by /api/cloud/computers, not as VMs.
  const list = [...cloudVms.values()].filter((s) => !s.computerId).map((s) => ({
    id: s.id, name: s.name, type: s.type, shell: s.shell, createdAt: s.createdAt,
    uptime: Math.max(0, Math.round((Date.now() - s.createdAt) / 1000)),
  }));
  return sendJson(res, 200, { vms: list });
}

function handleCloudTypes(req, res) {
  return sendJson(res, 200, {
    types: Object.entries(CLOUD_TYPES).map(([id, t]) => ({
      id, label: t.label, shell: t.shell, available: shellExists(t.shell),
    })),
  });
}

function handleCloudVmCreate(req, res) {
  readBody(req)
    .then((body) => {
      const type = CLOUD_TYPES[body.type] ? body.type : 'linux';
      const shell = CLOUD_TYPES[type].shell;
      if (!shellExists(shell)) {
        return sendJson(res, 409, {
          error: `No ${shell} on this host, so a ${CLOUD_TYPES[type].label} VM cannot start here. Pick Linux or macOS, or run the server on a machine with that shell.`,
        });
      }
      const name = (typeof body.name === 'string' && body.name.trim()) ? body.name.trim().slice(0, 60) : `${CLOUD_TYPES[type].label} ${cloudVms.size + 1}`;
      const session = spawnCloudVm(name, type, shell);
      return sendJson(res, 201, { id: session.id, name: session.name, type: session.type, shell: session.shell, createdAt: session.createdAt });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleCloudVmInput(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/vms\/([^/]+)\/input$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  readBody(req)
    .then((body) => {
      const session = cloudVms.get(match[1]);
      if (!session) return sendJson(res, 404, { error: 'Unknown VM' });
      if (typeof body.data !== 'string') return sendJson(res, 400, { error: 'data must be a string' });
      session.child.stdin.write(body.data);
      return sendJson(res, 202, { ok: true });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}

function handleCloudVmKill(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/vms\/([^/]+)\/kill$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const session = cloudVms.get(match[1]);
  if (!session) return sendJson(res, 404, { error: 'Unknown VM' });
  broadcastCloud(session, { type: 'exit', code: null, signal: 'kill' });
  session.subscribers.clear();
  try { session.child.kill('SIGHUP'); } catch { /* ignore */ }
  cloudVms.delete(match[1]); terminalSessions.delete(match[1]);
  return sendJson(res, 202, { ok: true });
}

function handleCloudVmOutput(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/vms\/([^/]+)\/output$/);
  if (!match) { res.writeHead(404); res.end('Not found'); return; }
  const session = cloudVms.get(match[1]);
  if (!session) { res.writeHead(404); res.end('Unknown VM'); return; }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  session.subscribers.add(res);
  if (session.buffer) res.write(`data: ${JSON.stringify({ chunk: session.buffer })}\n\n`);
  req.on('close', () => session.subscribers.delete(res));
}

// ---------- Persistent cloud computers (named machines with saved workspaces) ----------
// Registry lives in DATA_DIR/computers.json; each computer's files live in
// DATA_DIR/computers/<id>/workspace. Starting a computer opens a PTY shell in
// that workspace; stopping closes the shell but keeps the files.
const dockerCache = { at: 0, ok: false };
function dockerAvailable() {
  const now = Date.now();
  if (now - dockerCache.at < 5000) return dockerCache.ok;
  dockerCache.at = now;
  try {
    execSync('docker info', { stdio: 'ignore', timeout: 1500 });
    dockerCache.ok = true;
  } catch {
    dockerCache.ok = false;
  }
  return dockerCache.ok;
}
function cloudTypeAvailability() {
  const out = {};
  for (const [id, t] of Object.entries(CloudCore.COMPUTER_TYPES)) out[id] = shellExists(t.shell);
  return out;
}
function runningSessionFor(computerId) {
  for (const s of cloudVms.values()) {
    if (s.computerId === computerId) return s;
  }
  return null;
}
function computerRuntime(computerId) {
  const s = runningSessionFor(computerId);
  return s ? { running: true, startedAt: s.startedAt, sessionId: s.id } : { running: false };
}
function handleComputersList(req, res) {
  const list = CloudCore.loadComputers(DATA_DIR).map((c) => CloudCore.publicComputer(c, computerRuntime(c.id)));
  return sendJson(res, 200, {
    computers: list,
    types: Object.entries(CloudCore.COMPUTER_TYPES).map(([id, t]) => ({ id, label: t.label, shell: t.shell, os: t.os, available: shellExists(t.shell) })),
    isolation: { docker: dockerAvailable(), mode: 'host-shell', note: 'Cloud computers run as the server user on the host in their own workspace directory.' },
  });
}
function handleComputerCreate(req, res) {
  readBody(req)
    .then((body) => {
      const r = CloudCore.createComputer(DATA_DIR, body, { available: cloudTypeAvailability() });
      if (!r.ok) return sendJson(res, r.status, { error: r.error });
      return sendJson(res, 201, { computer: CloudCore.publicComputer(r.computer, computerRuntime(r.computer.id)) });
    })
    .catch((err) => sendJson(res, 400, { error: err.message }));
}
function handleComputerGet(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const c = CloudCore.getComputer(DATA_DIR, match[1]);
  if (!c) return sendJson(res, 404, { error: 'Unknown cloud computer' });
  return sendJson(res, 200, { computer: CloudCore.publicComputer(c, computerRuntime(c.id)) });
}
function handleComputerDelete(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const s = runningSessionFor(match[1]);
  if (s) {
    broadcastCloud(s, { type: 'exit', code: null, signal: 'kill' });
    s.subscribers.clear();
    try { s.child.kill('SIGHUP'); } catch { /* ignore */ }
    cloudVms.delete(s.id); terminalSessions.delete(s.id);
  }
  const r = CloudCore.removeComputer(DATA_DIR, match[1]);
  if (!r.ok) return sendJson(res, r.status, { error: r.error });
  return sendJson(res, 200, { ok: true, id: match[1] });
}
function handleComputerStart(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/start$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  readBody(req).catch(() => ({})).then((body) => {
    const c = CloudCore.getComputer(DATA_DIR, match[1]);
    if (!c) return sendJson(res, 404, { error: 'Unknown cloud computer' });
    const existing = runningSessionFor(c.id);
    if (existing) {
      return sendJson(res, 200, { ok: true, alreadyRunning: true, sessionId: existing.id, computer: CloudCore.publicComputer(c, computerRuntime(c.id)) });
    }
    const meta = CloudCore.COMPUTER_TYPES[c.type] || CloudCore.COMPUTER_TYPES.linux;
    if (!shellExists(meta.shell)) {
      return sendJson(res, 409, { error: `No ${meta.shell} on this host, so a ${meta.label} computer cannot start here.` });
    }
    let workspace;
    try { workspace = CloudCore.ensureWorkspace(DATA_DIR, c.id); }
    catch (err) { return sendJson(res, 500, { error: `Could not prepare workspace: ${err.message}` }); }
    const session = spawnCloudVm(c.name, c.type, meta.shell, { cwd: workspace, workspace });
    session.computerId = c.id;
    session.startedAt = Date.now();
    const updated = CloudCore.markStarted(DATA_DIR, c.id, session.startedAt);
    // Greet the user in the new shell.
    try { session.child.stdin.write(`cd "${workspace}"\r`); } catch { /* ignore */ }
    return sendJson(res, 200, {
      ok: true,
      sessionId: session.id,
      computer: CloudCore.publicComputer(updated || c, computerRuntime(c.id)),
      workspace: session.workspace,
    });
  }).catch((err) => sendJson(res, 400, { error: err.message }));
}
function handleComputerStop(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/stop$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const s = runningSessionFor(match[1]);
  if (s) {
    broadcastCloud(s, { type: 'exit', code: null, signal: 'stop' });
    s.subscribers.clear();
    try { s.child.kill('SIGHUP'); } catch { /* ignore */ }
    cloudVms.delete(s.id); terminalSessions.delete(s.id);
  }
  const c = CloudCore.getComputer(DATA_DIR, match[1]);
  if (!c) return sendJson(res, 404, { error: 'Unknown cloud computer' });
  return sendJson(res, 200, { ok: true, computer: CloudCore.publicComputer(c, { running: false }) });
}
function handleComputerRun(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/run$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  readBody(req).then((body) => {
    const c = CloudCore.getComputer(DATA_DIR, match[1]);
    if (!c) return sendJson(res, 404, { error: 'Unknown cloud computer' });
    const command = typeof body.command === 'string' ? body.command.trim() : '';
    if (!command) return sendJson(res, 400, { error: 'command must be a non-empty string' });
    const meta = CloudCore.COMPUTER_TYPES[c.type] || CloudCore.COMPUTER_TYPES.linux;
    if (!shellExists(meta.shell)) return sendJson(res, 409, { error: `No ${meta.shell} on this host, so a ${meta.label} computer cannot run commands here.` });
    const timeoutMs = Math.max(1000, Math.min(120000, Number(body.timeoutMs) || 15000));
    if (looksDestructive(command) && body.confirm !== true) {
      return sendJson(res, 200, { dangerous: true, command, message: 'This command looks destructive. Re-send with { "confirm": true } to run it in this cloud computer.' });
    }
    if (ApprovalCore.needsApproval(DATA_DIR, 'shell')) {
      return queueApproval(res, 'shell', { command, computerId: c.id, timeoutMs, via: body.via });
    }
    const workspace = CloudCore.ensureWorkspace(DATA_DIR, c.id);
    const env = { ...process.env, NORTHD_HOME: workspace, HOME: workspace };
    return runCloudCommand(command, { shell: meta.shell, timeoutMs, cwd: workspace, env }).then((r) => sendJson(res, 200, {
      ...r, computerId: c.id, workspace: c.workspace || `computers/${c.id}/workspace`, cwd: workspace,
    }));
  }).catch((err) => sendJson(res, 400, { error: err.message }));
}
function computerWorkspaceRoot(id) {
  const c = CloudCore.getComputer(DATA_DIR, id);
  if (!c) return null;
  try { return CloudCore.ensureWorkspace(DATA_DIR, c.id); } catch { return null; }
}
function handleComputerFiles(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/files$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const root = computerWorkspaceRoot(match[1]);
  if (!root) return sendJson(res, 404, { error: 'Unknown cloud computer' });
  const rel = new URLSearchParams(url.search).get('path') || '.';
  const r = CloudCore.listFiles(root, rel);
  if (!r.ok) return sendJson(res, r.status, { error: r.error });
  return sendJson(res, 200, r);
}
function handleComputerFileRead(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/file$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const root = computerWorkspaceRoot(match[1]);
  if (!root) return sendJson(res, 404, { error: 'Unknown cloud computer' });
  const rel = new URLSearchParams(url.search).get('path') || '';
  if (!rel) return sendJson(res, 400, { error: 'path is required' });
  const r = CloudCore.readWorkspaceFile(root, rel);
  if (!r.ok) return sendJson(res, r.status, { error: r.error });
  return sendJson(res, 200, r);
}
function handleComputerFileWrite(req, res, url) {
  const match = url.pathname.match(/^\/api\/cloud\/computers\/([^/]+)\/file$/);
  if (!match) return sendJson(res, 404, { error: 'Not found' });
  const root = computerWorkspaceRoot(match[1]);
  if (!root) return sendJson(res, 404, { error: 'Unknown cloud computer' });
  readBody(req).then((body) => {
    const rel = String((body && body.path) || '');
    if (!rel) return sendJson(res, 400, { error: 'path is required' });
    const r = CloudCore.writeWorkspaceFile(root, rel, body && body.content, body && body.mode === 'append' ? 'append' : 'write');
    if (!r.ok) return sendJson(res, r.status, { error: r.error });
    return sendJson(res, 200, { ok: true, path: r.path, size: r.size, mode: r.mode, diff: diffLines(r.before, r.after) });
  }).catch((err) => sendJson(res, 400, { error: err.message }));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: 'Bad URL encoding' });
  }
  if (rel.includes('\0')) return sendJson(res, 400, { error: 'Bad path' });
  if (rel === '/') rel = '/index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(ROOT, `.${rel}`);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    return sendJson(res, 403, { error: 'Forbidden' });
  }
  fs.readFile(file, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  });
}

const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
function loadAuth() { try { const a = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')); return { users: a.users || {}, sessions: a.sessions || {} }; } catch { return { users: {}, sessions: {} }; } }
function saveAuth(a) { try { fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true }); fs.writeFileSync(AUTH_FILE, JSON.stringify(a, null, 2)); } catch (e) { /* ignore */ } }
function findUser(auth, username) { return auth.users[String(username || '').toLowerCase()] || null; }
function authenticate(auth, username, password) { const u = findUser(auth, username); if (!u) return null; return AuthCore.verifyPassword(password, u.salt, u.hash) ? u : null; }
function createSession(auth, username) { const token = AuthCore.newToken(); auth.sessions[token] = { username, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 }; return token; }
function getSessionUser(auth, token) {
  if (!token) return null;
  const s = auth.sessions[token];
  if (!s) return null;
  if (s.exp && Date.now() > s.exp) { delete auth.sessions[token]; return null; }
  if (!auth.users[s.username]) return null;
  return { username: s.username };
}
const loginFails = new Map(); // username|ip -> {count, first}
function loginLimited(key) {
  const now = Date.now();
  let e = loginFails.get(key);
  if (!e || now - e.first > 10 * 60000) { e = { count: 0, first: now }; loginFails.set(key, e); }
  e.count++;
  return e.count > 10;
}

const POLL_FILE = path.join(DATA_DIR, 'poll.json');
function loadPollJobs() { try { const a = JSON.parse(fs.readFileSync(POLL_FILE, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } }
function savePollJobs(jobs) { try { fs.mkdirSync(path.dirname(POLL_FILE), { recursive: true }); fs.writeFileSync(POLL_FILE, JSON.stringify(jobs, null, 2)); } catch (e) { /* ignore */ } }

async function pollFetch(url) {
  let target;
  try { target = new URL(url); } catch { return { ok: false, status: 0, error: 'Invalid URL.' }; }
  if (isPrivateHost(target.hostname)) return { ok: false, status: 0, error: 'Local and private-network addresses are blocked.' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const upstream = await fetch(target, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': 'NorthD-Poll/1.0' } });
    const buf = Buffer.from(await upstream.arrayBuffer());
    return { ok: upstream.status < 400, status: upstream.status, body: buf.subarray(0, 20000).toString('utf8') };
  } catch (e) {
    return { ok: false, status: 0, error: e.name === 'AbortError' ? 'Poll timed out.' : e.message.slice(0, 300) };
  } finally { clearTimeout(t); }
}

async function pollJob(job) {
  const j = PollCore.normalizeJob(job);
  const r = await pollFetch(j.url);
  const now = Date.now();
  if (!r.ok) return { lastPolledAt: now, lastStatus: 'error', lastError: r.error || 'fetch failed', lastFetchedAt: 0, sample: null, changed: false };
  const hash = PollCore.hashText(r.body);
  const changed = j.lastHash !== hash;
  return { lastPolledAt: now, lastStatus: changed ? 'changed' : 'unchanged', lastError: null, lastFetchedAt: now, lastHash: hash, sample: r.body.slice(0, 20000), changed };
}

let pollTickRunning = false;
async function pollTick() {
  if (pollTickRunning) return;
  pollTickRunning = true;
  try {
    const jobs = loadPollJobs();
    const due = PollCore.dueJobs(jobs, Date.now());
    if (!due.length) return;
    for (const j of due) {
      const result = await pollJob(j);
      const idx = jobs.findIndex((x) => x.id === j.id);
      if (idx >= 0) jobs[idx] = Object.assign({}, jobs[idx], result);
    }
    savePollJobs(jobs);
  } catch (e) { /* ignore poll tick errors */ }
  finally { pollTickRunning = false; }
}
setInterval(pollTick, 30000);
setTimeout(pollTick, 5000);

function sandboxRun(command, { image = 'debian:stable-slim', timeoutMs = 30000, network = false } = {}) {
  return new Promise((resolve) => {
    let work;
    try { work = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-sandbox-')); }
    catch (e) { return resolve({ ok: false, output: 'mkdtemp failed: ' + e.message, exitCode: 1 }); }
    const args = ['run', '--rm', '--network', network ? 'bridge' : 'none',
      '-v', `${work}:/work`, '-w', '/work',
      '--memory', '512m', '--pids-limit', '128', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      image, 'sh', '-lc', command];
    const child = spawn('docker', args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (!done) child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => {
      clearTimeout(timer); try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
      done = true; resolve({ ok: false, output: 'docker failed: ' + e.message.slice(0, 300), exitCode: 1 });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
      done = true;
      resolve({ ok: code === 0, output: (out + err).slice(-200000), exitCode: code == null ? (signal ? -1 : 1) : code, timedOut: signal === 'SIGKILL', sandbox: true, image });
    });
  });
}
async function handleSandboxRun(req, res) {
  if (!rateLimit(req, 20)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  let body = ''; for await (const c of req) body += c;
  let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
  const command = String((data && data.command) || '');
  if (!command.trim()) return sendJson(res, 400, { error: 'command required' });
  const image = String((data && data.image) || 'debian:stable-slim');
  const timeoutMs = Math.min(120000, Math.max(1000, Number(data && data.timeout) || 30000));
  const network = Boolean(data && data.network);
  const r = await sandboxRun(command, { image, timeoutMs, network });
  return sendJson(res, 200, r);
}

async function handleSandboxStream(req, res) {
  if (!rateLimit(req, 20)) { res.writeHead(429, { 'Content-Type': 'text/event-stream' }); res.end('data: {"error":"rate limited"}\n\n'); return; }
  let body = ''; for await (const c of req) body += c;
  let data; try { data = JSON.parse(body); } catch { res.writeHead(400, { 'Content-Type': 'text/event-stream' }); res.end('data: {"error":"Bad JSON"}\n\n'); return; }
  const command = String((data && data.command) || '');
  if (!command.trim()) { res.writeHead(400, { 'Content-Type': 'text/event-stream' }); res.end('data: {"error":"command required"}\n\n'); return; }
  const image = String((data && data.image) || 'debian:stable-slim');
  const timeoutMs = Math.min(120000, Math.max(1000, Number(data && data.timeout) || 30000));
  const network = Boolean(data && data.network);
  let work;
  try { work = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-stream-')); }
  catch (e) { res.writeHead(500, { 'Content-Type': 'text/event-stream' }); res.end('data: {"error":"mkdtemp"}\n\n'); return; }
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (o) => { try { res.write('data: ' + JSON.stringify(o) + '\n\n'); } catch {} };
  send({ start: true });
  const args = ['run', '--rm', '--network', network ? 'bridge' : 'none',
    '-v', `${work}:/work`, '-w', '/work',
    '--memory', '512m', '--pids-limit', '128', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    image, 'sh', '-lc', command];
  const child = spawn('docker', args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  let done = false;
  const finish = (code, signal) => {
    if (done) return; done = true;
    clearTimeout(timer);
    try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
    send({ done: true, exitCode: code == null ? (signal ? -1 : 1) : code, timedOut: signal === 'SIGKILL' });
    try { res.end(); } catch {}
  };
  const timer = setTimeout(() => { if (!done) { try { child.kill('SIGKILL'); } catch {} finish(-1, 'SIGKILL'); } }, timeoutMs);
  child.stdout.on('data', (d) => send({ chunk: d.toString() }));
  child.stderr.on('data', (d) => send({ chunk: d.toString(), err: true }));
  child.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); send({ error: 'docker failed: ' + e.message.slice(0, 300) }); try { res.end(); } catch {} } });
  child.on('close', (code, sig) => finish(code, sig));
}

/* ---------- Veyora outgoing calls ---------- */
const CALLS_FILE = path.join(process.env.NORTHD_DATA_DIR || path.join(__dirname, 'data'), 'calls.json');
function loadCalls() {
  try { const a = JSON.parse(fs.readFileSync(CALLS_FILE, 'utf8')); return Array.isArray(a) ? a : []; }
  catch { return []; }
}
function saveCalls(list) {
  try {
    fs.mkdirSync(path.dirname(CALLS_FILE), { recursive: true });
    fs.writeFileSync(CALLS_FILE, JSON.stringify(list.slice(0, 200), null, 2));
  } catch { /* history is best-effort */ }
}
function publicCall(record) {
  return {
    id: record.id,
    sid: record.sid || null,
    status: record.status || 'queued',
    toMasked: record.toMasked || CallCore.maskPhone(record.to || ''),
    fromMasked: record.fromMasked || '',
    messagePreview: record.messagePreview || '',
    voice: record.voice || '',
    language: record.language || '',
    agent: record.agent || 'veyora',
    provider: record.provider || 'twilio',
    duration: Number.isFinite(Number(record.duration)) && record.duration !== null ? Number(record.duration) : null,
    answeredBy: record.answeredBy || null,
    createdAt: record.createdAt || 0,
    endedAt: record.endedAt || null,
  };
}
function rememberCall(call) {
  const list = loadCalls();
  const record = {
    id: randomUUID(),
    sid: call.sid || null,
    status: call.status || 'queued',
    toMasked: CallCore.maskPhone(call.to || ''),
    fromMasked: CallCore.maskPhone(call.from || ''),
    messagePreview: String(call.message || '').slice(0, 160),
    voice: call.voice || '',
    language: call.language || '',
    agent: call.agent || 'veyora',
    provider: call.provider || 'twilio',
    duration: null,
    answeredBy: null,
    createdAt: call.createdAt || Date.now(),
    endedAt: null,
  };
  list.unshift(record);
  saveCalls(list);
  return record;
}
// ---- Real phone numbers + WhatsApp ---------------------------------------
const NUMBERS_FILE = path.join(process.env.NORTHD_DATA_DIR || path.join(__dirname, 'data'), 'numbers.json');
function loadNumbers() { try { const a = JSON.parse(fs.readFileSync(NUMBERS_FILE, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } }
function saveNumbers(list) { try { fs.mkdirSync(path.dirname(NUMBERS_FILE), { recursive: true }); fs.writeFileSync(NUMBERS_FILE, JSON.stringify(list.slice(0, 50), null, 2)); } catch (e) { /* ignore */ } }
function numbersEnv() {
  // A number bought through NorthD becomes the caller ID when TWILIO_FROM_NUMBER is unset.
  const owned = loadNumbers().find((n) => n && n.number);
  return Object.assign({}, process.env, { TWILIO_FROM_NUMBER: String(process.env.TWILIO_FROM_NUMBER || '').trim() || (owned ? owned.number : '') });
}
// Twilio account health (active / suspended / trial + balance), cached so the
// status endpoints never hammer Twilio. force=true skips the cache.
const HEALTH_TTL_MS = 45000;
let healthCache = { key: '', at: 0, value: null, inflight: null };
function healthCacheKey() {
  const env = process.env;
  return [env.TWILIO_ACCOUNT_SID || '', env.TWILIO_AUTH_TOKEN || '', env.TWILIO_API_KEY || '', env.TWILIO_API_SECRET || '', env.TWILIO_API_BASE || ''].join('|');
}
async function twilioHealth(force = false) {
  const key = healthCacheKey();
  if (!force && healthCache.value && healthCache.key === key && Date.now() - healthCache.at < HEALTH_TTL_MS) return healthCache.value;
  if (healthCache.inflight && healthCache.key === key) return healthCache.inflight;
  healthCache.key = key;
  healthCache.inflight = CallCore.accountHealth({ env: process.env })
    .catch(() => null)
    .then((value) => { healthCache.inflight = null; if (value) { healthCache.value = value; healthCache.at = Date.now(); } return value || { ok: false, configured: false, status: 'error', healthy: false, issue: { kind: 'provider', title: 'Twilio did not answer', fix: 'The status check failed. Try again in a moment.', link: '' } }; });
  return healthCache.inflight;
}
function invalidateHealth() { healthCache.at = 0; healthCache.value = null; healthCache.key = ''; }
// Fields a provider failure adds to an error response (billing/auth diagnosis).
function failureExtra(r) {
  const out = {};
  if (!r) return out;
  if (r.billing) out.billing = r.billing;
  if (r.providerCode != null) out.providerCode = r.providerCode;
  if (r.providerStatus != null) out.providerStatus = r.providerStatus;
  return out;
}
async function handleNumbersStatus(req, res) {
  const auth = CallCore.providerAuth(process.env);
  const waToken = String(process.env.WHATSAPP_TOKEN || '').trim(), waPhone = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const force = /[?&]refresh=1/.test(String(req.url || ''));
  const health = auth.configured ? await twilioHealth(force) : await twilioHealth(false);
  return sendJson(res, 200, {
    configured: auth.configured,
    missing: auth.missing,
    owned: loadNumbers(),
    health,
    whatsapp: { configured: Boolean(waToken && waPhone), missing: [!waToken && 'WHATSAPP_TOKEN', !waPhone && 'WHATSAPP_PHONE_NUMBER_ID'].filter(Boolean), linkMode: true },
  });
}
async function handleNumbersSearch(req, res) {
  if (!rateLimit(req, 20, 'numbers-search')) return sendJson(res, 429, { error: 'Too many searches. Wait a minute and try again.' });
  let body; try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  const r = await CallCore.searchAvailableNumbers(body, { env: process.env });
  if (!r.ok) return sendJson(res, r.status || 502, Object.assign({ error: r.error, code: r.code, missing: r.missing }, failureExtra(r)));
  return sendJson(res, 200, r);
}
async function handleNumbersBuy(req, res) {
  if (!rateLimit(req, 6, 'numbers-buy')) return sendJson(res, 429, { error: 'Too many number purchases. Wait a minute and try again.' });
  let body; try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  if (ApprovalCore.needsApproval(DATA_DIR, 'buy_number')) return queueApproval(res, 'buy_number', body);
  const r = await CallCore.buyNumber(body, { env: process.env });
  if (!r.ok) return sendJson(res, r.status || 502, Object.assign({ error: r.error, code: r.code, missing: r.missing, plan: r.plan }, failureExtra(r)));
  invalidateHealth();
  const list = loadNumbers();
  if (!list.some((n) => n.number === r.number.number)) list.unshift({ sid: r.number.sid, number: r.number.number, friendlyName: r.number.friendlyName, locality: r.number.locality, region: r.number.region, country: r.number.country, capabilities: r.number.capabilities, boughtAt: Date.now() });
  saveNumbers(list);
  return sendJson(res, 200, { ok: true, number: r.number, owned: loadNumbers(), callerId: numbersEnv().TWILIO_FROM_NUMBER === r.number.number });
}
async function handleNumbersRelease(req, res) {
  if (!rateLimit(req, 10, 'numbers-release')) return sendJson(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
  let body; try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  if (ApprovalCore.needsApproval(DATA_DIR, 'release_number')) return queueApproval(res, 'release_number', body);
  const r = await CallCore.releaseNumber(body && body.sid, { env: process.env, confirm: body && body.confirm === true });
  if (!r.ok) return sendJson(res, r.status || 502, Object.assign({ error: r.error, code: r.code, missing: r.missing }, failureExtra(r)));
  invalidateHealth();
  saveNumbers(loadNumbers().filter((n) => n.sid !== r.sid));
  return sendJson(res, 200, { ok: true, sid: r.sid, owned: loadNumbers() });
}
async function handleWhatsAppPreview(req, res) {
  if (!rateLimit(req, 30, 'whatsapp-preview')) return sendJson(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
  let body; try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  const link = CallCore.whatsappLink(body || {});
  if (!link.ok) return sendJson(res, 400, { error: link.error, code: 'invalid_phone' });
  const waToken = String(process.env.WHATSAPP_TOKEN || '').trim(), waPhone = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  return sendJson(res, 200, { ok: true, to: link.to, toMasked: CallCore.maskPhone(link.to), message: link.message, link: link.url, apiConfigured: Boolean(waToken && waPhone) });
}
async function handleWhatsAppSend(req, res) {
  if (!rateLimit(req, 10, 'whatsapp-send')) return sendJson(res, 429, { error: 'Too many WhatsApp messages. Wait a minute and try again.' });
  let body; try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  if (ApprovalCore.needsApproval(DATA_DIR, 'whatsapp')) return queueApproval(res, 'whatsapp', body);
  const r = await CallCore.sendWhatsApp(body, { env: process.env });
  if (!r.ok) return sendJson(res, r.status || 502, { error: r.error, code: r.code, missing: r.missing, plan: r.plan, link: r.link });
  return sendJson(res, 200, { ok: true, to: r.to, toMasked: r.toMasked, id: r.id, link: r.link });
}
async function handleCallStatus(req, res) {
  const status = CallCore.publicStatus(numbersEnv());
  const force = /[?&]refresh=1/.test(String(req.url || ''));
  const health = await twilioHealth(force);
  status.health = health;
  status.healthy = Boolean(health && health.healthy);
  status.problem = (health && health.issue) || null;
  return sendJson(res, 200, status);
}
async function handleCallList(req, res) {
  return sendJson(res, 200, { calls: loadCalls().map(publicCall) });
}
// An agent's saved call voice/language is used when the caller left those as
// auto/unset. Explicit values in the request always win.
function applyAgentCallDefaults(body) {
  const out = Object.assign({}, body && typeof body === 'object' ? body : {});
  const agentId = String(out.agent || '').trim().toLowerCase();
  if (!AgentCore.validId(agentId)) return out;
  const agent = AGENT_STORE.get(agentId);
  if (!agent) return out;
  const autoLang = !out.language || String(out.language).toLowerCase() === 'auto';
  const autoVoice = !out.voice || String(out.voice).toLowerCase() === 'auto';
  if (autoLang && agent.language) out.language = agent.language;
  if (autoVoice && agent.voice) out.voice = agent.voice;
  return out;
}
async function handleCallCreate(req, res) {
  if (!rateLimit(req, 10, 'calls-create')) return sendJson(res, 429, { error: 'Rate limit exceeded. Wait a minute before placing more calls.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  body = applyAgentCallDefaults(body);
  if (body && body.preview === true) {
    const preview = CallCore.previewCall(body, numbersEnv());
    if (!preview.ok) return sendJson(res, preview.status, { error: preview.error, code: preview.code, missing: preview.missing || undefined, plan: preview.plan || undefined });
    return sendJson(res, 200, { ok: true, preview: true, needsConfirm: true, plan: preview.plan });
  }
  if (ApprovalCore.needsApproval(DATA_DIR, 'call')) return queueApproval(res, 'call', body);
  const result = await CallCore.placeCall(body, { env: numbersEnv() });
  if (!result.ok) {
    if (result.billing) invalidateHealth();
    return sendJson(res, result.status, Object.assign({
      error: result.error,
      code: result.code,
      missing: result.missing || undefined,
      plan: result.plan || undefined,
    }, failureExtra(result)));
  }
  const record = rememberCall(result.call);
  return sendJson(res, 200, { ok: true, call: publicCall(record) });
}
async function handleCallEnd(req, res) {
  if (!rateLimit(req, 20)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  const sid = String((body && body.sid) || '');
  const result = await CallCore.endCall(sid, { env: numbersEnv() });
  if (!result.ok) return sendJson(res, result.status, Object.assign({ error: result.error, code: result.code }, failureExtra(result)));
  const list = loadCalls();
  const idx = list.findIndex((c) => c.sid === sid);
  if (idx >= 0) { list[idx] = Object.assign({}, list[idx], { status: result.status, endedAt: Date.now() }); saveCalls(list); }
  return sendJson(res, 200, { ok: true, sid, status: result.status });
}
async function handleCallRefresh(req, res) {
  if (!rateLimit(req, 30, 'calls-refresh')) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  const sid = String((body && body.sid) || '');
  const result = await CallCore.fetchCallStatus(sid, { env: numbersEnv() });
  if (!result.ok) return sendJson(res, result.status, Object.assign({ error: result.error, code: result.code }, failureExtra(result)));
  const list = loadCalls();
  const idx = list.findIndex((c) => c.sid === sid);
  let record = null;
  if (idx >= 0) {
    const terminal = !CallCore.LIVE_STATUSES.has(result.status);
    record = Object.assign({}, list[idx], {
      status: result.status,
      duration: result.duration,
      answeredBy: result.answeredBy,
      endedAt: terminal ? (list[idx].endedAt || Date.now()) : null,
    });
    list[idx] = record;
    saveCalls(list);
  }
  return sendJson(res, 200, {
    ok: true,
    sid,
    status: result.status,
    duration: result.duration,
    answeredBy: result.answeredBy,
    call: record ? publicCall(record) : undefined,
  });
}
async function handleCallClear(req, res) {
  if (!rateLimit(req, 10, 'calls-clear')) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  saveCalls([]);
  return sendJson(res, 200, { ok: true, calls: [] });
}

/* ---------- Veyora Mail: email on NorthD's own domain ---------- */
const MAIL_FILE = path.join(DATA_DIR, 'mail.json');
function loadMail() {
  try { const a = JSON.parse(fs.readFileSync(MAIL_FILE, 'utf8')); return { sent: Array.isArray(a.sent) ? a.sent : [], inbox: Array.isArray(a.inbox) ? a.inbox : [] }; }
  catch { return { sent: [], inbox: [] }; }
}
function saveMail(store) {
  try {
    fs.mkdirSync(path.dirname(MAIL_FILE), { recursive: true });
    fs.writeFileSync(MAIL_FILE, JSON.stringify({ sent: store.sent.slice(0, 200), inbox: store.inbox.slice(0, 200) }, null, 2));
  } catch { /* history is best-effort */ }
}
function publicMailRecord(record) {
  return {
    id: record.id,
    from: record.from || '',
    fromName: record.fromName || '',
    to: Array.isArray(record.to) ? record.to : [],
    subject: record.subject || '',
    bodyPreview: record.bodyPreview || '',
    text: record.text || undefined,
    status: record.status || 'sent',
    provider: record.provider || '',
    agent: record.agent || 'veyora',
    createdAt: record.createdAt || 0,
  };
}
function rememberSent(message) {
  const store = loadMail();
  const record = {
    id: randomUUID(),
    from: message.from || '',
    fromName: message.fromName || '',
    to: Array.isArray(message.to) ? message.to : [],
    subject: message.subject || '',
    bodyPreview: message.bodyPreview || '',
    status: 'sent',
    provider: message.provider || '',
    agent: message.agent || 'veyora',
    createdAt: message.createdAt || Date.now(),
  };
  store.sent.unshift(record);
  saveMail(store);
  return record;
}
async function handleMailStatus(req, res) {
  return sendJson(res, 200, MailCore.publicStatus(process.env));
}
async function handleMailList(req, res) {
  const store = loadMail();
  return sendJson(res, 200, { sent: store.sent.map(publicMailRecord), inbox: store.inbox.map(publicMailRecord) });
}
async function handleMailCreate(req, res) {
  if (!rateLimit(req, 10, 'mail-send')) return sendJson(res, 429, { error: 'Rate limit exceeded. Wait a minute before sending more email.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  if (body && body.preview === true) {
    const preview = MailCore.previewMail(body, process.env);
    if (!preview.ok) return sendJson(res, preview.status, { error: preview.error, code: preview.code, missing: preview.missing || undefined, domainError: preview.domainError || undefined, plan: preview.plan || undefined });
    return sendJson(res, 200, { ok: true, preview: true, needsConfirm: true, plan: preview.plan });
  }
  if (ApprovalCore.needsApproval(DATA_DIR, 'mail')) return queueApproval(res, 'mail', body);
  const result = await MailCore.sendMail(body, { env: process.env });
  if (!result.ok) {
    return sendJson(res, result.status, { error: result.error, code: result.code, missing: result.missing || undefined, domainError: result.domainError || undefined, plan: result.plan || undefined });
  }
  const record = rememberSent(result.message);
  return sendJson(res, 200, { ok: true, message: publicMailRecord(record) });
}
async function handleMailInbound(req, res) {
  if (!rateLimit(req, 30, 'mail-inbound')) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  let body;
  try { body = await readBody(req); } catch (err) { return sendJson(res, 400, { error: err.message }); }
  const secret = String(process.env.NORTHD_MAIL_WEBHOOK_SECRET || '').trim();
  const provided = String((req.headers['x-northd-mail-secret'] || (body && body.secret) || '')).trim();
  if (secret) {
    const a = Buffer.from(secret), b = Buffer.from(provided);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return sendJson(res, 401, { error: 'Invalid webhook secret' });
    }
  }
  const checked = MailCore.validateInbound(body);
  if (!checked.ok) return sendJson(res, checked.status, { error: checked.error, code: checked.code });
  const store = loadMail();
  const record = {
    id: randomUUID(),
    from: checked.value.from,
    to: checked.value.to,
    subject: checked.value.subject,
    bodyPreview: checked.value.text.slice(0, 240),
    text: checked.value.text,
    status: 'received',
    provider: String((body && body.provider) || 'webhook').slice(0, 40),
    agent: 'veyora',
    createdAt: Date.now(),
  };
  store.inbox.unshift(record);
  saveMail(store);
  return sendJson(res, 200, { ok: true, id: record.id });
}
async function handleMailClear(req, res) {
  if (!rateLimit(req, 10, 'mail-clear')) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  saveMail({ sent: [], inbox: [] });
  return sendJson(res, 200, { ok: true, sent: [], inbox: [] });
}

/* ---------- Veyora: agents, skills, routines, approvals ---------- */
// One shared agent store for the whole server (the request handler uses it for
// /api/veyora/agent, and the routine runner + /api/chat read the same files).
const AGENT_STORE = AgentCore.createAgentStore({
  dataDir: DATA_DIR,
  seedDir: path.join(ROOT, 'NorthD', 'veyora', 'agents'),
  veyoraDir: path.join(ROOT, 'NorthD', 'veyora'),
});
// System prompt for an agent: identity, soul, memory and its saved skills.
function veyoraSystemPromptFor(agentId, { memoryMax = 4000 } = {}) {
  const id = AgentCore.validId(agentId) ? agentId : 'veyora';
  const agent = AGENT_STORE.get(id) || AGENT_STORE.get('veyora');
  if (!agent) return '';
  const memory = String(agent.memory || '').trim();
  const skills = SkillCore.promptFor(DATA_DIR, id);
  return [
    `You are ${agent.name || 'Veyora'}, a NorthD agent.`,
    String(agent.identity || '').trim(),
    String(agent.soul || '').trim(),
    memory ? 'Persistent memory (carry across jobs):\n' + (memory.length > memoryMax ? memory.slice(0, memoryMax) + '\n…' : memory) : '',
    skills,
  ].filter((s) => s && String(s).trim()).join('\n\n');
}
// One chat completion against a server-side provider (default: the free
// Pollinations model). Used by routines and by any server-side Veyora task.
async function chatComplete(messages, { providerId, upstreamModel } = {}) {
  const wanted = String(providerId || process.env.NORTHD_ROUTINE_PROVIDER || 'pollinations');
  const id = PROVIDERS[wanted] ? wanted : 'pollinations';
  const provider = PROVIDERS[id];
  if (!provider.key && !provider.optionalKey) {
    const err = new Error(`No ${id} API key is configured on the server.`);
    err.code = 'no_provider_key';
    throw err;
  }
  const model = String(upstreamModel || provider.model || '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  try {
    return await (id === 'openai' || id === 'pollinations'
      ? callOpenAI(provider, messages, model, controller.signal)
      : id === 'anthropic'
        ? callAnthropic(provider, messages, model, controller.signal)
        : callGoogle(provider, messages, model, controller.signal));
  } finally {
    clearTimeout(timeout);
  }
}
// When a side-effect action is set to "ask first", queue it and reply 428.
function queueApproval(res, action, body) {
  const payload = Object.assign({}, body && typeof body === 'object' ? body : {});
  delete payload.token;
  delete payload.approvalId;
  const wantedAgent = String(payload.agent || '').trim();
  const agent = AgentCore.validId(wantedAgent) ? wantedAgent : 'veyora';
  const approval = ApprovalCore.request(DATA_DIR, {
    action,
    summary: ApprovalCore.summaryFor(action, payload),
    payload,
    agent,
    source: payload.via === 'veyora' ? 'veyora' : 'ui',
  });
  if (!approval) return sendJson(res, 400, { error: 'Unknown approval action', code: 'bad_action' });
  return sendJson(res, 428, { ok: false, code: 'approval_required', error: `Waiting for your approval: ${approval.summary}`, approval });
}
// Run an approved action once and return the same payload the direct endpoint would.
async function executeApproval(action, payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (action === 'call') {
    const result = await CallCore.placeCall(Object.assign({}, applyAgentCallDefaults(p), { confirm: true }), { env: numbersEnv() });
    if (!result.ok) {
      if (result.billing) invalidateHealth();
      return { status: result.status || 502, json: Object.assign({ ok: false, error: result.error, code: result.code, missing: result.missing || undefined, plan: result.plan || undefined }, failureExtra(result)) };
    }
    const record = rememberCall(result.call);
    return { status: 200, json: { ok: true, call: publicCall(record) } };
  }
  if (action === 'mail') {
    const result = await MailCore.sendMail(Object.assign({}, p, { confirm: true }), { env: process.env });
    if (!result.ok) {
      return { status: result.status || 502, json: { ok: false, error: result.error, code: result.code, missing: result.missing || undefined, domainError: result.domainError || undefined, plan: result.plan || undefined } };
    }
    const record = rememberSent(result.message);
    return { status: 200, json: { ok: true, message: publicMailRecord(record) } };
  }
  if (action === 'whatsapp') {
    const r = await CallCore.sendWhatsApp(Object.assign({}, p, { confirm: true }), { env: process.env });
    if (!r.ok) return { status: r.status || 502, json: { ok: false, error: r.error, code: r.code, missing: r.missing, plan: r.plan, link: r.link } };
    return { status: 200, json: { ok: true, to: r.to, toMasked: r.toMasked, id: r.id, link: r.link } };
  }
  if (action === 'buy_number') {
    const r = await CallCore.buyNumber(Object.assign({}, p, { confirm: true }), { env: process.env });
    if (!r.ok) return { status: r.status || 502, json: Object.assign({ ok: false, error: r.error, code: r.code, missing: r.missing, plan: r.plan }, failureExtra(r)) };
    invalidateHealth();
    const list = loadNumbers();
    if (!list.some((n) => n.number === r.number.number)) list.unshift({ sid: r.number.sid, number: r.number.number, friendlyName: r.number.friendlyName, locality: r.number.locality, region: r.number.region, country: r.number.country, capabilities: r.number.capabilities, boughtAt: Date.now() });
    saveNumbers(list);
    return { status: 200, json: { ok: true, number: r.number, owned: loadNumbers(), callerId: numbersEnv().TWILIO_FROM_NUMBER === r.number.number } };
  }
  if (action === 'release_number') {
    const r = await CallCore.releaseNumber(p.sid, { env: process.env, confirm: true });
    if (!r.ok) return { status: r.status || 502, json: Object.assign({ ok: false, error: r.error, code: r.code, missing: r.missing }, failureExtra(r)) };
    invalidateHealth();
    saveNumbers(loadNumbers().filter((n) => n.sid !== r.sid));
    return { status: 200, json: { ok: true, sid: r.sid, owned: loadNumbers() } };
  }
  if (action === 'shell') {
    const command = String(p.command || '').trim();
    if (!command) return { status: 400, json: { ok: false, error: 'command must be a non-empty string' } };
    const timeoutMs = Math.max(1000, Math.min(120000, Number(p.timeoutMs) || 15000));
    if (p.computerId) {
      const c = CloudCore.getComputer(DATA_DIR, String(p.computerId));
      if (!c) return { status: 404, json: { ok: false, error: 'Unknown cloud computer' } };
      const meta = CloudCore.COMPUTER_TYPES[c.type] || CloudCore.COMPUTER_TYPES.linux;
      if (!shellExists(meta.shell)) return { status: 409, json: { ok: false, error: `No ${meta.shell} on this host, so a ${meta.label} computer cannot run commands here.` } };
      const workspace = CloudCore.ensureWorkspace(DATA_DIR, c.id);
      const env = { ...process.env, NORTHD_HOME: workspace, HOME: workspace };
      const r = await runCloudCommand(command, { shell: meta.shell, timeoutMs, cwd: workspace, env });
      return { status: 200, json: Object.assign({}, r, { computerId: c.id, workspace: c.workspace || `computers/${c.id}/workspace`, cwd: workspace }) };
    }
    const shell = ['bash', 'zsh', 'sh'].includes(p.shell) ? p.shell : 'bash';
    const r = await runCloudCommand(command, { shell, timeoutMs });
    return { status: 200, json: r };
  }
  return { status: 400, json: { ok: false, error: 'Unknown approval action' } };
}
// Server-side routine runner: runs in the background while the server is up,
// so routines fire even when no browser has NorthD open.
const routineRunning = new Set();
async function runVeyoraRoutine(id, { trigger = 'manual' } = {}) {
  if (routineRunning.has(id)) return { ok: false, status: 409, error: 'This routine is already running.', code: 'already_running' };
  const routine = RoutineCore.load(DATA_DIR).find((r) => r.id === id);
  if (!routine) return { ok: false, status: 404, error: 'routine not found', code: 'not_found' };
  routineRunning.add(id);
  try {
    const agentId = RoutineCore.sanitizeAgent(routine.agent);
    let skillBlock = '';
    if (routine.skill) {
      const sk = SkillCore.get(DATA_DIR, routine.skill);
      if (sk) skillBlock = `Follow this saved skill:\n### ${sk.name}${sk.description ? ' — ' + sk.description : ''}\n${sk.steps}`;
    }
    const system = [
      veyoraSystemPromptFor(agentId),
      skillBlock,
      `This is a scheduled routine named "${routine.name}". Do the work and reply with the result the person should see. Today is ${new Date().toISOString().slice(0, 10)}.`,
    ].filter((x) => x && String(x).trim()).join('\n\n');
    let output = '';
    try {
      output = String(await chatComplete([{ role: 'system', content: system }, { role: 'user', content: routine.prompt }]) || '').trim();
    } catch (err) {
      const msg = err && err.name === 'AbortError' ? 'The model request timed out.' : ((err && err.message) || 'Model request failed');
      const failed = RoutineCore.markRun(DATA_DIR, id, { ok: false, error: msg });
      return { ok: false, status: 502, error: msg, code: 'provider_error', routine: failed };
    }
    if (!output) output = '(the model returned an empty answer)';
    let delivered = false, deliveryError = '';
    if (routine.deliver === 'mail' && routine.deliverTo) {
      try {
        const sent = await MailCore.sendMail({ to: routine.deliverTo, subject: `Veyora routine: ${routine.name}`, body: output, agent: agentId, confirm: true }, { env: process.env });
        if (sent.ok) { rememberSent(sent.message); delivered = true; }
        else deliveryError = 'Email delivery failed: ' + (sent.error || 'unknown error');
      } catch (err) { deliveryError = 'Email delivery failed: ' + ((err && err.message) || 'unknown error'); }
    }
    const updated = RoutineCore.markRun(DATA_DIR, id, { ok: true, output, note: deliveryError ? `Email delivery failed: ${deliveryError}` : '' });
    // Remember the run in the agent's memory.md (best-effort, bounded).
    try {
      const cur = AGENT_STORE.get(agentId);
      if (cur) {
        const entry = `\n\n## ${new Date().toISOString().slice(0, 10)} — routine: ${routine.name}\n${output.replace(/\s+/g, ' ').slice(0, 300)}`;
        const nextMemory = String(cur.memory || '') + entry;
        AGENT_STORE.saveFile(agentId, 'memory', nextMemory.length > 200000 ? nextMemory.slice(-200000) : nextMemory);
      }
    } catch { /* memory is best-effort */ }
    return { ok: true, status: 200, routine: updated, delivered, deliveryError: deliveryError || undefined, trigger };
  } finally {
    routineRunning.delete(id);
  }
}
let routineTimer = null;
function startRoutineRunner() {
  if (routineTimer) return;
  if (String(process.env.NORTHD_ROUTINE_RUNNER || '') === '0') return;
  routineTimer = setInterval(async () => {
    let due = [];
    try { due = RoutineCore.due(DATA_DIR); } catch { due = []; }
    for (const r of due) {
      if (routineRunning.has(r.id)) continue;
      try { await runVeyoraRoutine(r.id, { trigger: 'schedule' }); } catch { /* keep the timer alive */ }
    }
  }, 20000);
  if (routineTimer.unref) routineTimer.unref();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  // Legacy route alias: clients built before the Veyra -> Veyora rename still
  // call /api/veyra/*. Rewrite them onto the canonical /api/veyora/* paths so
  // every handler below answers to both names.
  if (url.pathname === '/api/veyra' || url.pathname.startsWith('/api/veyra/')) {
    url.pathname = '/api/veyora' + url.pathname.slice('/api/veyra'.length);
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-northd-mail-secret',
    });
    return res.end();
  }

  if (req.method === 'GET' && (url.pathname === '/api/status' || url.pathname === '/api/config')) {
    const veyoraStatus = {
      routines: RoutineCore.load(DATA_DIR).length,
      skills: SkillCore.list(DATA_DIR).length,
      pendingApprovals: ApprovalCore.load(DATA_DIR).pending.filter((p) => p.status === 'pending').length,
      approvalRules: ApprovalCore.getRules(DATA_DIR),
    };
    return sendJson(res, 200, {
      ok: true,
      providers: {
        pollinations: { configured: true, model: PROVIDERS.pollinations.model, note: 'Free no-key model; optional POLLINATIONS_API_KEY raises limits.' },
        openai: { configured: Boolean(PROVIDERS.openai.key), model: PROVIDERS.openai.model },
        anthropic: { configured: Boolean(PROVIDERS.anthropic.key), model: PROVIDERS.anthropic.model },
        google: { configured: Boolean(PROVIDERS.google.key), model: PROVIDERS.google.model },
      },
      calls: CallCore.publicStatus(numbersEnv()),
      mail: MailCore.publicStatus(process.env),
      veyora: veyoraStatus,
      // Legacy alias: clients from before the rename read status.veyra.
      veyra: veyoraStatus,
      agpt: { deployed: false, note: 'AGPT is Pixel Arts\u2019 internal model family; deployment is not part of this prototype.' },
    });
  }

  if (req.method === 'GET' && url.pathname === '/publish') {
    const manifestPath = path.join(ROOT, 'website', 'downloads.json');
    return fs.readFile(manifestPath, (err, data) => {
      if (err) return sendJson(res, 404, { error: 'No manifest yet — run scripts/build-and-publish.js' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  }

  if (req.method === 'GET' && url.pathname === '/downloads.json') {
    const manifest = path.join(ROOT, 'website', 'downloads.json');
    return fs.readFile(manifest, (err, data) => {
      if (err) return sendJson(res, 404, { error: 'No manifest yet' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  }

  if (req.method === 'GET' && url.pathname.startsWith('/downloads/')) {
    let name;
    try { name = decodeURIComponent(url.pathname.slice('/downloads/'.length)); }
    catch { return sendJson(res, 400, { error: 'Bad URL encoding' }); }
    const file = path.resolve(ARTIFACTS, name);
    if (file !== ARTIFACTS && !file.startsWith(ARTIFACTS + path.sep)) return sendJson(res, 403, { error: 'Forbidden' });
    return fs.readFile(file, (err, data) => {
      if (err) return sendJson(res, 404, { error: 'Not found' });
      const ext = path.extname(file).toLowerCase();
      const type = ext === '.dmg' ? 'application/x-apple-diskimage'
        : ext === '.zip' ? 'application/zip'
        : ext === '.app' ? 'application/x-apple-app' : 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': data.length,
        'Content-Disposition': `attachment; filename="${path.basename(file)}"`,
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  }

  // Veyora agents: per-deployment store in DATA_DIR, seeded from NorthD/veyora.
  // People create their own agents from the UI, ClickGPT commands, or by
  // asking Veyora; agents remember who created them and built-ins can't be deleted.
  const VEYORA_STORE = AGENT_STORE;
  function veOwner(data, urlObj) {
    const token = String((data && data.token) || (urlObj && urlObj.searchParams.get('token')) || '').trim();
    if (!token) return 'local';
    const u = getSessionUser(loadAuth(), token);
    return u ? u.username : 'local';
  }
  function veFail(res, r) {
    const payload = { error: r.error || 'Agent request failed' };
    if (r.code) payload.code = r.code;
    return sendJson(res, r.status || 400, payload);
  }
  if (req.method === 'GET' && url.pathname === '/api/veyora/agents') {
    return sendJson(res, 200, VEYORA_STORE.list());
  }
  if (req.method === 'GET' && url.pathname === '/api/veyora/agent') {
    const id = new URLSearchParams(url.search).get('agent') || 'veyora';
    if (!AgentCore.validId(id)) return sendJson(res, 400, { error: 'bad agent id' });
    const agent = VEYORA_STORE.get(id);
    if (!agent) return sendJson(res, 404, { error: 'unknown agent' });
    return sendJson(res, 200, agent);
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/agent') {
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const agent = String((data && data.agent) || 'veyora'), name = data && data.name, content = data && data.content;
    const r = VEYORA_STORE.saveFile(agent, name, content, { owner: veOwner(data, url) });
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, agent: r.agent, name: r.name });
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/agents') {
    if (!rateLimit(req, 60, 'agents-create')) return sendJson(res, 429, { error: 'Too many agent changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const r = VEYORA_STORE.create({
      id: data && data.id,
      name: data && data.name,
      description: data && data.description,
      persona: data && (data.persona != null ? data.persona : data.identity),
      voice: data && data.voice,
      language: data && data.language,
      creator: data && data.creator === 'veyora' ? 'veyora' : 'user',
      owner: veOwner(data, url),
    });
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 201, { ok: true, id: r.agent.id, agent: r.agent });
  }
  if (req.method === 'POST' && /^\/api\/veyora\/agents\/[^/]+\/update$/.test(url.pathname)) {
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    if (!rateLimit(req, 60, 'agents-update')) return sendJson(res, 429, { error: 'Too many agent changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const r = VEYORA_STORE.updateMeta(id, { name: data && data.name, description: data && data.description, voice: data && data.voice, language: data && data.language }, { owner: veOwner(data, url) });
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, agent: r.agent });
  }
  if (req.method === 'DELETE' && /^\/api\/veyora\/agents\/[^/]+$/.test(url.pathname)) {
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    if (!rateLimit(req, 60, 'agents-delete')) return sendJson(res, 429, { error: 'Too many agent changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { data = {}; }
    const r = VEYORA_STORE.remove(id, { owner: veOwner(data, url) });
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, id: r.id });
  }
  // ---- Veyora routines: server-side schedules that run while the app is closed ----
  if (req.method === 'GET' && url.pathname === '/api/veyora/routines') {
    const now = Date.now();
    return sendJson(res, 200, { routines: RoutineCore.load(DATA_DIR).map((r) => RoutineCore.publicRoutine(r, now)), running: Array.from(routineRunning) });
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/routines') {
    if (!rateLimit(req, 30, 'routines')) return sendJson(res, 429, { error: 'Too many routine changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    if (data && data.agent != null && !VEYORA_STORE.get(RoutineCore.sanitizeAgent(data.agent))) return sendJson(res, 404, { error: 'unknown agent', code: 'not_found' });
    if (data && data.skill) {
      const sk = SkillCore.get(DATA_DIR, String(data.skill));
      if (!sk) return sendJson(res, 400, { error: 'unknown skill', code: 'unknown_skill' });
    }
    const r = RoutineCore.create(DATA_DIR, data || {});
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 201, { ok: true, routine: r.routine });
  }
  if (req.method === 'POST' && /^\/api\/veyora\/routines\/[^/]+\/update$/.test(url.pathname)) {
    if (!rateLimit(req, 60, 'routines-update')) return sendJson(res, 429, { error: 'Too many routine changes. Wait a minute and try again.', code: 'rate_limited' });
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    if (data && data.skill) {
      const sk = SkillCore.get(DATA_DIR, String(data.skill));
      if (!sk) return sendJson(res, 400, { error: 'unknown skill', code: 'unknown_skill' });
    }
    const r = RoutineCore.update(DATA_DIR, id, data || {});
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, routine: r.routine });
  }
  if (req.method === 'DELETE' && /^\/api\/veyora\/routines\/[^/]+$/.test(url.pathname)) {
    if (!rateLimit(req, 60, 'routines-delete')) return sendJson(res, 429, { error: 'Too many routine changes. Wait a minute and try again.', code: 'rate_limited' });
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    const r = RoutineCore.remove(DATA_DIR, id);
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, id: r.id });
  }
  if (req.method === 'POST' && /^\/api\/veyora\/routines\/[^/]+\/run$/.test(url.pathname)) {
    if (!rateLimit(req, 20, 'routines-run')) return sendJson(res, 429, { error: 'Too many routine runs. Wait a minute and try again.', code: 'rate_limited' });
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    if (!RoutineCore.validId(id)) return sendJson(res, 400, { error: 'bad routine id', code: 'bad_id' });
    try { await readBody(req); } catch (e) { /* body is optional for run-now */ }
    const r = await runVeyoraRoutine(id, { trigger: 'manual' });
    if (!r.ok) return sendJson(res, r.status || 502, { ok: false, error: r.error, code: r.code, routine: r.routine });
    return sendJson(res, 200, { ok: true, routine: r.routine, delivered: r.delivered, deliveryError: r.deliveryError });
  }
  // ---- Veyora skills: saved procedures an agent follows when they apply ----
  if (req.method === 'GET' && url.pathname === '/api/veyora/skills') {
    const agent = url.searchParams.get('agent') || '';
    return sendJson(res, 200, { skills: SkillCore.list(DATA_DIR, agent || undefined), agents: VEYORA_STORE.list().map((a) => ({ id: a.id, name: a.name })) });
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/skills') {
    if (!rateLimit(req, 60, 'skills')) return sendJson(res, 429, { error: 'Too many skill changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const agent = SkillCore.sanitizeAgent(data && data.agent);
    if (!VEYORA_STORE.get(agent)) return sendJson(res, 404, { error: 'unknown agent', code: 'not_found' });
    const r = SkillCore.create(DATA_DIR, Object.assign({}, data || {}, { agent }));
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 201, { ok: true, skill: r.skill });
  }
  if (req.method === 'POST' && /^\/api\/veyora\/skills\/[^/]+\/update$/.test(url.pathname)) {
    if (!rateLimit(req, 60, 'skills-update')) return sendJson(res, 429, { error: 'Too many skill changes. Wait a minute and try again.', code: 'rate_limited' });
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const r = SkillCore.update(DATA_DIR, id, data || {});
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, skill: r.skill });
  }
  if (req.method === 'DELETE' && /^\/api\/veyora\/skills\/[^/]+$/.test(url.pathname)) {
    if (!rateLimit(req, 60, 'skills-delete')) return sendJson(res, 429, { error: 'Too many skill changes. Wait a minute and try again.', code: 'rate_limited' });
    const id = decodeURIComponent(url.pathname.split('/')[4] || '');
    const r = SkillCore.remove(DATA_DIR, id);
    if (!r.ok) return veFail(res, r);
    return sendJson(res, 200, { ok: true, id: r.id });
  }
  // ---- Veyora approvals: ask-first rules and the queue of actions waiting ----
  if (req.method === 'GET' && url.pathname === '/api/veyora/approvals') {
    return sendJson(res, 200, { rules: ApprovalCore.getRules(DATA_DIR), actions: ApprovalCore.ACTIONS, pending: ApprovalCore.listPending(DATA_DIR) });
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/approvals/rules') {
    if (!rateLimit(req, 60, 'approval-rules')) return sendJson(res, 429, { error: 'Too many changes. Wait a minute and try again.', code: 'rate_limited' });
    let data = null; try { data = await readBody(req); } catch (e) { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const r = ApprovalCore.setRules(DATA_DIR, data || {});
    return sendJson(res, 200, { ok: true, rules: r.rules });
  }
  if (req.method === 'POST' && /^\/api\/veyora\/approvals\/[^/]+\/(approve|deny)$/.test(url.pathname)) {
    if (!rateLimit(req, 60, 'approvals')) return sendJson(res, 429, { error: 'Too many approval actions. Wait a minute and try again.', code: 'rate_limited' });
    const parts = url.pathname.split('/');
    const id = decodeURIComponent(parts[4] || '');
    const decision = parts[5];
    const d = ApprovalCore.decide(DATA_DIR, id, decision);
    if (!d.ok) return sendJson(res, d.status || 400, { ok: false, error: d.error, code: d.code, approval: d.approval });
    if (decision === 'deny') return sendJson(res, 200, { ok: true, approval: d.approval });
    let result;
    try { result = await executeApproval(d.approval.action, d.approval.payload); }
    catch (err) { result = { status: 502, json: { ok: false, error: (err && err.message) || 'The approved action failed.', code: 'action_failed' } }; }
    return sendJson(res, 200, { ok: true, approval: d.approval, result: result.json, resultStatus: result.status });
  }
  if (req.method === 'POST' && url.pathname === '/api/veyora/approvals/clear') {
    const r = ApprovalCore.clearDecided(DATA_DIR);
    return sendJson(res, 200, { ok: true, removed: r.removed, pending: r.pending });
  }

  if (req.method === 'POST' && url.pathname === '/api/auth/register') {
    if (!rateLimit(req, 20)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
    let body = ''; for await (const c of req) body += c;
    let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const username = String((data && data.username) || '').trim().toLowerCase();
    const password = String((data && data.password) || '');
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return sendJson(res, 400, { error: 'username: 3-32 chars [a-z0-9_.-]' });
    if (password.length < 6) return sendJson(res, 400, { error: 'password min 6 chars' });
    if (loginLimited('reg|' + (req.socket.remoteAddress || ''))) return sendJson(res, 429, { error: 'Too many attempts' });
    const auth = loadAuth();
    if (findUser(auth, username)) return sendJson(res, 409, { error: 'username taken' });
    const { salt, hash } = AuthCore.hashPassword(password);
    auth.users[username] = { salt, hash };
    const token = createSession(auth, username);
    saveAuth(auth);
    return sendJson(res, 200, { ok: true, token, username });
  }
  if (req.method === 'POST' && url.pathname === '/api/auth/login') {
    if (!rateLimit(req, 20)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
    let body = ''; for await (const c of req) body += c;
    let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const username = String((data && data.username) || '').trim().toLowerCase();
    const password = String((data && data.password) || '');
    if (loginLimited('login|' + username + '|' + (req.socket.remoteAddress || ''))) return sendJson(res, 429, { error: 'Too many attempts' });
    const auth = loadAuth();
    const u = authenticate(auth, username, password);
    if (!u) return sendJson(res, 401, { error: 'bad credentials' });
    const token = createSession(auth, username);
    saveAuth(auth);
    return sendJson(res, 200, { ok: true, token, username });
  }
  if (req.method === 'GET' && url.pathname === '/api/auth/me') {
    const token = String(url.searchParams.get('token') || '');
    const sess = getSessionUser(loadAuth(), token);
    if (!sess) return sendJson(res, 401, { error: 'login required' });
    return sendJson(res, 200, { ok: true, username: sess.username });
  }

  if (req.method === 'POST' && url.pathname === '/api/poll/add') {
    if (!rateLimit(req, 30)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
    let body = ''; for await (const c of req) body += c;
    let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const sess = getSessionUser(loadAuth(), String((data && data.token) || ''));
    if (!sess) return sendJson(res, 401, { error: 'login required' });
    const u = String((data && data.url) || '');
    let target; try { target = new URL(u); } catch { return sendJson(res, 400, { error: 'valid url required' }); }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return sendJson(res, 400, { error: 'http(s) only' });
    if (isPrivateHost(target.hostname)) return sendJson(res, 400, { error: 'Local and private-network addresses are blocked.' });
    const intervalMinutes = Math.min(1440, Math.max(1, Number(data && data.intervalMinutes) || 0));
    if (!(intervalMinutes > 0)) return sendJson(res, 400, { error: 'intervalMinutes 1..1440 required' });
    const jobs = loadPollJobs();
    const job = PollCore.normalizeJob(Object.assign({}, data, { userId: sess.username, url: u, intervalMinutes, id: randomUUID(), lastPolledAt: 0 }));
    jobs.push(job); savePollJobs(jobs);
    return sendJson(res, 200, job);
  }
  if (req.method === 'GET' && url.pathname === '/api/poll/list') {
    const sess = getSessionUser(loadAuth(), String(url.searchParams.get('token') || ''));
    if (!sess) return sendJson(res, 401, { error: 'login required' });
    return sendJson(res, 200, loadPollJobs().filter((j) => j.userId === sess.username));
  }
  if (req.method === 'POST' && url.pathname === '/api/poll/delete') {
    let body = ''; for await (const c of req) body += c;
    let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const sess = getSessionUser(loadAuth(), String((data && data.token) || ''));
    const id = String((data && data.id) || '');
    if (!sess || !id) return sendJson(res, 401, { error: 'login/id required' });
    const jobs = loadPollJobs(); const before = jobs.length;
    savePollJobs(jobs.filter((j) => !(j.userId === sess.username && j.id === id)));
    return sendJson(res, 200, { ok: jobs.length !== before });
  }
  if (req.method === 'POST' && url.pathname === '/api/poll/poll') {
    if (!rateLimit(req, 30)) return sendJson(res, 429, { error: 'Rate limit exceeded.' });
    let body = ''; for await (const c of req) body += c;
    let data; try { data = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad JSON' }); }
    const sess = getSessionUser(loadAuth(), String((data && data.token) || ''));
    const id = String((data && data.id) || '');
    if (!sess || !id) return sendJson(res, 401, { error: 'login/id required' });
    const jobs = loadPollJobs(); const job = jobs.find((j) => j.userId === sess.username && j.id === id);
    if (!job) return sendJson(res, 404, { error: 'not found' });
    const result = await pollJob(job);
    const idx = jobs.findIndex((j) => j.userId === sess.username && j.id === id);
    if (idx >= 0) jobs[idx] = Object.assign({}, jobs[idx], result);
    savePollJobs(jobs);
    return sendJson(res, 200, Object.assign({ id, url: job.url }, result));
  }

  if (req.method === 'POST' && url.pathname === '/api/chat') return handleChat(req, res);
  if (req.method === 'GET' && url.pathname === '/api/calls/status') return handleCallStatus(req, res);
  if (req.method === 'GET' && url.pathname === '/api/calls') return handleCallList(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls') return handleCallCreate(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/end') return handleCallEnd(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/refresh') return handleCallRefresh(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/clear') return handleCallClear(req, res);
  if (req.method === 'GET' && url.pathname === '/api/calls/numbers') return handleNumbersStatus(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/numbers/search') return handleNumbersSearch(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/numbers/buy') return handleNumbersBuy(req, res);
  if (req.method === 'POST' && url.pathname === '/api/calls/numbers/release') return handleNumbersRelease(req, res);
  if (req.method === 'POST' && url.pathname === '/api/whatsapp/preview') return handleWhatsAppPreview(req, res);
  if (req.method === 'POST' && url.pathname === '/api/whatsapp/send') return handleWhatsAppSend(req, res);
  if (req.method === 'GET' && url.pathname === '/api/mail/status') return handleMailStatus(req, res);
  if (req.method === 'GET' && url.pathname === '/api/mail') return handleMailList(req, res);
  if (req.method === 'POST' && url.pathname === '/api/mail') return handleMailCreate(req, res);
  if (req.method === 'POST' && url.pathname === '/api/mail/inbound') return handleMailInbound(req, res);
  if (req.method === 'POST' && url.pathname === '/api/mail/clear') return handleMailClear(req, res);
  if (req.method === 'GET' && url.pathname === '/api/cloud/computers') return handleComputersList(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/computers') return handleComputerCreate(req, res);
  if (req.method === 'GET' && /^\/api\/cloud\/computers\/[^/]+$/.test(url.pathname)) return handleComputerGet(req, res, url);
  if (req.method === 'DELETE' && /^\/api\/cloud\/computers\/[^/]+$/.test(url.pathname)) return handleComputerDelete(req, res, url);
  if (req.method === 'POST' && /^\/api\/cloud\/computers\/[^/]+\/start$/.test(url.pathname)) return handleComputerStart(req, res, url);
  if (req.method === 'POST' && /^\/api\/cloud\/computers\/[^/]+\/stop$/.test(url.pathname)) return handleComputerStop(req, res, url);
  if (req.method === 'POST' && /^\/api\/cloud\/computers\/[^/]+\/run$/.test(url.pathname)) return handleComputerRun(req, res, url);
  if (req.method === 'GET' && /^\/api\/cloud\/computers\/[^/]+\/files$/.test(url.pathname)) return handleComputerFiles(req, res, url);
  if (req.method === 'GET' && /^\/api\/cloud\/computers\/[^/]+\/file$/.test(url.pathname)) return handleComputerFileRead(req, res, url);
  if (req.method === 'POST' && /^\/api\/cloud\/computers\/[^/]+\/file$/.test(url.pathname)) return handleComputerFileWrite(req, res, url);
  if (req.method === 'POST' && url.pathname === '/api/fetch') return handleFetch(req, res);
  if (req.method === 'POST' && url.pathname === '/api/proxy') return handleProxy(req, res);
  if (req.method === 'POST' && url.pathname === '/api/search') return handleSearch(req, res);
  if (req.method === 'GET' && url.pathname === '/api/view') return handleView(req, res);
  if (req.method === 'GET' && url.pathname === '/api/title') return handleTitle(req, res);
  if (req.method === 'POST' && url.pathname === '/api/terminal/sessions') return handleTerminalCreate(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/run') return handleCloudRun(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/sandbox/run') return handleSandboxRun(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/sandbox/stream') return handleSandboxStream(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/run-vm') return handleCloudRunVm(req, res);
  if (req.method === 'POST' && url.pathname === '/api/os/wallpaper') return handleOsWallpaper(req, res);
  if (req.method === 'GET' && url.pathname === '/api/cloud/vms') return handleCloudVmsList(req, res);
  if (req.method === 'GET' && url.pathname === '/api/cloud/files') return handleCloudFiles(req, res, url);
  if (req.method === 'GET' && url.pathname === '/api/cloud/file') return handleCloudFiles(req, res, url);
  if (req.method === 'POST' && url.pathname === '/api/cloud/file') return handleCloudFileWrite(req, res);
  if (req.method === 'GET' && url.pathname === '/api/cloud/types') return handleCloudTypes(req, res);
  if (req.method === 'POST' && url.pathname === '/api/cloud/vms') return handleCloudVmCreate(req, res);
  if (req.method === 'POST' && /^\/api\/cloud\/vms\/([^/]+)\/input$/.test(url.pathname)) return handleCloudVmInput(req, res, url);
  if (req.method === 'POST' && /^\/api\/cloud\/vms\/([^/]+)\/kill$/.test(url.pathname)) return handleCloudVmKill(req, res, url);
  if (req.method === 'GET' && /^\/api\/cloud\/vms\/([^/]+)\/output$/.test(url.pathname)) return handleCloudVmOutput(req, res, url);
  if (req.method === 'POST' && /^\/api\/terminal\/sessions\/[^/]+\/input$/.test(url.pathname)) return handleTerminalInput(req, res, url);
  if (req.method === 'POST' && /^\/api\/terminal\/sessions\/[^/]+\/kill$/.test(url.pathname)) return handleTerminalKill(req, res, url);
  if (req.method === 'GET' && /^\/api\/terminal\/sessions\/[^/]+\/output$/.test(url.pathname)) return handleTerminalOutput(req, res, url);

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const browserIndex = path.join(ROOT, 'NorthD', 'index.html');
      if (fs.existsSync(browserIndex)) {
        fs.readFile(browserIndex, (err, data) => {
          if (err) return serveStatic(req, res, url);
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
          res.end(data);
        });
        return;
      }
    }
    return serveStatic(req, res, url);
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
});

const HOST = process.env.HOST || (process.env.CODESPACES ? '0.0.0.0' : '127.0.0.1');
server.listen(PORT, HOST, () => {
  console.log(`Pixel Arts prototype running at http://localhost:${PORT}`);
  console.log('AhmadGPT: /AhmadGPT/   NorthD: /NorthD/');
  console.log('Providers:', Object.entries(PROVIDERS)
    .filter(([, p]) => p.key || p.optionalKey)
    .map(([k]) => k)
    .join(', ') || 'none configured');
  console.log('Outbound calls:', CallCore.publicStatus(process.env).configured ? 'ready (Twilio)' : 'not configured');
});
startRoutineRunner();
