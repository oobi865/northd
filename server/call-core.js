'use strict';
/**
 * Veyora outbound calling core.
 *
 * Places real outbound voice calls through Twilio's REST API using inline
 * TwiML (<Say>), so no public webhook is required for a spoken-message call.
 * If TWILIO_TWIML_URL is set, a "webhook" mode is also offered for teams that
 * want to drive an interactive conversation from their own endpoint.
 *
 * Language support covers every locale in Twilio's <Say> voice table
 * (server/call-languages.js). The language is detected from the message text
 * when not chosen explicitly, and the voice is always one Twilio lists for
 * that locale, so a call never fails on an invalid voice/language pair.
 *
 * Nothing here fakes a call: when credentials are missing, callers get a
 * structured 503 and no history entry is written.
 */
const { LANGUAGES, LANGUAGE_ALIASES } = require('./call-languages');

const E164 = /^\+[1-9]\d{7,14}$/;
const MAX_MESSAGE = 1500;
// Twilio retired the old "alice" voice in 2023; Polly.Joanna is a current
// standard voice for en-US and Polly.Zeina is the standard Arabic voice.
const DEFAULT_VOICE = 'Polly.Joanna';
const DEFAULT_LANGUAGE = 'en-US';
const ARABIC_LANGUAGE = 'arb';
const DEFAULT_API_BASE = 'https://api.twilio.com';
const LIVE_STATUSES = new Set(['queued', 'initiated', 'ringing', 'in-progress']);

const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((l) => [l.code.toLowerCase(), l]));
const LANGUAGE_BY_ALIAS = new Map(Object.entries(LANGUAGE_ALIASES).map(([k, v]) => [k.toLowerCase(), v]));

// Quick presets for API callers; the UI uses the full language catalogue.
const VOICE_PRESETS = [
  { id: 'auto', label: 'Auto (match the message language)', language: '', voice: '' },
  { id: 'en-joanna', label: 'English (US) · Joanna', language: 'en-US', voice: 'Polly.Joanna' },
  { id: 'en-matthew', label: 'English (US) · Matthew', language: 'en-US', voice: 'Polly.Matthew' },
  { id: 'ar-zeina', label: 'العربية · Zeina', language: 'arb', voice: 'Polly.Zeina' },
  { id: 'ar-hala', label: 'العربية الخليجية · Hala', language: 'ar-AE', voice: 'Polly.Hala-Neural' },
  { id: 'ar-zayd', label: 'العربية الخليجية · Zayd', language: 'ar-AE', voice: 'Polly.Zayd-Neural' },
  { id: 'es-lucia', label: 'Español · Lucia', language: 'es-ES', voice: 'Polly.Lucia' },
  { id: 'fr-celine', label: 'Français · Céline', language: 'fr-FR', voice: 'Polly.Celine' },
  { id: 'de-vicki', label: 'Deutsch · Vicki', language: 'de-DE', voice: 'Polly.Vicki' },
  { id: 'it-bianca', label: 'Italiano · Bianca', language: 'it-IT', voice: 'Polly.Bianca' },
  { id: 'pt-camila', label: 'Português (Brasil) · Camila', language: 'pt-BR', voice: 'Polly.Camila' },
  { id: 'ru-tatyana', label: 'Русский · Tatyana', language: 'ru-RU', voice: 'Polly.Tatyana' },
  { id: 'tr-filiz', label: 'Türkçe · Filiz', language: 'tr-TR', voice: 'Polly.Filiz' },
  { id: 'hi-aditi', label: 'हिन्दी · Aditi', language: 'hi-IN', voice: 'Polly.Aditi' },
  { id: 'zh-zhiyu', label: '中文（普通话） · Zhiyu', language: 'cmn-CN', voice: 'Polly.Zhiyu' },
  { id: 'ja-mizuki', label: '日本語 · Mizuki', language: 'ja-JP', voice: 'Polly.Mizuki' },
  { id: 'ko-seoyeon', label: '한국어 · Seoyeon', language: 'ko-KR', voice: 'Polly.Seoyeon' },
];

