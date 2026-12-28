'use strict';
/**
 * Veyra outbound calling core.
 *
 * Places real outbound voice calls through Twilio's REST API using inline
 * TwiML (<Say>), so no public webhook is required for a spoken-message call.
 * If TWILIO_TWIML_URL is set, a "webhook" mode is also offered for teams that
 * want to drive an interactive conversation from their own endpoint.
 *
 * Nothing here fakes a call: when credentials are missing, callers get a
 * structured 503 and no history entry is written.
 */
const E164 = /^\+[1-9]\d{7,14}$/;
const MAX_MESSAGE = 1500;
// Twilio retired the old "alice" voice in 2023; Polly.Joanna is a current
// standard voice for en-US and Polly.Zeina is the standard Arabic voice.
const DEFAULT_VOICE = 'Polly.Joanna';
const DEFAULT_LANGUAGE = 'en-US';
const ARABIC_LANGUAGE = 'arb';
const DEFAULT_API_BASE = 'https://api.twilio.com';
const LIVE_STATUSES = new Set(['queued', 'initiated', 'ringing', 'in-progress']);
const VOICE_PRESETS = [
  { id: 'auto', label: 'Auto (match the message language)', language: '', voice: '' },
  { id: 'en-joanna', label: 'English · Joanna', language: 'en-US', voice: 'Polly.Joanna' },
  { id: 'en-matthew', label: 'English · Matthew', language: 'en-US', voice: 'Polly.Matthew' },
  { id: 'ar-zeina', label: 'العربية · Zeina', language: 'arb', voice: 'Polly.Zeina' },
  { id: 'ar-hala', label: 'العربية الخليجية · Hala', language: 'ar-AE', voice: 'Polly.Hala-Neural' },
  { id: 'ar-zayd', label: 'العربية الخليجية · Zayd', language: 'ar-AE', voice: 'Polly.Zayd-Neural' },
];
function detectLanguage(message) {
  return /[\u0600-\u06FF]/.test(String(message || '')) ? ARABIC_LANGUAGE : DEFAULT_LANGUAGE;
}
function defaultVoiceFor(language) {
  return /^ar/i.test(String(language || '')) ? 'Polly.Zeina' : DEFAULT_VOICE;
}

function normalizePhone(value) {
  let s = String(value == null ? '' : value).trim();
  s = s.replace(/[\s().\-\u00a0]+/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) return '';
  return E164.test(s) ? s : '';
}

function maskPhone(value) {
  const s = String(value || '');
  if (s.length <= 7) return s ? s[0] + '•••' : '';
  return `${s.slice(0, 3)}••••••${s.slice(-4)}`;
}

function escapeXml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  }[c]));
}

function buildTwiml({ message, voice, language }) {
  const l = sanitizeLanguage(language);
  const v = sanitizeVoice(voice, l);
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${escapeXml(v)}" language="${escapeXml(l)}">${escapeXml(message)}</Say></Response>`;
}

function sanitizeLanguage(value) {
  const l = String(value || '').trim();
  return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l) ? l : DEFAULT_LANGUAGE;
}

function sanitizeVoice(value, language) {
  const v = String(value || '').trim();
  return /^[A-Za-z0-9._-]{1,40}$/.test(v) ? v : defaultVoiceFor(language || DEFAULT_LANGUAGE);
}

function sanitizeAgent(value) {
  const a = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(a) ? a : 'veyra';
}

function validateCall(input) {
  const body = input && typeof input === 'object' ? input : {};
  const to = normalizePhone(body.to);
  if (!to) {
    return { ok: false, status: 400, code: 'invalid_phone', error: 'Enter a phone number in international format, e.g. +966501234567.' };
  }
  const message = String(body.message == null ? '' : body.message).replace(/\r\n/g, '\n').trim();
  if (!message) {
    return { ok: false, status: 400, code: 'invalid_message', error: 'What should Veyra say on the call?' };
  }
  if (message.length > MAX_MESSAGE) {
    return { ok: false, status: 400, code: 'message_too_long', error: `Keep the spoken message under ${MAX_MESSAGE} characters.` };
  }
  const mode = body.mode === 'webhook' ? 'webhook' : 'message';
  const rawLanguage = String(body.language || '').trim();
  const language = rawLanguage ? sanitizeLanguage(rawLanguage) : detectLanguage(message);
  const voice = sanitizeVoice(body.voice, language);
  return {
    ok: true,
    value: {
      to,
      message,
      voice,
      language,
      agent: sanitizeAgent(body.agent),
      mode,
    },
  };
}

