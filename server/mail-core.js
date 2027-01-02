'use strict';
/**
 * Veyora Mail core — email on NorthD's own domain, never a consumer mailbox.
 *
 * Veyora sends from a branded address on the configured domain (default
 * `veyora@northd.email`). Consumer mailbox domains such as gmail.com or
 * hotmail.com are refused as the sender domain: the whole point is a real
 * product address, not a personal inbox. Recipients can be any valid address.
 *
 * Two real transports are supported, chosen by environment:
 *   - Resend HTTP API:  RESEND_API_KEY (+ optional RESEND_API_BASE)
 *   - SMTP submission:  SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS
 *                       (+ optional SMTP_SECURE=true for implicit TLS,
 *                        SMTP_TLS=false to skip STARTTLS)
 *
 * Nothing here fakes a send: when credentials or a valid domain are missing,
 * callers get a structured 503 and no history entry is written.
 */
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const { randomUUID } = require('node:crypto');

const DEFAULT_DOMAIN = 'northd.email';
const DEFAULT_LOCAL = 'veyora';
const MAX_SUBJECT = 200;
const MAX_BODY = 20000;
const MAX_RECIPIENTS = 5;
const DEFAULT_RESEND_BASE = 'https://api.resend.com';

// Free consumer mailbox domains. Never allowed as Veyora's own sender domain.
const CONSUMER_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk', 'hotmail.fr', 'hotmail.de', 'hotmail.it', 'hotmail.es',
  'outlook.com', 'outlook.co.uk', 'live.com', 'live.co.uk', 'msn.com',
  'yahoo.com', 'yahoo.co.uk', 'yahoo.fr', 'yahoo.de', 'ymail.com', 'rocketmail.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com',
  'proton.me', 'protonmail.com', 'pm.me', 'tutanota.com', 'tuta.io', 'hey.com', 'fastmail.com',
  'mail.com', 'gmx.com', 'gmx.net', 'gmx.de', 'zoho.com', 'zohomail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'inbox.com',
]);

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

function normalizeDomain(value) {
  let d = String(value == null ? '' : value).trim().toLowerCase();
  d = d.replace(/^@+/, '').replace(/\.+$/, '');
  return DOMAIN_RE.test(d) ? d : '';
}

function isConsumerDomain(domain) {
  return CONSUMER_DOMAINS.has(String(domain || '').trim().toLowerCase());
}

function sanitizeLocal(value) {
  let s = String(value == null ? '' : value).trim().toLowerCase();
  s = s.replace(/[^a-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 64);
  if (!s || !/^[a-z0-9]/.test(s)) return DEFAULT_LOCAL;
  return s;
}

function addressFor(agent, domain) {
  return `${sanitizeLocal(agent)}@${domain || DEFAULT_DOMAIN}`;
}

function displayName(agent) {
  const a = sanitizeLocal(agent);
  // 'veyra' is the pre-rename local part: keep showing the current brand.
  if (a === 'veyora' || a === 'veyra') return 'Veyora';
  return a.charAt(0).toUpperCase() + a.slice(1);
}

// Each agent sends from its own mailbox on the configured domain
// (veyora@domain, support@domain, …), never from a consumer mailbox.
function senderFor(agent, cfg) {
  return `${sanitizeLocal(agent)}@${cfg.domain}`;
}

function sanitizeAgent(value) {
  const a = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(a) ? a : 'veyora';
}

function normalizeEmail(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s || s.length > 254 || /[\r\n]/.test(s)) return '';
  if (!EMAIL_RE.test(s)) return '';
  return s.toLowerCase();
}

