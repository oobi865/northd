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
// A chosen voice with language=auto keeps the voice and uses its own locale.
const vAuto = CallCore.validateCall({ to: '+966501234567', message: 'مرحبا، تذكير أن الحصة تبدأ الخامسة.', voice: 'Polly.Joey', language: 'auto' });
ok(vAuto.ok && vAuto.value.language === 'en-US' && vAuto.value.voice === 'Polly.Joey', 'explicit voice + auto language keeps the voice and its locale', vAuto);
const vAr = CallCore.validateCall({ to: '+966501234567', message: 'Hello', voice: 'Polly.Zeina', language: 'auto' });
ok(vAr.ok && vAr.value.language === 'arb' && vAr.value.voice === 'Polly.Zeina', 'Arabic voice + auto language picks Arabic', vAr);
const vArTwiml = CallCore.buildTwiml({ message: 'Hello', voice: 'Polly.Joey', language: 'auto' });
ok(/voice="Polly\.Joey"/.test(vArTwiml) && /language="en-US"/.test(vArTwiml), 'TwiML from an explicit voice is valid (voice matches language)', vArTwiml);
ok(CallCore.voiceLanguage('polly.joey') === 'en-US' && CallCore.voiceLanguage('Polly.Zeina') === 'arb' && CallCore.voiceLanguage('nope') === '' && CallCore.voiceLanguage('') === '', 'voiceLanguage maps voices to locales', CallCore.voiceLanguage('Polly.Zeina'));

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
const placed = await CallCore.placeCall({ to: '+966 50 123 4567', message: 'Hello from Veyora', confirm: true, agent: 'Tutor' }, { env, fetchImpl: okFetch });
ok(placed.ok && placed.call.sid === 'CA1234567890abcdef1234567890' && placed.call.status === 'queued' && placed.call.to === '+966501234567', 'placeCall returns call record', placed);
ok(seenUrl === `https://api.twilio.com/2010-04-01/Accounts/${FAKE_SID}/Calls.json`, 'placeCall posts to Twilio Calls endpoint', seenUrl);
ok(seenOpts.method === 'POST' && seenOpts.headers.Authorization.startsWith('Basic ') && !seenOpts.headers.Authorization.includes('secret-token'), 'placeCall uses Basic auth header without leaking token in body', seenOpts.headers);
const form = new URLSearchParams(seenOpts.body);
ok(form.get('To') === '+966501234567' && form.get('From') === '+15550001111' && form.get('Twiml').includes('Hello from Veyora'), 'placeCall sends To/From/Twiml form', seenOpts.body);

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

