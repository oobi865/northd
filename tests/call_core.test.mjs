// Unit tests for server/call-core.js — no network, mocked Twilio REST calls.
// Run: node tests/call_core.test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CallCore = require('../server/call-core.js');

let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

// Phone normalization + validation
ok(CallCore.normalizePhone('+966 50 123 4567') === '+966501234567', 'strips spaces from E.164');
ok(CallCore.normalizePhone('00966501234567') === '+966501234567', '00 prefix becomes +');
ok(CallCore.normalizePhone('0501234567') === '', 'local number without country code rejected');
ok(CallCore.normalizePhone('+12') === '', 'too-short number rejected');
ok(CallCore.maskPhone('+966501234567') === '+96••••••4567', 'maskPhone hides middle digits');

const bad = CallCore.validateCall({ to: 'not-a-phone', message: 'hi' });
ok(!bad.ok && bad.code === 'invalid_phone' && bad.status === 400, 'invalid phone rejected', bad);
const noMsg = CallCore.validateCall({ to: '+966501234567', message: '   ' });
ok(!noMsg.ok && noMsg.code === 'invalid_message', 'empty message rejected', noMsg);
const tooLong = CallCore.validateCall({ to: '+966501234567', message: 'x'.repeat(1501) });
ok(!tooLong.ok && tooLong.code === 'message_too_long', 'message over 1500 chars rejected', tooLong);
const good = CallCore.validateCall({ to: '+966 50 123 4567', message: 'Hello <there> & "welcome"', voice: 'bad voice!', language: 'en-US', agent: 'Tutor' });
ok(good.ok && good.value.to === '+966501234567' && good.value.voice === 'Polly.Joanna' && good.value.agent === 'tutor' && good.value.language === 'en-US', 'valid input normalized + sanitized', good);
const arabic = CallCore.validateCall({ to: '+966501234567', message: 'مرحبا، تذكير أن الحصة تبدأ الخامسة.' });
ok(arabic.ok && arabic.value.language === 'arb' && arabic.value.voice === 'Polly.Zeina', 'Arabic message auto-selects Arabic language + voice', arabic);
const forced = CallCore.validateCall({ to: '+966501234567', message: 'Hello', voice: 'Polly.Hala-Neural', language: 'ar-AE' });
ok(forced.ok && forced.value.language === 'ar-AE' && forced.value.voice === 'Polly.Hala-Neural', 'explicit voice/language preset is kept', forced);

// TwiML escaping
const twiml = CallCore.buildTwiml({ message: 'Hi <A&B> "x"', voice: 'Polly.Hala-Neural', language: 'ar-AE' });
ok(twiml.includes('<Say voice="Polly.Hala-Neural" language="ar-AE">Hi &lt;A&amp;B&gt; &quot;x&quot;</Say>'), 'TwiML escapes XML and keeps a valid voice/language', twiml);
const twimlBad = CallCore.buildTwiml({ message: 'ok', voice: '"><script>', language: 'not a lang' });
ok(twimlBad.includes('voice="Polly.Joanna"') && twimlBad.includes('language="en-US"'), 'unsafe voice/language fall back to defaults', twimlBad);
const twimlAr = CallCore.buildTwiml({ message: 'مرحبا', language: 'ar-AE' });
ok(twimlAr.includes('voice="Polly.Hala-Neural"') && twimlAr.includes('language="ar-AE"'), 'Gulf Arabic language falls back to its Twilio default voice', twimlAr);
const twimlVoiceMismatch = CallCore.buildTwiml({ message: 'hello', voice: 'Polly.Zeina', language: 'fr-FR' });
ok(twimlVoiceMismatch.includes('voice="Polly.Celine"') && twimlVoiceMismatch.includes('language="fr-FR"'), 'a voice Twilio does not list for the language falls back to that language default', twimlVoiceMismatch);