function getConfig(env = process.env) {
  const rawDomain = env.NORTHD_MAIL_DOMAIN == null || String(env.NORTHD_MAIL_DOMAIN).trim() === '' ? DEFAULT_DOMAIN : String(env.NORTHD_MAIL_DOMAIN);
  const domain = normalizeDomain(rawDomain);
  const local = sanitizeLocal(env.NORTHD_MAIL_LOCAL || DEFAULT_LOCAL);
  let domainError = '';
  if (!domain) domainError = 'invalid_domain';
  else if (isConsumerDomain(domain)) domainError = 'consumer_domain';
  const address = domain && !domainError ? `${local}@${domain}` : '';
  const resendKey = String(env.RESEND_API_KEY || '').trim();
  const smtpHost = String(env.SMTP_HOST || '').trim();
  const smtpPort = Math.max(1, Math.min(65535, Number(env.SMTP_PORT) || 587));
  const smtpUser = String(env.SMTP_USER || '').trim();
  const smtpPass = String(env.SMTP_PASS || '');
  const smtpSecure = String(env.SMTP_SECURE || '').toLowerCase() === 'true';
  const smtpTls = String(env.SMTP_TLS || '').toLowerCase() !== 'false';
  const provider = resendKey ? 'resend' : (smtpHost ? 'smtp' : '');
  const missing = [];
  if (!resendKey && !smtpHost) missing.push('RESEND_API_KEY');
  if (smtpHost && !resendKey) {
    if (!smtpUser) missing.push('SMTP_USER');
    if (!smtpPass) missing.push('SMTP_PASS');
  }
  if (domainError === 'consumer_domain') missing.push('NORTHD_MAIL_DOMAIN');
  if (domainError === 'invalid_domain') missing.push('NORTHD_MAIL_DOMAIN');
  return {
    provider: provider || 'none',
    domain: domain || rawDomain,
    local,
    address,
    domainError,
    configured: missing.length === 0 && !domainError,
    missing,
    resend: {
      apiKey: resendKey,
      base: String(env.RESEND_API_BASE || DEFAULT_RESEND_BASE).replace(/\/+$/, '') || DEFAULT_RESEND_BASE,
    },
    smtp: { host: smtpHost, port: smtpPort, user: smtpUser, pass: smtpPass, secure: smtpSecure, tls: smtpTls },
  };
}

function setupSteps(domain) {
  const d = domain || DEFAULT_DOMAIN;
  return [
    `Use a domain you control, e.g. ${d} (never gmail.com or hotmail.com).`,
    'Sending with Resend: add the domain in Resend, publish the SPF/DKIM records it shows, then set RESEND_API_KEY.',
    `Sending with SMTP: create a mailbox on ${d} and set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.`,
    `Add DMARC: TXT at _dmarc.${d} = v=DMARC1; p=none; rua=mailto:postmaster@${d}`,
    'Inbound: point your provider\'s inbound webhook to /api/mail/inbound with NORTHD_MAIL_WEBHOOK_SECRET.',
  ];
}

function publicStatus(env = process.env) {
  const cfg = getConfig(env);
  const agentAddress = cfg.address || '';
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    domain: cfg.domain,
    address: agentAddress,
    agents: [{ id: 'veyora', name: 'Veyora', address: agentAddress }],
    missing: cfg.missing,
    domainError: cfg.domainError || null,
    inbound: { configured: Boolean(String(env.NORTHD_MAIL_WEBHOOK_SECRET || '').trim()), endpoint: '/api/mail/inbound' },
    features: { outbound: true, inbound: true, draft: true, customDomainOnly: true },
    setup: setupSteps(cfg.domain),
    note: cfg.domainError === 'consumer_domain'
      ? 'Veyora Mail needs its own domain. Consumer mailboxes like gmail.com or hotmail.com are not allowed — set NORTHD_MAIL_DOMAIN to a domain you own.'
      : cfg.domainError === 'invalid_domain'
        ? 'NORTHD_MAIL_DOMAIN is not a valid domain name. Use a domain you own, e.g. northd.email.'
        : cfg.configured
          ? `Veyora sends from ${agentAddress} on ${cfg.domain}. Every email asks for confirmation before it is sent.`
          : 'Veyora Mail is not configured on the server. Add a domain and an email provider (Resend or SMTP) as listed in README.md, then restart.',
  };
}