function getConfig(env = process.env) {
  const sid = String(env.TWILIO_ACCOUNT_SID || '').trim();
  const token = String(env.TWILIO_AUTH_TOKEN || '').trim();
  const apiKey = String(env.TWILIO_API_KEY || '').trim();
  const apiSecret = String(env.TWILIO_API_SECRET || '').trim();
  const from = normalizePhone(env.TWILIO_FROM_NUMBER || '');
  const twimlUrl = String(env.TWILIO_TWIML_URL || '').trim();
  const statusCallback = String(env.TWILIO_STATUS_CALLBACK_URL || '').trim();
  const base = String(env.TWILIO_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, '') || DEFAULT_API_BASE;
  const useApiKey = Boolean(apiKey);
  const authUser = useApiKey ? apiKey : sid;
  const authPass = useApiKey ? apiSecret : token;
  const missing = [];
  if (!sid) missing.push('TWILIO_ACCOUNT_SID');
  if (!authPass) missing.push(useApiKey ? 'TWILIO_API_SECRET' : 'TWILIO_AUTH_TOKEN');
  if (!from) missing.push('TWILIO_FROM_NUMBER');
  return {
    provider: 'twilio',
    sid,
    authUser,
    authPass,
    from,
    twimlUrl,
    statusCallback,
    base,
    configured: missing.length === 0,
    missing,
  };
}

function publicStatus(env = process.env) {
  const cfg = getConfig(env);
  return {
    configured: cfg.configured,
    provider: 'twilio',
    from: cfg.from ? maskPhone(cfg.from) : '',
    missing: cfg.missing,
    features: {
      voiceMessage: true,
      interactive: Boolean(cfg.twimlUrl),
      autoLanguage: true,
      voices: VOICE_PRESETS.map((v) => ({ id: v.id, label: v.label, language: v.language, voice: v.voice })),
      languages: ['en-US', ARABIC_LANGUAGE, 'ar-AE'],
    },
    note: cfg.configured
      ? 'Outbound calls are ready. Every call asks for confirmation before dialing.'
      : 'Outbound calling is not configured on the server. Add the Twilio variables listed in README.md, then restart.',
  };
}

function planFor(value, cfg) {
  return {
    to: value.to,
    from: cfg.from,
    fromMasked: maskPhone(cfg.from),
    message: value.message,
    voice: value.voice,
    language: value.language,
    agent: value.agent,
    mode: value.mode === 'webhook' && cfg.twimlUrl ? 'webhook' : 'message',
    provider: cfg.provider,
    configured: cfg.configured,
  };
}

function previewCall(input, env = process.env) {
  const checked = validateCall(input);
  if (!checked.ok) return { ok: false, status: checked.status, code: checked.code, error: checked.error };
  const cfg = getConfig(env);
  const plan = planFor(checked.value, cfg);
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: 'calls_not_configured',
      error: 'Outbound calling is not configured on the server. Add Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER) and restart.',
      missing: cfg.missing,
      plan,
    };
  }
  return { ok: true, status: 200, plan, needsConfirm: true };
}

function providerMessage(data, fallback) {
  if (!data) return fallback;
  if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  if (typeof data.error_message === 'string' && data.error_message.trim()) return data.error_message.trim();
  return fallback;
}