// Language catalogue (Twilio <Say> table)
ok(CallCore.LANGUAGES.length >= 60, 'language catalogue covers 60+ Twilio locales', CallCore.LANGUAGES.length);
ok(CallCore.LANGUAGES.every((l) => l.voice && l.voices.includes(l.voice)), 'every locale default voice is listed for that locale');
ok(CallCore.resolveLanguage('ar') === 'arb' && CallCore.resolveLanguage('ar-SA') === 'arb' && CallCore.resolveLanguage('en') === 'en-US' && CallCore.resolveLanguage('EN-gb') === 'en-GB' && CallCore.resolveLanguage('zh') === 'cmn-CN' && CallCore.resolveLanguage('fr_FR') === 'fr-FR', 'resolveLanguage maps aliases and case/underscore variants', [CallCore.resolveLanguage('ar-SA'), CallCore.resolveLanguage('EN-gb'), CallCore.resolveLanguage('fr_FR')]);
ok(CallCore.resolveLanguage('xx-YY') === '', 'unknown language is not resolved');
ok(CallCore.detectLanguage('こんにちは、明日の会議は10時です。') === 'ja-JP', 'Japanese kana detected');
ok(CallCore.detectLanguage('안녕하세요, 내일 회의는 10시입니다.') === 'ko-KR', 'Korean Hangul detected');
ok(CallCore.detectLanguage('你好，明天下午三点开会。') === 'cmn-CN', 'Chinese Han detected');
ok(CallCore.detectLanguage('שלום, יש פגישה מחר.') === 'he-IL', 'Hebrew detected');
ok(CallCore.detectLanguage('Привет, напоминаю о встрече завтра.') === 'ru-RU', 'Russian Cyrillic detected');
ok(CallCore.detectLanguage('नमस्ते, कल की मीटिंग याद दिलानी है।') === 'hi-IN', 'Hindi Devanagari detected');
ok(CallCore.detectLanguage('สวัสดี พรุ่งนี้มีการประชุม') === 'th-TH', 'Thai detected');
ok(CallCore.detectLanguage('Γεια σου, αύριο έχουμε συνάντηση.') === 'el-GR', 'Greek detected');
ok(CallCore.detectLanguage('Bonjour, rappel: demain à 17h.') === 'fr-FR', 'French Latin hints detected');
ok(CallCore.detectLanguage('Hola, te recuerdo que mañana tienes cita.') === 'es-ES', 'Spanish Latin hints detected');
ok(CallCore.detectLanguage('Guten Morgen, Erinnerung an den Termin morgen.') === 'de-DE', 'German Latin hints detected');
ok(CallCore.detectLanguage('Merhaba, yarın için hatırlatma.') === 'tr-TR', 'Turkish Latin hints detected');
ok(CallCore.detectLanguage('Xin chào, nhắc bạn ngày mai họp nhé.') === 'vi-VN', 'Vietnamese diacritics detected');
ok(CallCore.detectLanguage('Cześć, przypomnienie na jutro.') === 'pl-PL', 'Polish diacritics detected');
ok(CallCore.detectLanguage('Hello, just a reminder for tomorrow.') === 'en-US', 'plain English falls back to en-US');
const jpCall = CallCore.validateCall({ to: '+81312345678', message: 'こんにちは、明日の会議は10時です。' });
ok(jpCall.ok && jpCall.value.language === 'ja-JP' && jpCall.value.voice === 'Polly.Mizuki', 'Japanese call gets ja-JP + Mizuki automatically', jpCall);
const frCall = CallCore.validateCall({ to: '+33612345678', message: 'Bonjour, rappel: demain à 17h.' });
ok(frCall.ok && frCall.value.language === 'fr-FR' && frCall.value.voice === 'Polly.Celine', 'French call gets fr-FR + Celine automatically', frCall);

// Status when unconfigured
const status0 = CallCore.publicStatus({});
ok(status0.configured === false && status0.missing.includes('TWILIO_ACCOUNT_SID') && status0.missing.includes('TWILIO_AUTH_TOKEN') && status0.missing.includes('TWILIO_FROM_NUMBER'), 'publicStatus lists missing vars', status0);
ok(!JSON.stringify(status0).includes('authToken') && !JSON.stringify(status0).includes('accountSid'), 'publicStatus exposes no secret keys', status0);

// Build the fake Account SID at runtime so secret scanners don't flag a test literal.
const FAKE_SID = ['AC', '1234567890abcdef', '1234567890abcdef'].join('');
const env = {
  TWILIO_ACCOUNT_SID: FAKE_SID,
  TWILIO_AUTH_TOKEN: 'secret-token',
  TWILIO_FROM_NUMBER: '+15550001111',
};
const status1 = CallCore.publicStatus(env);
ok(status1.configured === true && status1.from === '+15••••••1111' && status1.features.interactive === false, 'publicStatus configured masks from number', status1);
ok(Array.isArray(status1.features.voices) && status1.features.voices.some((v) => v.id === 'ar-zeina') && status1.features.autoLanguage === true, 'publicStatus exposes voice presets + auto language', status1.features);

// Preview without confirm
const prev = CallCore.previewCall({ to: '+966501234567', message: 'Reminder: class at 5.' }, env);
ok(prev.ok && prev.needsConfirm && prev.plan.to === '+966501234567' && prev.plan.from === '+15550001111', 'previewCall returns plan without dialing', prev);
const prevUnconf = CallCore.previewCall({ to: '+966501234567', message: 'x' }, {});
ok(!prevUnconf.ok && prevUnconf.status === 503 && prevUnconf.code === 'calls_not_configured', 'preview reports not configured', prevUnconf);

// placeCall without confirm → 428, no fetch
let fetched = 0;
const fakeFetch = async (url, opts) => { fetched++; return { ok: true, status: 201, text: async () => JSON.stringify({ sid: 'CA1234567890abcdef1234567890', status: 'queued', direction: 'outbound-api' }) }; };
const noConfirm = await CallCore.placeCall({ to: '+966501234567', message: 'hi' }, { env, fetchImpl: fakeFetch });
ok(!noConfirm.ok && noConfirm.status === 428 && noConfirm.code === 'confirmation_required' && fetched === 0, 'placeCall refuses without confirm and never calls Twilio', noConfirm);