// ---- Real numbers + WhatsApp ----
const pa = CallCore.providerAuth({ TWILIO_ACCOUNT_SID: 'AC' + '1'.repeat(32), TWILIO_AUTH_TOKEN: 'tok' });
ok(pa.configured && pa.missing.length === 0 && pa.authUser === 'AC' + '1'.repeat(32), 'providerAuth works without a From number');
const pa2 = CallCore.providerAuth({});
ok(!pa2.configured && pa2.missing.includes('TWILIO_ACCOUNT_SID') && pa2.missing.includes('TWILIO_AUTH_TOKEN'), 'providerAuth lists missing creds', pa2.missing);
ok(CallCore.normalizeCountry('sa') === 'SA' && CallCore.normalizeCountry('bad!') === 'US' && CallCore.normalizeCountry('') === 'US', 'normalizeCountry defaults + uppercases');
ok(CallCore.sanitizeAreaCode(' 05-0x ') === '050' && CallCore.sanitizeAreaCode(null) === '', 'sanitizeAreaCode strips non-digits');
let numSeen = null;
const numFetch = async (url, opts) => { numSeen = { url, opts }; return { ok: true, status: 200, text: async () => JSON.stringify({ available_phone_numbers: [{ phone_number: '+14155550101', friendly_name: '(415) 555-0101', locality: 'San Francisco', region: 'CA', iso_country: 'US', capabilities: { voice: true, sms: true, mms: true } }, { phone_number: '+14155550102', capabilities: { voice: false } }] }) }; };
const found = await CallCore.searchAvailableNumbers({ country: 'us', areaCode: '415', limit: 5 }, { env, fetchImpl: numFetch });
ok(found.ok && found.country === 'US' && found.numbers.length === 1 && found.numbers[0].number === '+14155550101' && found.numbers[0].masked.startsWith('+14'), 'searchAvailableNumbers maps results + keeps voice-capable numbers only', found);
ok(/\/AvailablePhoneNumbers\/US\/Local\.json\?/.test(numSeen.url) && /AreaCode=415/.test(numSeen.url) && /VoiceEnabled=true/.test(numSeen.url) && /PageSize=5/.test(numSeen.url), 'search builds Twilio inventory query', numSeen.url);
ok(numSeen.opts.headers.Authorization.startsWith('Basic '), 'search uses Basic auth');
const foundUnconf = await CallCore.searchAvailableNumbers({ country: 'US' }, { env: {}, fetchImpl: numFetch });
ok(!foundUnconf.ok && foundUnconf.status === 503 && foundUnconf.code === 'calls_not_configured', 'search reports unconfigured', foundUnconf);
const foundErr = await CallCore.searchAvailableNumbers({ country: 'US' }, { env, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ message: 'Invalid country' }) }) });
ok(!foundErr.ok && foundErr.status === 502 && /Invalid country/.test(foundErr.error), 'search surfaces provider error', foundErr);
const ownedFetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ incoming_phone_numbers: [{ sid: 'PN' + '1'.repeat(32), phone_number: '+15551234567', friendly_name: 'Veyora', capabilities: { voice: true, sms: true } }] }) });
const owned = await CallCore.listOwnedNumbers({ env, fetchImpl: ownedFetch });
ok(owned.ok && owned.numbers.length === 1 && owned.numbers[0].sid.startsWith('PN') && owned.numbers[0].number === '+15551234567', 'listOwnedNumbers maps owned numbers', owned);
let buySeen = null;
const buyFetch = async (url, opts) => { buySeen = { url, opts }; return { ok: true, status: 201, text: async () => JSON.stringify({ sid: 'PN' + '2'.repeat(32), phone_number: '+14155550101', friendly_name: 'Veyora', capabilities: { voice: true, sms: true } }) }; };
const buyNo = await CallCore.buyNumber({ number: '+14155550101' }, { env, fetchImpl: buyFetch });
ok(!buyNo.ok && buyNo.status === 428 && buyNo.code === 'confirmation_required' && buyNo.plan.number === '+14155550101' && !buySeen, 'buyNumber requires confirmation before spending', buyNo);
const buyBad = await CallCore.buyNumber({ number: 'nope' }, { env, fetchImpl: buyFetch });
ok(!buyBad.ok && buyBad.status === 400 && buyBad.code === 'invalid_phone', 'buyNumber validates E.164', buyBad);
const bought = await CallCore.buyNumber({ number: '+14155550101', confirm: true, friendlyName: 'Veyora' }, { env, fetchImpl: buyFetch });
ok(bought.ok && bought.number.sid === 'PN' + '2'.repeat(32) && bought.number.number === '+14155550101', 'buyNumber returns the bought number', bought);
ok(/\/IncomingPhoneNumbers\.json$/.test(buySeen.url) && buySeen.opts.method === 'POST' && new URLSearchParams(buySeen.opts.body).get('PhoneNumber') === '+14155550101' && new URLSearchParams(buySeen.opts.body).get('FriendlyName') === 'Veyora', 'buyNumber posts PhoneNumber + FriendlyName', buySeen.opts.body);
const buyErr = await CallCore.buyNumber({ number: '+14155550101', confirm: true }, { env, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ message: 'Number unavailable' }) }) });
ok(!buyErr.ok && buyErr.status === 502 && /Number unavailable/.test(buyErr.error), 'buyNumber surfaces provider error', buyErr);
let relSeen = null;
const relFetch = async (url, opts) => { relSeen = { url, opts }; return { ok: true, status: 204, text: async () => '' }; };
const relNo = await CallCore.releaseNumber('PN' + '2'.repeat(32), { env, fetchImpl: relFetch });
ok(!relNo.ok && relNo.status === 428 && !relSeen, 'releaseNumber requires confirmation');
const relBad = await CallCore.releaseNumber('not-a-sid', { env, fetchImpl: relFetch });
ok(!relBad.ok && relBad.status === 400 && relBad.code === 'invalid_number_sid', 'releaseNumber validates SID');
const rel = await CallCore.releaseNumber('PN' + '2'.repeat(32), { env, fetchImpl: relFetch, confirm: true });
ok(rel.ok && rel.sid === 'PN' + '2'.repeat(32) && relSeen.opts.method === 'DELETE', 'releaseNumber deletes the number', rel);
// WhatsApp
const wa = CallCore.whatsappLink({ to: '+966 50 123 4567', message: 'Hello there & welcome' });
ok(wa.ok && wa.to === '+966501234567' && wa.url === 'https://wa.me/966501234567?text=Hello%20there%20%26%20welcome', 'whatsappLink builds a wa.me link with prefilled text', wa.url);
const wa2 = CallCore.whatsappLink({ to: '+966501234567' });
ok(wa2.ok && wa2.url === 'https://wa.me/966501234567', 'whatsappLink without message is a plain chat link', wa2.url);
ok(!CallCore.whatsappLink({ to: '123' }).ok, 'whatsappLink rejects invalid numbers');
const waUnconf = await CallCore.sendWhatsApp({ to: '+966501234567', message: 'hi' }, { env: {} });
ok(!waUnconf.ok && waUnconf.status === 503 && waUnconf.code === 'whatsapp_not_configured' && waUnconf.link === 'https://wa.me/966501234567?text=hi', 'sendWhatsApp reports unconfigured + gives link', waUnconf);
const waEnv = { WHATSAPP_TOKEN: 'wa-tok', WHATSAPP_PHONE_NUMBER_ID: '123456' };
const waNo = await CallCore.sendWhatsApp({ to: '+966501234567', message: 'hi' }, { env: waEnv, fetchImpl: async () => { throw new Error('should not call'); } });
ok(!waNo.ok && waNo.status === 428 && waNo.code === 'confirmation_required', 'sendWhatsApp requires confirmation');
let waSeen = null;
const waFetch = async (url, opts) => { waSeen = { url, opts }; return { ok: true, status: 200, text: async () => JSON.stringify({ messages: [{ id: 'wamid.123' }] }) }; };
const waSent = await CallCore.sendWhatsApp({ to: '+966 50 123 4567', message: 'hi', confirm: true }, { env: waEnv, fetchImpl: waFetch });
ok(waSent.ok && waSent.id === 'wamid.123' && waSent.to === '+966501234567', 'sendWhatsApp returns message id', waSent);
ok(/\/v21\.0\/123456\/messages$/.test(waSeen.url) && waSeen.opts.headers.Authorization === 'Bearer wa-tok' && JSON.parse(waSeen.opts.body).to === '966501234567' && JSON.parse(waSeen.opts.body).text.body === 'hi', 'sendWhatsApp posts Cloud API payload', waSeen.opts.body);
const waErr = await CallCore.sendWhatsApp({ to: '+966501234567', message: 'hi', confirm: true }, { env: waEnv, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: 'Recipient not on WhatsApp' } }) }) });
ok(!waErr.ok && waErr.status === 502 && /Recipient not on WhatsApp/.test(waErr.error) && waErr.link.startsWith('https://wa.me/'), 'sendWhatsApp surfaces provider error + fallback link', waErr);