function validateMail(input) {
  const body = input && typeof input === 'object' ? input : {};
  const rawTo = Array.isArray(body.to) ? body.to : String(body.to == null ? '' : body.to).split(',');
  const to = [];
  for (const item of rawTo) {
    const raw = String(item == null ? '' : item).trim();
    if (!raw) continue;
    const normalized = normalizeEmail(raw);
    if (!normalized) {
      return { ok: false, status: 400, code: 'invalid_to', error: 'Enter a valid recipient email address, e.g. name@example.com.' };
    }
    if (!to.includes(normalized)) to.push(normalized);
  }
  if (!to.length) {
    return { ok: false, status: 400, code: 'invalid_to', error: 'Enter a recipient email address.' };
  }
  if (to.length > MAX_RECIPIENTS) {
    return { ok: false, status: 400, code: 'too_many_recipients', error: `Send to at most ${MAX_RECIPIENTS} recipients at a time.` };
  }
  const subject = String(body.subject == null ? '' : body.subject).replace(/[\r\n]+/g, ' ').trim();
  if (!subject) {
    return { ok: false, status: 400, code: 'invalid_subject', error: 'Add a subject line.' };
  }
  if (subject.length > MAX_SUBJECT) {
    return { ok: false, status: 400, code: 'subject_too_long', error: `Keep the subject under ${MAX_SUBJECT} characters.` };
  }
  const text = String(body.body != null ? body.body : (body.text != null ? body.text : '')).replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { ok: false, status: 400, code: 'invalid_body', error: 'Write the email body first.' };
  }
  if (text.length > MAX_BODY) {
    return { ok: false, status: 400, code: 'body_too_long', error: `Keep the email under ${MAX_BODY} characters.` };
  }
  return { ok: true, value: { to, subject, body: text, agent: sanitizeAgent(body.agent) } };
}

function planFor(value, cfg) {
  const name = displayName(value.agent);
  const from = cfg.domain ? senderFor(value.agent, cfg) : '';
  return {
    from,
    fromName: name,
    fromHeader: from ? `${name} <${from}>` : '',
    to: value.to,
    subject: value.subject,
    bodyPreview: value.body.slice(0, 240),
    agent: value.agent,
    domain: cfg.domain,
    provider: cfg.provider,
    configured: cfg.configured,
  };
}

function notConfigured(cfg, plan) {
  const why = cfg.domainError === 'consumer_domain'
    ? 'Veyora Mail needs its own domain. Consumer mailboxes like gmail.com or hotmail.com are not allowed. Set NORTHD_MAIL_DOMAIN to a domain you own.'
    : cfg.domainError === 'invalid_domain'
      ? 'NORTHD_MAIL_DOMAIN is not a valid domain name. Use a domain you own, e.g. northd.email.'
      : 'Veyora Mail is not configured on the server. Add a domain and an email provider (RESEND_API_KEY, or SMTP_HOST/SMTP_USER/SMTP_PASS) and restart.';
  return {
    ok: false,
    status: 503,
    code: 'mail_not_configured',
    error: why,
    missing: cfg.missing,
    domainError: cfg.domainError || undefined,
    plan,
  };
}

function previewMail(input, env = process.env) {
  const checked = validateMail(input);
  if (!checked.ok) return { ok: false, status: checked.status, code: checked.code, error: checked.error };
  const cfg = getConfig(env);
  const plan = planFor(checked.value, cfg);
  if (!cfg.configured) return notConfigured(cfg, plan);
  return { ok: true, status: 200, plan, needsConfirm: true };
}

function encodeHeaderWord(value) {
  const s = String(value == null ? '' : value);
  if (/^[\x20-\x7E]*$/.test(s)) return s;
  return `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

function buildMime({ fromName, fromAddr, to, subject, body, date, messageId, domain }) {
  const headers = [
    `From: ${encodeHeaderWord(fromName)} <${fromAddr}>`,
    `To: ${to.join(', ')}`,
    `Subject: ${encodeHeaderWord(subject)}`,
    `Date: ${date}`,
    `Message-ID: <${messageId}@${domain || 'northd.email'}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    'X-Mailer: NorthD Veyora Mail',
  ];
  const b64 = Buffer.from(body, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd();
  return { mime: headers.join('\r\n') + '\r\n\r\n' + b64, messageId: `<${messageId}@${domain || 'northd.email'}>` };
}

function providerMessage(data, fallback) {
  if (!data) return fallback;
  if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  if (data.error && typeof data.error.message === 'string' && data.error.message.trim()) return data.error.message.trim();
  if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
  return fallback;
}