async function twilioRequest(cfg, path, { method = 'GET', form, timeoutMs = 15000, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = {
    Authorization: 'Basic ' + Buffer.from(`${cfg.authUser}:${cfg.authPass}`).toString('base64'),
    Accept: 'application/json',
  };
  let body;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }
  try {
    const res = await fetchImpl(`${cfg.base}/2010-04-01/Accounts/${encodeURIComponent(cfg.sid)}${path}`, {
      method,
      headers,
      body,
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: res.ok, status: res.status, data, text };
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    return { ok: false, status: 0, data: null, error: aborted ? 'The calling provider timed out.' : String((err && err.message) || err).slice(0, 300) };
  } finally {
    clearTimeout(timer);
  }
}

async function placeCall(input, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const checked = validateCall(input);
  if (!checked.ok) return { ok: false, status: checked.status, code: checked.code, error: checked.error };
  const value = checked.value;
  const cfg = getConfig(env);
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: 'calls_not_configured',
      error: 'Outbound calling is not configured on the server. Add Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER) and restart.',
      missing: cfg.missing,
    };
  }
  if (!(input && input.confirm === true)) {
    return {
      ok: false,
      status: 428,
      code: 'confirmation_required',
      error: 'Confirm the call before it is placed.',
      plan: planFor(value, cfg),
    };
  }
  const plan = planFor(value, cfg);
  const form = { To: value.to, From: cfg.from };
  if (plan.mode === 'webhook') form.Url = cfg.twimlUrl;
  else form.Twiml = buildTwiml(value);
  if (cfg.statusCallback) form.StatusCallback = cfg.statusCallback;

  const r = await twilioRequest(cfg, '/Calls.json', { method: 'POST', form, timeoutMs, fetchImpl });
  if (!r.ok) {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error: `Twilio could not place the call: ${providerMessage(r.data, r.error || `HTTP ${r.status}`)}`.slice(0, 400),
      providerStatus: r.status || 0,
    };
  }
  const d = r.data || {};
  return {
    ok: true,
    call: {
      sid: d.sid || null,
      status: d.status || 'queued',
      to: value.to,
      from: cfg.from,
      message: value.message,
      voice: value.voice,
      language: value.language,
      agent: value.agent,
      provider: cfg.provider,
      direction: d.direction || 'outbound-api',
      createdAt: Date.now(),
    },
  };
}

async function endCall(sid, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const id = String(sid || '').trim();
  if (!/^CA[A-Za-z0-9]{10,40}$/.test(id)) {
    return { ok: false, status: 400, code: 'invalid_call_sid', error: 'A valid Twilio call SID is required.' };
  }
  const cfg = getConfig(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, code: 'calls_not_configured', error: 'Outbound calling is not configured on the server.' };
  }
  const r = await twilioRequest(cfg, `/Calls/${encodeURIComponent(id)}.json`, {
    method: 'POST',
    form: { Status: 'completed' },
    timeoutMs,
    fetchImpl,
  });
  if (!r.ok) {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error: `Twilio could not end the call: ${providerMessage(r.data, r.error || `HTTP ${r.status}`)}`.slice(0, 400),
      providerStatus: r.status || 0,
    };
  }
  const d = r.data || {};
  return { ok: true, sid: id, status: d.status || 'completed' };
}

async function fetchCallStatus(sid, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const id = String(sid || '').trim();
  if (!/^CA[A-Za-z0-9]{10,40}$/.test(id)) {
    return { ok: false, status: 400, code: 'invalid_call_sid', error: 'A valid Twilio call SID is required.' };
  }
  const cfg = getConfig(env);
  if (!cfg.configured) {
    return { ok: false, status: 503, code: 'calls_not_configured', error: 'Outbound calling is not configured on the server.' };
  }
  const r = await twilioRequest(cfg, `/Calls/${encodeURIComponent(id)}.json`, { method: 'GET', timeoutMs, fetchImpl });
  if (!r.ok) {
    return {
      ok: false,
      status: 502,
      code: 'provider_error',
      error: `Twilio could not report the call status: ${providerMessage(r.data, r.error || `HTTP ${r.status}`)}`.slice(0, 400),
      providerStatus: r.status || 0,
    };
  }
  const d = r.data || {};
  return {
    ok: true,
    sid: id,
    status: d.status || 'unknown',
    duration: Number.isFinite(Number(d.duration)) ? Number(d.duration) : null,
    answeredBy: d.answered_by || null,
    price: d.price || null,
  };
}

module.exports = {
  E164,
  MAX_MESSAGE,
  DEFAULT_VOICE,
  DEFAULT_LANGUAGE,
  LIVE_STATUSES,
  VOICE_PRESETS,
  normalizePhone,
  maskPhone,
  escapeXml,
  buildTwiml,
  sanitizeVoice,
  sanitizeLanguage,
  detectLanguage,
  defaultVoiceFor,
  validateCall,
  getConfig,
  publicStatus,
  previewCall,
  placeCall,
  endCall,
  fetchCallStatus,
};