// Non-Latin scripts → Twilio locale. Kana and Hangul are checked first because
// Japanese mixes kana with Han characters and Han alone would look Chinese.
const SCRIPT_RULES = [
  { language: 'ja-JP', re: /[\u3040-\u30FF\u31F0-\u31FF]/g },
  { language: 'ko-KR', re: /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g },
  { language: 'arb', re: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g },
  { language: 'he-IL', re: /[\u0590-\u05FF]/g },
  { language: 'cmn-CN', re: /[\u4E00-\u9FFF\u3400-\u4DBF]/g },
  { language: 'ru-RU', re: /[\u0400-\u04FF]/g },
  { language: 'hi-IN', re: /[\u0900-\u097F]/g },
  { language: 'bn-IN', re: /[\u0980-\u09FF]/g },
  { language: 'pa-IN', re: /[\u0A00-\u0A7F]/g },
  { language: 'gu-IN', re: /[\u0A80-\u0AFF]/g },
  { language: 'ta-IN', re: /[\u0B80-\u0BFF]/g },
  { language: 'te-IN', re: /[\u0C00-\u0C7F]/g },
  { language: 'kn-IN', re: /[\u0C80-\u0CFF]/g },
  { language: 'ml-IN', re: /[\u0D00-\u0D7F]/g },
  { language: 'th-TH', re: /[\u0E00-\u0E7F]/g },
  { language: 'el-GR', re: /[\u0370-\u03FF]/g },
];
// Scripts that are decisive on their own when they are the main script.
const STRONG_SCRIPTS = new Set(['ja-JP', 'ko-KR', 'arb', 'he-IL', 'cmn-CN', 'ru-RU', 'hi-IN', 'bn-IN', 'pa-IN', 'gu-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'th-TH', 'el-GR']);

// Latin-script languages: distinctive characters + common call words/phrases.
const LATIN_HINTS = [
  { language: 'vi-VN', chars: /[đĐơƠưƯăĂạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/g, words: ['xin chào', 'cảm ơn', 'ngày mai', 'hôm nay', 'làm ơn'] },
  { language: 'tr-TR', chars: /[ğĞıİşŞ]/g, words: ['merhaba', 'günaydın', 'iyi akşamlar', 'teşekkür', 'teşekkürler', 'yarın', 'hatırlatma', 'bugün', 'lütfen'] },
  { language: 'pl-PL', chars: /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/g, words: ['cześć', 'dzień dobry', 'dziękuję', 'jutro', 'przypomnienie', 'dzisiaj', 'proszę'] },
  { language: 'cs-CZ', chars: /[řěůďťŘĚŮĎŤ]/g, words: ['ahoj', 'dobrý den', 'děkuji', 'zítra', 'připomínka', 'dnes', 'prosím'] },
  { language: 'ro-RO', chars: /[ășțĂȘȚ]/g, words: ['bună', 'bună ziua', 'mulțumesc', 'mâine', 'memento', 'azi', 'te rog'] },
  { language: 'de-DE', chars: /[ßäöüÄÖÜ]/g, words: ['hallo', 'guten morgen', 'guten tag', 'guten abend', 'danke', 'bitte', 'morgen', 'erinnerung', 'anruf', 'heute'] },
  { language: 'es-ES', chars: /[¿¡ñÑ]/g, words: ['hola', 'buenos días', 'buenas tardes', 'buenas noches', 'gracias', 'por favor', 'mañana', 'recordatorio', 'dile', 'dígale', 'avísale', 'cita'] },
  { language: 'pt-BR', chars: /[ãõÃÕ]/g, words: ['olá', 'obrigado', 'obrigada', 'bom dia', 'boa tarde', 'amanhã', 'lembrete', 'ligação', 'hoje'] },
  { language: 'fr-FR', chars: /[œŒ]/g, words: ['bonjour', 'bonsoir', 'merci', "s'il vous plaît", 'demain', 'rappel', 'appelez', "aujourd'hui", 'veuillez', 'rendez-vous'] },
  { language: 'it-IT', chars: /[ìòùÌÒÙ]/g, words: ['ciao', 'buongiorno', 'buonasera', 'grazie', 'per favore', 'domani', 'promemoria', 'oggi', 'appuntamento'] },
  { language: 'nl-NL', chars: null, words: ['hallo', 'goedemorgen', 'goedemiddag', 'bedankt', 'dank je', 'herinnering', 'vandaag', 'afspraak', 'alsjeblieft'] },
  { language: 'id-ID', chars: null, words: ['halo', 'selamat pagi', 'selamat siang', 'terima kasih', 'besok', 'pengingat', 'hari ini', 'tolong'] },
  { language: 'sv-SE', chars: /[åÅ]/g, words: ['hej', 'god morgon', 'tack', 'imorgon', 'påminnelse', 'idag', 'vänligen'] },
  { language: 'da-DK', chars: /[æÆøØ]/g, words: ['hej', 'godmorgen', 'tak', 'i morgen', 'påmindelse', 'i dag', 'venligst'] },
  { language: 'nb-NO', chars: null, words: ['hei', 'god morgen', 'takk', 'i morgen', 'påminnelse', 'i dag', 'vennligst'] },
];

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
for (const hint of LATIN_HINTS) {
  hint.wordRe = new RegExp(`(?<![\\p{L}])(${hint.words.map(escapeRegExp).join('|')})(?![\\p{L}])`, 'giu');
}

function countMatches(text, re) {
  if (!re) return 0;
  re.lastIndex = 0;
  const m = text.match(re);
  return m ? m.length : 0;
}

function detectLatinLanguage(text) {
  let best = { language: '', score: 0 };
  for (const hint of LATIN_HINTS) {
    const chars = Math.min(countMatches(text, hint.chars), 3);
    const words = countMatches(text, hint.wordRe);
    const score = chars + words;
    if (score > best.score) best = { language: hint.language, score };
  }
  return best.score > 0 ? best.language : '';
}

/**
 * Detect the language of a message from its script (and common words for
 * Latin-script languages). Falls back to en-US when nothing matches.
 */
function detectLanguage(message) {
  const text = String(message || '');
  if (!text.trim()) return DEFAULT_LANGUAGE;
  const latin = (text.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
  let best = { language: '', count: 0 };
  for (const rule of SCRIPT_RULES) {
    const count = countMatches(text, rule.re);
    if (count > best.count) best = { language: rule.language, count };
  }
  if (best.language && STRONG_SCRIPTS.has(best.language) && best.count >= Math.max(1, latin)) {
    return best.language;
  }
  const latinLang = detectLatinLanguage(text);
  if (latinLang) return latinLang;
  return DEFAULT_LANGUAGE;
}

/** Resolve any language code or alias (ar, ar-SA, zh, fr, EN-gb, …) to a Twilio locale code. */
function resolveLanguage(value) {
  const raw = String(value || '').trim().replace(/_/g, '-');
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (LANGUAGE_BY_CODE.has(lower)) return LANGUAGE_BY_CODE.get(lower).code;
  if (LANGUAGE_BY_ALIAS.has(lower)) return LANGUAGE_BY_ALIAS.get(lower);
  const base = lower.split('-')[0];
  if (LANGUAGE_BY_ALIAS.has(base)) return LANGUAGE_BY_ALIAS.get(base);
  if (LANGUAGE_BY_CODE.has(base)) return LANGUAGE_BY_CODE.get(base).code;
  return '';
}

/** Every voice Twilio lists for a language (default first). */
function voicesFor(language) {
  const code = resolveLanguage(language) || DEFAULT_LANGUAGE;
  const entry = LANGUAGE_BY_CODE.get(code.toLowerCase());
  return entry ? entry.voices.slice() : [DEFAULT_VOICE];
}

function defaultVoiceFor(language) {
  const code = resolveLanguage(language) || DEFAULT_LANGUAGE;
  const entry = LANGUAGE_BY_CODE.get(code.toLowerCase());
  return entry ? entry.voice : DEFAULT_VOICE;
}

/** Twilio locale that lists this voice, or '' when the voice is unknown. */
function voiceLanguage(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  for (const l of LANGUAGES) {
    if (l.voices.some((v) => v.toLowerCase() === raw)) return l.code;
  }
  return '';
}
function languageLabel(language) {
  const code = resolveLanguage(language);
  const entry = code ? LANGUAGE_BY_CODE.get(code.toLowerCase()) : null;
  return entry ? (entry.native || entry.label) : '';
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

function sanitizeLanguage(value, fallback) {
  const resolved = resolveLanguage(value);
  if (resolved) return resolved;
  const fb = resolveLanguage(fallback);
  return fb || DEFAULT_LANGUAGE;
}

/**
 * Return a Twilio-valid voice for the language. Unknown voices and voices that
 * Twilio does not list for the language fall back to the language default.
 */
function sanitizeVoice(value, language) {
  const lang = sanitizeLanguage(language);
  const allowed = voicesFor(lang);
  const raw = String(value || '').trim();
  if (raw) {
    const match = allowed.find((v) => v.toLowerCase() === raw.toLowerCase());
    if (match) return match;
  }
  return defaultVoiceFor(lang);
}

function sanitizeAgent(value) {
  const a = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(a) ? a : 'veyora';
}

function buildTwiml({ message, voice, language }) {
  const l = sanitizeLanguage(language);
  const v = sanitizeVoice(voice, l);
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${escapeXml(v)}" language="${escapeXml(l)}">${escapeXml(message)}</Say></Response>`;
}

function validateCall(input) {
  const body = input && typeof input === 'object' ? input : {};
  const to = normalizePhone(body.to);
  if (!to) {
    return { ok: false, status: 400, code: 'invalid_phone', error: 'Enter a phone number in international format, e.g. +966501234567.' };
  }
  const message = String(body.message == null ? '' : body.message).replace(/\r\n/g, '\n').trim();
  if (!message) {
    return { ok: false, status: 400, code: 'invalid_message', error: 'What should Veyora say on the call?' };
  }
  if (message.length > MAX_MESSAGE) {
    return { ok: false, status: 400, code: 'message_too_long', error: `Keep the spoken message under ${MAX_MESSAGE} characters.` };
  }
  const mode = body.mode === 'webhook' ? 'webhook' : 'message';
  const rawLanguage = String(body.language || '').trim();
  const requested = rawLanguage && rawLanguage.toLowerCase() !== 'auto' ? resolveLanguage(rawLanguage) : '';
  const rawVoice = String(body.voice || '').trim();
  const pickedVoice = rawVoice && rawVoice.toLowerCase() !== 'auto' ? rawVoice : '';
  // A chosen voice carries its own locale: "Polly.Matthew" with language=auto
  // must speak English with Matthew, not be silently swapped for the voice of
  // whatever language the message happened to be detected as.
  const voiceLocale = pickedVoice ? voiceLanguage(pickedVoice) : '';
  const language = requested || voiceLocale || detectLanguage(message);
  const voice = sanitizeVoice(pickedVoice, language);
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

function publicLanguages() {
  return LANGUAGES.map((l) => ({
    code: l.code,
    label: l.label,
    native: l.native,
    voice: l.voice,
    voices: l.voices.slice(),
  }));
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
      languages: publicLanguages(),
      languageCount: LANGUAGES.length,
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
    languageLabel: languageLabel(value.language),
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
  if (data.error && typeof data.error.message === 'string' && data.error.message.trim()) return data.error.message.trim();
  return fallback;
}
// ---- Twilio billing / account diagnostics -------------------------------
// Twilio answers with {code, message, more_info}. Turn the codes people hit
// most (suspended account, zero balance, trial restrictions, bad keys) into
// a plain title + fix + link, so the UI can say what is actually wrong.
const TWILIO_CONSOLE_URL = 'https://console.twilio.com/';
const TWILIO_BILLING_URL = 'https://console.twilio.com/us1/account/billing';
const TWILIO_ERROR_HINTS = {
  10001: { kind: 'billing', title: 'Twilio account is not active', fix: 'The account is suspended or closed. Add funds or resolve the billing issue in the Twilio Console, then try again.', link: TWILIO_BILLING_URL },
  20005: { kind: 'billing', title: 'Twilio account is not active', fix: 'Your balance is $0 or below, so Twilio suspended the account. Add funds in the Twilio Console (reactivation can take 5–10 minutes) and try again.', link: TWILIO_BILLING_URL },
  21472: { kind: 'billing', title: 'Twilio account is not active', fix: 'The account is suspended. Add funds or resolve the billing issue in the Twilio Console, then try again.', link: TWILIO_BILLING_URL },
  30002: { kind: 'billing', title: 'Twilio account suspended', fix: 'Twilio suspended the account for a negative balance or overdue payment. Add funds in the Twilio Console and try again.', link: TWILIO_BILLING_URL },
  10002: { kind: 'trial', title: 'Trial account limit', fix: 'Twilio trial accounts cannot use this feature. Upgrade the account to paid in the Twilio Console → Billing, then try again.', link: TWILIO_BILLING_URL },
  21404: { kind: 'trial', title: 'Trial accounts cannot buy numbers', fix: 'Twilio only lets upgraded (paid) accounts buy phone numbers. Upgrade in the Twilio Console → Billing, then buy the number again.', link: TWILIO_BILLING_URL },
  21422: { kind: 'unavailable', title: 'That number is no longer available', fix: 'Someone else took it. Search again and pick another number.', link: '' },
  21421: { kind: 'invalid', title: 'Twilio rejected that number', fix: 'Pick a number from the search results.', link: '' },
  20003: { kind: 'auth', title: 'Twilio rejected the credentials', fix: 'TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN (or the API key pair) on the server are wrong or were rotated. Copy them again from the Twilio Console and restart.', link: TWILIO_CONSOLE_URL },
  20429: { kind: 'rate_limit', title: 'Twilio rate limit', fix: 'Twilio is throttling requests. Wait a minute and try again.', link: '' },
  21606: { kind: 'from', title: 'Caller ID is not usable', fix: 'TWILIO_FROM_NUMBER is not a voice-capable number on this Twilio account. Buy a number in Veyora or set a number this account owns.', link: '' },
};
function classifyTwilioError(data, httpStatus) {
  const d = data && typeof data === 'object' ? data : {};
  const code = Number(d.code) || 0;
  const status = Number(httpStatus) || 0;
  let hit = code && TWILIO_ERROR_HINTS[code] ? Object.assign({ code }, TWILIO_ERROR_HINTS[code]) : null;
  const msg = providerMessage(d, '');
  if (!hit && msg) {
    const m = msg.toLowerCase();
    if (/insufficient|not enough funds|balance|billing|payment|overdue|suspend|not active/.test(m)) {
      hit = { kind: 'billing', title: 'Twilio billing problem', fix: 'Twilio refused because of the account balance or billing status. Check the balance and payment method in the Twilio Console, add funds, then try again.', link: TWILIO_BILLING_URL };
    } else if (/trial/.test(m)) {
      hit = { kind: 'trial', title: 'Trial account limit', fix: 'Twilio trial accounts cannot use this feature. Upgrade the account to paid in the Twilio Console → Billing, then try again.', link: TWILIO_BILLING_URL };
    } else if (/authenticate|unauthorized|permission denied|invalid api key/.test(m)) {
      hit = { kind: 'auth', title: 'Twilio rejected the credentials', fix: 'TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN (or the API key pair) on the server are wrong or were rotated. Copy them again from the Twilio Console and restart.', link: TWILIO_CONSOLE_URL };
    }
  }
  if (!hit && (status === 401 || status === 403)) hit = { kind: 'auth', title: 'Twilio rejected the credentials', fix: 'TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN (or the API key pair) on the server are wrong or were rotated. Copy them again from the Twilio Console and restart.', link: TWILIO_CONSOLE_URL };
  if (!hit && status === 429) hit = { kind: 'rate_limit', title: 'Twilio rate limit', fix: 'Twilio is throttling requests. Wait a minute and try again.', link: '' };
  return hit ? Object.assign({ code: code || null }, hit) : null;
}
// A failed Twilio request, with the billing/auth hint attached when we can tell what went wrong.
function providerFailure(prefix, r, fallback) {
  const billing = classifyTwilioError(r && r.data, r && r.status);
  const out = {
    ok: false,
    status: 502,
    code: 'provider_error',
    error: `${prefix}: ${providerMessage(r && r.data, (r && r.error) || fallback || `HTTP ${r && r.status}`)}`.slice(0, 400),
    providerStatus: (r && r.status) || 0,
  };
  if (r && r.data && r.data.code != null) out.providerCode = Number(r.data.code) || r.data.code;
  if (billing) out.billing = billing;
  return out;
}
// Check the Twilio account itself: active/suspended/closed, Trial/Full, balance.
// Never throws; returns a structured diagnosis the UI can show.
async function accountHealth({ env = process.env, fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const auth = providerAuth(env);
  if (!auth.configured) {
    const missing = auth.missing;
    return {
      ok: false, configured: false, status: 'unconfigured', type: '', balance: null, currency: '', healthy: false, missing,
      issue: { kind: 'missing', title: 'Twilio needed', fix: `Add ${missing.join(', ')} to the server's .env, restart it, then reload this page.`, link: '' },
    };
  }
  const [acc, bal] = await Promise.all([
    twilioRequest(auth, '.json', { method: 'GET', timeoutMs, fetchImpl }),
    twilioRequest(auth, '/Balance.json', { method: 'GET', timeoutMs, fetchImpl }),
  ]);
  if (!acc.ok) {
    const issue = classifyTwilioError(acc.data, acc.status) || { kind: 'provider', title: 'Twilio did not answer', fix: acc.error || `HTTP ${acc.status}`, link: '' };
    return { ok: false, configured: true, status: 'error', type: '', balance: null, currency: '', healthy: false, issue, providerStatus: acc.status || 0 };
  }
  const a = acc.data || {};
  const type = String(a.type || '').trim() || 'Full';
  const status = String(a.status || 'active').trim().toLowerCase();
  let balance = null, currency = '';
  if (bal.ok && bal.data) {
    const n = Number(bal.data.balance);
    balance = Number.isFinite(n) ? n : null;
    currency = String(bal.data.currency || '');
  }
  const money = `${currency || 'USD'} ${balance != null ? balance.toFixed(2) : '?'}`;
  let issue = null;
  if (status === 'closed') {
    issue = { kind: 'closed', title: 'Twilio account is closed', fix: 'This Twilio account was closed and cannot be reopened. Use another Twilio account or contact Twilio Support.', link: TWILIO_BILLING_URL };
  } else if (status !== 'active') {
    issue = { kind: 'billing', title: 'Twilio account is suspended', fix: 'Twilio suspended this account (balance at $0, overdue payment, or a review). Add funds or resolve it in the Twilio Console; reactivation can take 5–10 minutes.', link: TWILIO_BILLING_URL };
  } else if (/trial/i.test(type)) {
    issue = { kind: 'trial', title: 'Trial account', warning: true, fix: `Calls only reach verified numbers and numbers cannot be bought on a trial. Upgrade the Twilio account to paid in the Console → Billing (balance ${money}).`, link: TWILIO_BILLING_URL };
  } else if (balance != null && balance <= 0) {
    issue = { kind: 'billing', title: 'No balance left', fix: `Your Twilio balance is ${money}, so calls and number purchases will fail. Add funds in the Twilio Console.`, link: TWILIO_BILLING_URL };
  } else if (balance != null && balance < 2) {
    issue = { kind: 'low_balance', title: 'Low balance', warning: true, fix: `Only ${money} left on Twilio. Add funds before it reaches $0, or the account is suspended.`, link: TWILIO_BILLING_URL };
  }
  return { ok: true, configured: true, status: status || 'active', type, balance, currency: currency || 'USD', healthy: !issue || issue.warning === true, issue, checkedAt: Date.now() };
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
  if (!r.ok) return providerFailure('Twilio could not place the call', r);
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
  if (!r.ok) return providerFailure('Twilio could not end the call', r);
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
  if (!r.ok) return providerFailure('Twilio could not report the call status', r);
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

// ---- Real phone numbers + WhatsApp -------------------------------------
// Credentials for account-level number management (does not require a From number).
function providerAuth(env = process.env) {
  const cfg = getConfig(env);
  const missing = [];
  if (!cfg.sid) missing.push('TWILIO_ACCOUNT_SID');
  if (!cfg.authPass) missing.push(String(env.TWILIO_API_KEY || '').trim() ? 'TWILIO_API_SECRET' : 'TWILIO_AUTH_TOKEN');
  return { sid: cfg.sid, authUser: cfg.authUser, authPass: cfg.authPass, base: cfg.base, configured: missing.length === 0, missing, provider: 'twilio' };
}
const COUNTRY_RE = /^[A-Z]{2}$/;
const CAPABILITIES = ['voice', 'sms', 'mms'];
function normalizeCountry(value) {
  const c = String(value == null ? '' : value).trim().toUpperCase();
  return COUNTRY_RE.test(c) ? c : 'US';
}
function sanitizeAreaCode(value) {
  return String(value == null ? '' : value).replace(/[^0-9]/g, '').slice(0, 6);
}
function publicNumber(n) {
  if (!n) return null;
  return {
    sid: n.sid || '',
    number: n.number || '',
    masked: maskPhone(n.number || ''),
    friendlyName: n.friendlyName || n.number || '',
    locality: n.locality || '',
    region: n.region || '',
    country: n.country || '',
    capabilities: n.capabilities || { voice: true, sms: true, mms: false },
  };
}
function mapTwilioNumber(d) {
  const caps = d.capabilities || {};
  return publicNumber({
    sid: d.sid || '',
    number: d.phone_number || d.phoneNumber || '',
    friendlyName: d.friendly_name || d.friendlyName || d.phone_number || '',
    locality: d.locality || '',
    region: d.region || '',
    country: d.iso_country || d.country_code || '',
    capabilities: { voice: caps.voice !== false, sms: caps.sms !== false, mms: Boolean(caps.mms) },
  });
}
// Search Twilio's inventory for a real number you can buy and use for calls/SMS.
async function searchAvailableNumbers(input, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const auth = providerAuth(env);
  if (!auth.configured) return { ok: false, status: 503, code: 'calls_not_configured', error: 'Add Twilio credentials to buy a real number.', missing: auth.missing };
  const country = normalizeCountry(input && input.country);
  const area = sanitizeAreaCode(input && input.areaCode);
  const limit = Math.min(20, Math.max(1, Number(input && input.limit) || 8));
  const qs = new URLSearchParams();
  if (area) qs.set('AreaCode', area);
  qs.set('VoiceEnabled', 'true');
  qs.set('PageSize', String(limit));
  const r = await twilioRequest(auth, `/AvailablePhoneNumbers/${country}/Local.json?${qs.toString()}`, { method: 'GET', timeoutMs, fetchImpl });
  if (!r.ok) return providerFailure('Twilio could not search numbers', r);
  const list = Array.isArray(r.data && r.data.available_phone_numbers) ? r.data.available_phone_numbers : [];
  return { ok: true, country, areaCode: area, numbers: list.map(mapTwilioNumber).filter((n) => n.number && n.capabilities.voice) };
}
// Numbers already owned by this Twilio account.
async function listOwnedNumbers({ env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const auth = providerAuth(env);
  if (!auth.configured) return { ok: false, status: 503, code: 'calls_not_configured', error: 'Add Twilio credentials to see your numbers.', missing: auth.missing };
  const r = await twilioRequest(auth, '/IncomingPhoneNumbers.json?PageSize=50', { method: 'GET', timeoutMs, fetchImpl });
  if (!r.ok) return providerFailure('Twilio could not list numbers', r);
  const list = Array.isArray(r.data && r.data.incoming_phone_numbers) ? r.data.incoming_phone_numbers : [];
  return { ok: true, numbers: list.map(mapTwilioNumber).filter((n) => n.number) };
}
// Buy a real number (E.164) for the account. Costs money: callers must confirm.
async function buyNumber(input, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const number = normalizePhone(input && input.number);
  if (!number) return { ok: false, status: 400, code: 'invalid_phone', error: 'Pick a number from the search results first.' };
  const auth = providerAuth(env);
  if (!auth.configured) return { ok: false, status: 503, code: 'calls_not_configured', error: 'Add Twilio credentials to buy a real number.', missing: auth.missing };
  if (!(input && input.confirm === true)) {
    return { ok: false, status: 428, code: 'confirmation_required', error: 'Confirm the number purchase before it is bought.', plan: { number, masked: maskPhone(number) } };
  }
  const form = { PhoneNumber: number };
  if (input && input.friendlyName) form.FriendlyName = String(input.friendlyName).slice(0, 60);
  const r = await twilioRequest(auth, '/IncomingPhoneNumbers.json', { method: 'POST', form, timeoutMs, fetchImpl });
  if (!r.ok) return providerFailure('Twilio could not buy the number', r);
  return { ok: true, number: mapTwilioNumber(r.data || { phone_number: number }) };
}
// Release a number so it stops billing.
async function releaseNumber(sid, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const id = String(sid || '').trim();
  if (!/^PN[A-Za-z0-9]{10,40}$/.test(id)) return { ok: false, status: 400, code: 'invalid_number_sid', error: 'A valid Twilio number SID is required.' };
  const auth = providerAuth(env);
  if (!auth.configured) return { ok: false, status: 503, code: 'calls_not_configured', error: 'Add Twilio credentials first.', missing: auth.missing };
  if (!(arguments[1] && arguments[1].confirm === true)) return { ok: false, status: 428, code: 'confirmation_required', error: 'Confirm releasing this number first.' };
  const r = await twilioRequest(auth, `/IncomingPhoneNumbers/${encodeURIComponent(id)}.json`, { method: 'DELETE', timeoutMs, fetchImpl });
  if (!r.ok && r.status !== 404) return providerFailure('Twilio could not release the number', r);
  return { ok: true, sid: id };
}
// WhatsApp: wa.me click-to-chat link with the message prefilled. Works for any
// phone with WhatsApp, no API key needed; the user taps send in WhatsApp.
function whatsappLink(input) {
  const raw = input && typeof input === 'object' ? input : {};
  let number = normalizePhone(raw.to);
  if (!number) return { ok: false, error: 'Enter a phone number in international format, e.g. +966501234567.' };
  const text = String(raw.message == null ? '' : raw.message).trim().slice(0, 1500);
  const digits = number.replace(/^\+/, '');
  const url = `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  return { ok: true, to: number, message: text, url };
}
// Optional WhatsApp Cloud API send when WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID are set.
async function sendWhatsApp(input, { env = process.env, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const to = normalizePhone(raw.to);
  if (!to) return { ok: false, status: 400, code: 'invalid_phone', error: 'Enter a phone number in international format, e.g. +966501234567.' };
  const message = String(raw.message == null ? '' : raw.message).trim().slice(0, 1500);
  if (!message) return { ok: false, status: 400, code: 'invalid_message', error: 'Write the WhatsApp message first.' };
  const token = String(env.WHATSAPP_TOKEN || '').trim();
  const phoneId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const base = String(env.WHATSAPP_API_BASE || 'https://graph.facebook.com').replace(/\/+$/, '') || 'https://graph.facebook.com';
  const version = String(env.WHATSAPP_API_VERSION || 'v21.0').trim();
  const missing = [];
  if (!token) missing.push('WHATSAPP_TOKEN');
  if (!phoneId) missing.push('WHATSAPP_PHONE_NUMBER_ID');
  const link = whatsappLink({ to, message });
  if (missing.length) return { ok: false, status: 503, code: 'whatsapp_not_configured', error: 'WhatsApp Cloud API is not configured on the server. Add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID, or use the wa.me link.', missing, link: link.url };
  if (!(raw.confirm === true)) return { ok: false, status: 428, code: 'confirmation_required', error: 'Confirm the WhatsApp message before sending.', plan: { to: maskPhone(to), message, link: link.url } };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/${version}/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace(/^\+/, ''), type: 'text', text: { preview_url: false, body: message } }),
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) return { ok: false, status: 502, code: 'provider_error', error: `WhatsApp could not send: ${providerMessage(data, `HTTP ${res.status}`)}`.slice(0, 400), link: link.url };
    const id = data && Array.isArray(data.messages) && data.messages[0] ? data.messages[0].id : null;
    return { ok: true, to, toMasked: maskPhone(to), id, link: link.url };
  } catch (err) {
    return { ok: false, status: 502, code: 'provider_error', error: `WhatsApp could not send: ${String((err && err.message) || err).slice(0, 200)}`, link: link.url };
  } finally { clearTimeout(timer); }
}
module.exports = {
  E164,
  MAX_MESSAGE,
  DEFAULT_VOICE,
  DEFAULT_LANGUAGE,
  LIVE_STATUSES,
  VOICE_PRESETS,
  LANGUAGES,
  normalizePhone,
  maskPhone,
  escapeXml,
  buildTwiml,
  sanitizeVoice,
  sanitizeLanguage,
  resolveLanguage,
  voiceLanguage,
  voicesFor,
  languageLabel,
  detectLanguage,
  defaultVoiceFor,
  validateCall,
  getConfig,
  publicStatus,
  previewCall,
  placeCall,
  endCall,
  fetchCallStatus,
  providerAuth,
  TWILIO_CONSOLE_URL,
  TWILIO_BILLING_URL,
  TWILIO_ERROR_HINTS,
  classifyTwilioError,
  providerFailure,
  accountHealth,
  normalizeCountry,
  sanitizeAreaCode,
  searchAvailableNumbers,
  listOwnedNumbers,
  buyNumber,
  releaseNumber,
  whatsappLink,
  sendWhatsApp,
};