async function sendViaResend(cfg, value, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const fromName = displayName(value.agent);
  const fromAddr = senderFor(value.agent, cfg);
  try {
    const res = await fetchImpl(`${cfg.resend.base}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.resend.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ from: `${fromName} <${fromAddr}>`, to: value.to, subject: value.subject, text: value.body }),
      signal: controller.signal,
    });
    const raw = await res.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!res.ok) {
      return { ok: false, status: 502, code: 'provider_error', providerStatus: res.status, error: `Resend could not send the email: ${providerMessage(data, `HTTP ${res.status}`)}`.slice(0, 400) };
    }
    return { ok: true, id: (data && (data.id || data.message_id)) || null, provider: 'resend' };
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    return { ok: false, status: 502, code: 'provider_error', providerStatus: 0, error: aborted ? 'The email provider timed out.' : `Resend could not be reached: ${String((err && err.message) || err).slice(0, 300)}` };
  } finally {
    clearTimeout(timer);
  }
}

function smtpSend(cfg, value, { timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const date = new Date().toUTCString();
    const fromName = displayName(value.agent);
    const fromAddr = senderFor(value.agent, cfg);
    const { mime, messageId } = buildMime({
      fromName, fromAddr, to: value.to, subject: value.subject, body: value.body,
      date, messageId: randomUUID(), domain: cfg.domain,
    });
    let socket = null;
    let tlsSocket = null;
    let buffer = '';
    let lines = [];
    const waiters = [];
    let settled = false;
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (socket) socket.destroy(); } catch { /* ignore */ }
      resolve(result);
    };
    const fail = (error, code) => finish({ ok: false, status: 502, code: 'provider_error', error: String(error).slice(0, 400), smtpCode: code || 0 });

    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        lines.push(line);
        if (/^\d{3}(?: |$)/.test(line)) {
          const resp = { code: Number(line.slice(0, 3)), text: lines.join('\n'), last: line };
          lines = [];
          const w = waiters.shift();
          if (w) w(resp);
        }
      }
    };
    const attach = (sock) => {
      socket = sock;
      socket.on('data', onData);
      socket.on('error', (err) => fail(`SMTP connection error: ${err.message}`));
      socket.on('close', () => { if (!settled) fail('The mail server closed the connection unexpectedly.'); });
    };
    const read = () => new Promise((res) => waiters.push(res));
    const write = (data) => new Promise((res) => { socket.write(data, 'utf8', () => res()); });
    // Register the response waiter before writing so a fast server reply can
    // never arrive before we start listening for it.
    const say = (line) => { const p = read(); socket.write(line + '\r\n', 'utf8'); return p; };

    timer = setTimeout(() => fail('The mail server timed out.'), timeoutMs);

    const start = () => {
      if (cfg.smtp.secure) attach(tls.connect({ host: cfg.smtp.host, port: cfg.smtp.port, servername: cfg.smtp.host }));
      else attach(net.connect({ host: cfg.smtp.host, port: cfg.smtp.port }));
    };

    const run = async () => {
      const greet = await read();
      if (greet.code !== 220) return fail(`SMTP refused the connection: ${greet.last}`, greet.code);
      let ehlo = await say('EHLO northd.local');
      if (ehlo.code !== 250) {
        ehlo = await say('HELO northd.local');
        if (ehlo.code !== 250) return fail(`SMTP rejected HELO: ${ehlo.last}`, ehlo.code);
      }
      if (!cfg.smtp.secure && cfg.smtp.tls && /STARTTLS/i.test(ehlo.text)) {
        const r = await say('STARTTLS');
        if (r.code !== 220) return fail(`SMTP refused STARTTLS: ${r.last}`, r.code);
        socket.removeAllListeners('data');
        socket.removeAllListeners('close');
        socket.removeAllListeners('error');
        // Upgrade the existing TCP socket to TLS and keep using the TLS socket
        // for every later command, so credentials and the message are encrypted.
        const secured = await new Promise((res) => {
          tlsSocket = tls.connect({ socket, servername: cfg.smtp.host }, () => res({ ok: true }));
          tlsSocket.on('error', (err) => res({ ok: false, error: err }));
        });
        if (!secured.ok) return fail(`SMTP TLS handshake failed: ${secured.error.message}`);
        buffer = ''; lines = [];
        attach(tlsSocket);
        ehlo = await say('EHLO northd.local');
        if (ehlo.code !== 250) return fail(`SMTP rejected EHLO after STARTTLS: ${ehlo.last}`, ehlo.code);
      }
      if (cfg.smtp.user) {
        let r = await say('AUTH LOGIN');
        if (r.code !== 334) return fail(`SMTP rejected AUTH LOGIN: ${r.last}`, r.code);
        r = await say(Buffer.from(cfg.smtp.user, 'utf8').toString('base64'));
        if (r.code !== 334) return fail(`SMTP rejected the username: ${r.last}`, r.code);
        r = await say(Buffer.from(cfg.smtp.pass, 'utf8').toString('base64'));
        if (r.code !== 235) return fail(`SMTP rejected the password: ${r.last}`, r.code);
      }
      let r = await say(`MAIL FROM:<${fromAddr}>`);
      if (r.code !== 250) return fail(`SMTP rejected the sender: ${r.last}`, r.code);
      for (const rcpt of value.to) {
        r = await say(`RCPT TO:<${rcpt}>`);
        if (r.code !== 250 && r.code !== 251) return fail(`SMTP rejected recipient ${rcpt}: ${r.last}`, r.code);
      }
      r = await say('DATA');
      if (r.code !== 354) return fail(`SMTP rejected DATA: ${r.last}`, r.code);
      const stuffed = mime.split('\r\n').map((l) => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
      r = await say(`${stuffed}\r\n.`);
      if (r.code !== 250) return fail(`SMTP rejected the message: ${r.last}`, r.code);
      try { await write('QUIT\r\n'); } catch { /* ignore */ }
      finish({ ok: true, id: messageId, provider: 'smtp', response: r.last });
    };

    start();
    // Kick off once the socket is connected; read() waits on the first response.
    if (socket.readyState === 'open' || socket.connecting === false) run().catch((e) => fail(e.message));
    else socket.once(cfg.smtp.secure ? 'secureConnect' : 'connect', () => { run().catch((e) => fail(e.message)); });
  });
}

async function sendMail(input, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const checked = validateMail(input);
  if (!checked.ok) return { ok: false, status: checked.status, code: checked.code, error: checked.error };
  const value = checked.value;
  const cfg = getConfig(env);
  const plan = planFor(value, cfg);
  if (!cfg.configured) return notConfigured(cfg, plan);
  if (!(input && input.confirm === true)) {
    return { ok: false, status: 428, code: 'confirmation_required', error: 'Confirm the email before it is sent.', plan };
  }
  let sent;
  if (cfg.provider === 'resend') sent = await sendViaResend(cfg, value, { fetchImpl, timeoutMs });
  else sent = await smtpSend(cfg, value, { timeoutMs });
  if (!sent.ok) return sent;
  return {
    ok: true,
    message: {
      id: sent.id || randomUUID(),
      from: senderFor(value.agent, cfg),
      fromName: displayName(value.agent),
      to: value.to,
      subject: value.subject,
      bodyPreview: value.body.slice(0, 240),
      status: 'sent',
      provider: cfg.provider,
      agent: value.agent,
      createdAt: Date.now(),
    },
  };
}

function validateInbound(input) {
  const body = input && typeof input === 'object' ? input : {};
  const from = normalizeEmail(body.from);
  if (!from) return { ok: false, status: 400, code: 'invalid_from', error: 'from must be a valid email address.' };
  const rawTo = Array.isArray(body.to) ? body.to : String(body.to == null ? '' : body.to).split(',');
  const to = rawTo.map((x) => normalizeEmail(x)).filter(Boolean);
  const subject = String(body.subject == null ? '' : body.subject).replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_SUBJECT) || '(no subject)';
  const text = String(body.text != null ? body.text : (body.body != null ? body.body : '')).replace(/\r\n/g, '\n').trim().slice(0, MAX_BODY);
  return { ok: true, value: { from, to, subject, text } };
}

module.exports = {
  DEFAULT_DOMAIN,
  DEFAULT_LOCAL,
  MAX_SUBJECT,
  MAX_BODY,
  MAX_RECIPIENTS,
  CONSUMER_DOMAINS,
  normalizeDomain,
  isConsumerDomain,
  sanitizeLocal,
  addressFor,
  senderFor,
  normalizeEmail,
  getConfig,
  publicStatus,
  validateMail,
  previewMail,
  sendMail,
  validateInbound,
  buildMime,
  smtpSend,
  setupSteps,
};