const unconf = await CallCore.placeCall({ to: '+966501234567', message: 'hi', confirm: true }, { env: {}, fetchImpl: fakeFetch });
ok(!unconf.ok && unconf.status === 503 && unconf.code === 'calls_not_configured' && fetched === 0, 'placeCall unconfigured returns 503 without dialing', unconf);

// placeCall happy path
let seenUrl = '', seenOpts = null;
const okFetch = async (url, opts) => { seenUrl = url; seenOpts = opts; return { ok: true, status: 201, text: async () => JSON.stringify({ sid: 'CA1234567890abcdef1234567890', status: 'queued', direction: 'outbound-api' }) }; };
const placed = await CallCore.placeCall({ to: '+966 50 123 4567', message: 'Hello from Veyra', confirm: true, agent: 'Tutor' }, { env, fetchImpl: okFetch });
ok(placed.ok && placed.call.sid === 'CA1234567890abcdef1234567890' && placed.call.status === 'queued' && placed.call.to === '+966501234567', 'placeCall returns call record', placed);
ok(seenUrl === `https://api.twilio.com/2010-04-01/Accounts/${FAKE_SID}/Calls.json`, 'placeCall posts to Twilio Calls endpoint', seenUrl);
ok(seenOpts.method === 'POST' && seenOpts.headers.Authorization.startsWith('Basic ') && !seenOpts.headers.Authorization.includes('secret-token'), 'placeCall uses Basic auth header without leaking token in body', seenOpts.headers);
const form = new URLSearchParams(seenOpts.body);
ok(form.get('To') === '+966501234567' && form.get('From') === '+15550001111' && form.get('Twiml').includes('Hello from Veyra'), 'placeCall sends To/From/Twiml form', seenOpts.body);

// placeCall webhook mode
const wh = await CallCore.placeCall({ to: '+966501234567', message: 'x', confirm: true, mode: 'webhook' }, { env: { ...env, TWILIO_TWIML_URL: 'https://example.com/twiml' }, fetchImpl: okFetch });
ok(wh.ok && new URLSearchParams(seenOpts.body).get('Url') === 'https://example.com/twiml' && !new URLSearchParams(seenOpts.body).get('Twiml'), 'webhook mode uses Url instead of inline Twiml', seenOpts.body);

// Twilio error → 502 with message, no fake success
const errFetch = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ message: 'Authenticate' }) });
const failed = await CallCore.placeCall({ to: '+966501234567', message: 'hi', confirm: true }, { env, fetchImpl: errFetch });
ok(!failed.ok && failed.status === 502 && failed.code === 'provider_error' && /Authenticate/.test(failed.error), 'Twilio error surfaces as 502 provider_error', failed);

// endCall
const endFetch = async (url, opts) => { seenUrl = url; seenOpts = opts; return { ok: true, status: 200, text: async () => JSON.stringify({ sid: 'CA1234567890abcdef1234567890', status: 'completed' }) }; };
const ended = await CallCore.endCall('CA1234567890abcdef1234567890', { env, fetchImpl: endFetch });
ok(ended.ok && ended.status === 'completed' && /\/Calls\/CA1234567890abcdef1234567890\.json$/.test(seenUrl), 'endCall posts Status=completed', ended);
ok(new URLSearchParams(seenOpts.body).get('Status') === 'completed', 'endCall sends Status=completed form field', seenOpts.body);
const badSid = await CallCore.endCall('not-a-sid', { env, fetchImpl: okFetch });
ok(!badSid.ok && badSid.status === 400, 'endCall rejects invalid SID', badSid);

// fetchCallStatus
const statusFetch = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ sid: 'CA1234567890abcdef1234567890', status: 'completed', duration: '12', answered_by: 'human' }) });
const live = await CallCore.fetchCallStatus('CA1234567890abcdef1234567890', { env, fetchImpl: statusFetch });
ok(live.ok && live.status === 'completed' && live.duration === 12 && live.answeredBy === 'human', 'fetchCallStatus reports status + duration', live);
const liveBad = await CallCore.fetchCallStatus('nope', { env, fetchImpl: statusFetch });
ok(!liveBad.ok && liveBad.status === 400 && liveBad.code === 'invalid_call_sid', 'fetchCallStatus rejects invalid SID', liveBad);
const liveUnconf = await CallCore.fetchCallStatus('CA1234567890abcdef1234567890', { env: {}, fetchImpl: statusFetch });
ok(!liveUnconf.ok && liveUnconf.status === 503 && liveUnconf.code === 'calls_not_configured', 'fetchCallStatus reports unconfigured', liveUnconf);

console.log(`call core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