// ---- Twilio billing / account diagnostics ----
const tb_cls = (code, extra = {}, status = 400) => CallCore.classifyTwilioError({ code, message: 'x', ...extra }, status);
ok(tb_cls(20005).kind === 'billing' && /balance is \$0/.test(tb_cls(20005).fix) && tb_cls(20005).link === CallCore.TWILIO_BILLING_URL, 'classify 20005 → billing + balance fix + billing link', tb_cls(20005));
ok(tb_cls(10001).kind === 'billing' && tb_cls(21472).kind === 'billing' && tb_cls(30002).kind === 'billing' && /suspended/.test(tb_cls(30002).title), 'classify 10001/21472/30002 → billing/suspended');
ok(tb_cls(10002).kind === 'trial' && tb_cls(21404).kind === 'trial' && /cannot buy numbers/i.test(tb_cls(21404).title), 'classify 10002/21404 → trial limits');
ok(tb_cls(21422).kind === 'unavailable' && tb_cls(21421).kind === 'invalid' && tb_cls(21606).kind === 'from', 'classify 21422/21421/21606 → number/caller-id problems');
ok(tb_cls(20003).kind === 'auth' && /credentials/.test(tb_cls(20003).title) && tb_cls(20003).link === CallCore.TWILIO_CONSOLE_URL, 'classify 20003 → bad credentials + console link');
ok(tb_cls(20429).kind === 'rate_limit', 'classify 20429 → rate limit');
ok(CallCore.classifyTwilioError({ message: 'Insufficient balance for this request' }, 400).kind === 'billing', 'message-only "Insufficient balance" → billing');
ok(CallCore.classifyTwilioError({ message: 'Payment overdue; account suspended' }, 400).kind === 'billing', 'message-only "suspended" → billing');
ok(CallCore.classifyTwilioError({ message: 'Trial account restriction' }, 400).kind === 'trial', 'message-only "trial" → trial');
ok(CallCore.classifyTwilioError({ message: 'Authenticate' }, 401).kind === 'auth' && CallCore.classifyTwilioError({}, 403).kind === 'auth', 'HTTP 401/403 → auth');
ok(CallCore.classifyTwilioError({}, 429).kind === 'rate_limit' && CallCore.classifyTwilioError({ message: 'Something odd' }, 400) === null, 'HTTP 429 → rate limit; unknown → null');
const tb_pf = CallCore.providerFailure('Twilio could not place the call', { ok: false, status: 400, data: { code: 20005, message: 'Account not active' } });
ok(tb_pf.ok === false && tb_pf.status === 502 && tb_pf.code === 'provider_error' && tb_pf.providerCode === 20005 && tb_pf.providerStatus === 400 && tb_pf.billing && tb_pf.billing.kind === 'billing' && /Twilio could not place the call: Account not active/.test(tb_pf.error), 'providerFailure attaches billing + provider code', tb_pf);
const tb_pfPlain = CallCore.providerFailure('Twilio failed', { ok: false, status: 500, data: { message: 'boom' } });
ok(tb_pfPlain.ok === false && tb_pfPlain.billing === undefined && /boom/.test(tb_pfPlain.error), 'providerFailure without a known code has no billing hint', tb_pfPlain);
const tb_callBilling = await CallCore.placeCall({ to: '+966501234567', message: 'Hello', confirm: true }, { env, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ code: 20005, message: 'Account not active' }) }) });
ok(!tb_callBilling.ok && tb_callBilling.status === 502 && tb_callBilling.billing && tb_callBilling.billing.kind === 'billing' && tb_callBilling.providerCode === 20005, 'placeCall Twilio 20005 carries billing diagnosis', tb_callBilling);
const tb_buyTrial = await CallCore.buyNumber({ number: '+14155550101', confirm: true }, { env, fetchImpl: async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ code: 21404, message: 'Trial account cannot purchase' }) }) });
ok(!tb_buyTrial.ok && tb_buyTrial.status === 502 && tb_buyTrial.billing && tb_buyTrial.billing.kind === 'trial' && /Upgrade/.test(tb_buyTrial.billing.fix), 'buyNumber trial 21404 carries trial upgrade fix', tb_buyTrial);
const tb_searchBilling = await CallCore.searchAvailableNumbers({ country: 'US' }, { env, fetchImpl: async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ code: 20003, message: 'Authenticate' }) }) });
ok(!tb_searchBilling.ok && tb_searchBilling.billing && tb_searchBilling.billing.kind === 'auth', 'searchAvailableNumbers 20003 carries auth diagnosis', tb_searchBilling);
// accountHealth
const tb_unconf = await CallCore.accountHealth({ env: {}, fetchImpl: async () => { throw new Error('should not call'); } });
ok(tb_unconf.ok === false && tb_unconf.configured === false && tb_unconf.status === 'unconfigured' && tb_unconf.healthy === false && tb_unconf.issue.kind === 'missing' && tb_unconf.issue.title === 'Twilio needed' && tb_unconf.missing.includes('TWILIO_ACCOUNT_SID') && tb_unconf.missing.includes('TWILIO_AUTH_TOKEN') && /Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN/.test(tb_unconf.issue.fix), 'accountHealth unconfigured → Twilio needed with missing keys', tb_unconf);
const tb_healthFetch = (acc, bal, seen) => async (url, opts) => {
  if (seen) seen.push({ url: String(url), auth: opts && opts.headers && opts.headers.Authorization });
  if (/Balance\.json/.test(String(url))) {
    if (bal && bal.__fail) return { ok: false, status: bal.__fail, text: async () => JSON.stringify({ message: 'nope' }) };
    return { ok: true, status: 200, text: async () => JSON.stringify(bal || { balance: '12.29', currency: 'USD' }) };
  }
  if (acc && acc.__status) return { ok: false, status: acc.__status, text: async () => JSON.stringify(acc.body || { code: 20003, message: 'Authenticate' }) };
  return { ok: true, status: 200, text: async () => JSON.stringify(acc || { sid: env.TWILIO_ACCOUNT_SID, status: 'active', type: 'Full' }) };
};
let tb_hSeen = [];
const tb_hOk = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'active', type: 'Full' }, { balance: '12.29', currency: 'USD' }, tb_hSeen) });
ok(tb_hOk.ok === true && tb_hOk.configured === true && tb_hOk.status === 'active' && tb_hOk.type === 'Full' && tb_hOk.balance === 12.29 && tb_hOk.currency === 'USD' && tb_hOk.healthy === true && tb_hOk.issue === null && typeof tb_hOk.checkedAt === 'number', 'accountHealth active Full with balance is healthy', tb_hOk);
ok(tb_hSeen.length === 2 && tb_hSeen.some((x) => new RegExp('/2010-04-01/Accounts/' + env.TWILIO_ACCOUNT_SID + '\\.json$').test(x.url)) && tb_hSeen.some((x) => /\/Balance\.json$/.test(x.url)) && tb_hSeen.every((x) => x.auth === 'Basic ' + Buffer.from(env.TWILIO_ACCOUNT_SID + ':' + env.TWILIO_AUTH_TOKEN).toString('base64')), 'accountHealth reads account + balance with basic auth', tb_hSeen.map((x) => x.url));
const tb_hTrial = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'active', type: 'Trial' }, { balance: '5.00', currency: 'USD' }) });
ok(tb_hTrial.ok === true && tb_hTrial.issue && tb_hTrial.issue.kind === 'trial' && tb_hTrial.issue.warning === true && tb_hTrial.issue.title === 'Trial account' && tb_hTrial.healthy === true && /verified numbers/.test(tb_hTrial.issue.fix) && tb_hTrial.issue.link === CallCore.TWILIO_BILLING_URL, 'accountHealth Trial → warning with limits + upgrade fix', tb_hTrial.issue);
const tb_hSusp = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'suspended', type: 'Full' }, { balance: '-1.50', currency: 'USD' }) });
ok(tb_hSusp.ok === true && tb_hSusp.status === 'suspended' && tb_hSusp.healthy === false && tb_hSusp.issue.kind === 'billing' && tb_hSusp.issue.title === 'Twilio account is suspended' && !tb_hSusp.issue.warning && tb_hSusp.issue.link === CallCore.TWILIO_BILLING_URL && tb_hSusp.balance === -1.5, 'accountHealth suspended → billing problem', tb_hSusp);
const tb_hClosed = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'closed', type: 'Full' }, { balance: '0', currency: 'USD' }) });
ok(tb_hClosed.issue && tb_hClosed.issue.kind === 'closed' && /closed/.test(tb_hClosed.issue.title) && tb_hClosed.healthy === false, 'accountHealth closed → closed problem', tb_hClosed.issue);
const tb_hZero = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'active', type: 'Full' }, { balance: '0.00', currency: 'USD' }) });
ok(tb_hZero.healthy === false && tb_hZero.issue.kind === 'billing' && tb_hZero.issue.title === 'No balance left' && /USD 0\.00/.test(tb_hZero.issue.fix), 'accountHealth active with $0 → No balance left', tb_hZero.issue);
const tb_hLow = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'active', type: 'Full' }, { balance: '0.50', currency: 'EUR' }) });
ok(tb_hLow.healthy === true && tb_hLow.issue.kind === 'low_balance' && tb_hLow.issue.warning === true && /EUR 0\.50/.test(tb_hLow.issue.fix) && tb_hLow.currency === 'EUR', 'accountHealth low balance → warning', tb_hLow.issue);
const tb_hAuth = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ __status: 401 }) });
ok(tb_hAuth.ok === false && tb_hAuth.configured === true && tb_hAuth.status === 'error' && tb_hAuth.healthy === false && tb_hAuth.issue.kind === 'auth' && tb_hAuth.providerStatus === 401 && /credentials/.test(tb_hAuth.issue.title), 'accountHealth 401 → bad credentials problem', tb_hAuth);
const tb_hNet = await CallCore.accountHealth({ env, fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND api.twilio.com'); } });
ok(tb_hNet.ok === false && tb_hNet.status === 'error' && tb_hNet.healthy === false && tb_hNet.issue.kind === 'provider' && tb_hNet.issue.title === 'Twilio did not answer' && /ENOTFOUND/.test(tb_hNet.issue.fix), 'accountHealth network failure → Twilio did not answer', tb_hNet);
const tb_hNoBal = await CallCore.accountHealth({ env, fetchImpl: tb_healthFetch({ status: 'active', type: 'Full' }, { __fail: 500 }) });
ok(tb_hNoBal.ok === true && tb_hNoBal.healthy === true && tb_hNoBal.balance === null && tb_hNoBal.issue === null && tb_hNoBal.currency === 'USD', 'accountHealth tolerates a failed balance read on an active account', tb_hNoBal);
console.log(`call core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
