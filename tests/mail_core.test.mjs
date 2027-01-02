// Unit tests for Veyora Mail core (server/mail-core.js): own-domain addresses,
// consumer-domain refusal, validation, Resend transport (mocked fetch), and a
// real SMTP conversation against a local mock SMTP server.
// Run: node tests/mail_core.test.mjs
import { createRequire } from 'node:module';
import net from 'node:net';
const require = createRequire(import.meta.url);
const MailCore = require('../server/mail-core.js');

let pass = 0, fail = 0;
const eq = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('FAIL', name, extra ?? ''); } };

// --- domain + address rules ---
eq(MailCore.DEFAULT_DOMAIN === 'northd.email', 'default domain is northd.email');
eq(MailCore.normalizeDomain('@NorthD.Email.') === 'northd.email', 'normalizeDomain trims @ and trailing dot, lowercases');
eq(MailCore.normalizeDomain('not a domain') === '', 'normalizeDomain rejects garbage');
eq(MailCore.isConsumerDomain('gmail.com') === true && MailCore.isConsumerDomain('HOTMAIL.com') === true, 'gmail/hotmail flagged as consumer domains');
eq(MailCore.isConsumerDomain('northd.email') === false, 'northd.email is not a consumer domain');
eq(MailCore.sanitizeLocal('Veyora!') === 'veyora', 'sanitizeLocal cleans punctuation');
eq(MailCore.sanitizeLocal('') === 'veyora', 'sanitizeLocal falls back to veyora');
eq(MailCore.addressFor('support', 'northd.email') === 'support@northd.email', 'addressFor builds local@domain');

const envDefault = {};
let cfg = MailCore.getConfig(envDefault);
eq(cfg.domain === 'northd.email' && cfg.address === 'veyora@northd.email' && cfg.configured === false, 'default config: veyora@northd.email, unconfigured', cfg);

// Consumer domain is refused as the sender domain.
const envGmail = { NORTHD_MAIL_DOMAIN: 'gmail.com', RESEND_API_KEY: 're_test' };
cfg = MailCore.getConfig(envGmail);
eq(cfg.domainError === 'consumer_domain' && cfg.configured === false && cfg.address === '', 'gmail.com rejected as sender domain even with a key', cfg);
const envHotmail = { NORTHD_MAIL_DOMAIN: 'hotmail.com', RESEND_API_KEY: 're_test' };
cfg = MailCore.getConfig(envHotmail);
eq(cfg.domainError === 'consumer_domain' && cfg.configured === false, 'hotmail.com rejected as sender domain', cfg);
const statusGmail = MailCore.publicStatus(envHotmail);
eq(statusGmail.configured === false && statusGmail.domainError === 'consumer_domain' && /gmail\.com or hotmail\.com/i.test(statusGmail.note), 'publicStatus explains consumer-domain refusal', statusGmail);
const prevGmail = MailCore.previewMail({ to: 'a@example.com', subject: 'Hi', body: 'Hello' }, envGmail);
eq(prevGmail.ok === false && prevGmail.status === 503 && prevGmail.code === 'mail_not_configured' && prevGmail.domainError === 'consumer_domain', 'preview refuses consumer-domain config', prevGmail);

// Custom domain + Resend key is configured.
const envResend = { NORTHD_MAIL_DOMAIN: 'pixelarts.email', RESEND_API_KEY: 're_test_key' };
cfg = MailCore.getConfig(envResend);
eq(cfg.configured === true && cfg.provider === 'resend' && cfg.address === 'veyora@pixelarts.email', 'custom domain + Resend key is configured', cfg);
const statusResend = MailCore.publicStatus(envResend);
eq(statusResend.configured === true && statusResend.address === 'veyora@pixelarts.email' && statusResend.features.customDomainOnly === true && statusResend.features.inbound === true && Array.isArray(statusResend.setup) && statusResend.setup.length >= 4, 'publicStatus exposes address, features, setup steps', statusResend);
const statusDefault = MailCore.publicStatus(envDefault);
eq(statusDefault.configured === false && statusDefault.address === 'veyora@northd.email' && statusDefault.missing.includes('RESEND_API_KEY'), 'unconfigured status shows default own-domain address + missing var', statusDefault);
const statusSmtpMissing = MailCore.publicStatus({ SMTP_HOST: 'smtp.example.com' });
eq(statusSmtpMissing.configured === false && statusSmtpMissing.missing.includes('SMTP_USER') && statusSmtpMissing.missing.includes('SMTP_PASS'), 'smtp config reports missing user/pass', statusSmtpMissing);

// --- validation ---
const v1 = MailCore.validateMail({ to: 'Bad Address', subject: 'Hi', body: 'x' });
eq(v1.ok === false && v1.code === 'invalid_to', 'invalid recipient rejected', v1);
const v2 = MailCore.validateMail({ to: 'a@example.com', subject: '  ', body: 'x' });
eq(v2.ok === false && v2.code === 'invalid_subject', 'empty subject rejected', v2);
const v3 = MailCore.validateMail({ to: 'a@example.com', subject: 'Hi', body: '   ' });
eq(v3.ok === false && v3.code === 'invalid_body', 'empty body rejected', v3);
const v4 = MailCore.validateMail({ to: 'A@Example.COM, b@example.com', subject: 'Hi\nthere', body: 'Hello' });
eq(v4.ok === true && v4.value.to.length === 2 && v4.value.to[0] === 'a@example.com' && v4.value.subject === 'Hi there', 'recipients split/normalized, subject newlines stripped', v4.value);
const v5 = MailCore.validateMail({ to: 'a@example.com', subject: 'x'.repeat(201), body: 'hi' });
eq(v5.ok === false && v5.code === 'subject_too_long', 'overlong subject rejected', v5);
const v6 = MailCore.validateMail({ to: 'a@example.com', subject: 'hi', body: 'x'.repeat(20001) });
eq(v6.ok === false && v6.code === 'body_too_long', 'overlong body rejected', v6);
const v7 = MailCore.validateMail({ to: 'a@example.com, b@example.com, c@example.com, d@example.com, e@example.com, f@example.com', subject: 'hi', body: 'x' });
eq(v7.ok === false && v7.code === 'too_many_recipients', 'recipient cap enforced', v7);

// --- preview / confirm gate ---
const prev = MailCore.previewMail({ to: 'friend@example.com', subject: 'Reminder', body: 'Class at 6:30.' }, envResend);
eq(prev.ok === true && prev.needsConfirm === true && prev.plan.from === 'veyora@pixelarts.email' && prev.plan.fromHeader === 'Veyora <veyora@pixelarts.email>' && prev.plan.provider === 'resend', 'preview returns own-domain plan', prev);

// --- Resend send (mock fetch) ---
let captured = null;
const mockFetch = async (url, opts) => {
  captured = { url, opts, body: JSON.parse(opts.body) };
  return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'msg_123' }) };
};
const noConfirm = await MailCore.sendMail({ to: 'friend@example.com', subject: 'Reminder', body: 'Class at 6:30.' }, { env: envResend, fetchImpl: mockFetch });
eq(noConfirm.ok === false && noConfirm.status === 428 && noConfirm.code === 'confirmation_required' && !captured, 'send without confirm returns 428 and never calls provider', noConfirm);
const sent = await MailCore.sendMail({ to: 'friend@example.com', subject: 'Reminder', body: 'Class at 6:30.', confirm: true, agent: 'support' }, { env: envResend, fetchImpl: mockFetch });
eq(sent.ok === true && sent.message.id === 'msg_123' && sent.message.from === 'support@pixelarts.email' && sent.message.provider === 'resend' && sent.message.status === 'sent', 'Resend send returns sent message', sent);
eq(captured && captured.url === 'https://api.resend.com/emails' && captured.body.from === 'Support <support@pixelarts.email>' && captured.body.to[0] === 'friend@example.com' && captured.body.subject === 'Reminder' && captured.body.text === 'Class at 6:30.' && captured.opts.headers.Authorization === 'Bearer re_test_key', 'Resend request uses own-domain From and bearer key', captured);
const failed = await MailCore.sendMail({ to: 'friend@example.com', subject: 'x', body: 'y', confirm: true }, {
  env: envResend,
  fetchImpl: async () => ({ ok: false, status: 422, text: async () => JSON.stringify({ message: 'Domain not verified' }) }),
});
eq(failed.ok === false && failed.status === 502 && failed.code === 'provider_error' && /Domain not verified/.test(failed.error), 'Resend error surfaces provider message', failed);
const unconfigured = await MailCore.sendMail({ to: 'friend@example.com', subject: 'x', body: 'y', confirm: true }, { env: envDefault, fetchImpl: mockFetch });
eq(unconfigured.ok === false && unconfigured.status === 503 && unconfigured.code === 'mail_not_configured', 'unconfigured send returns honest 503', unconfigured);

// --- MIME ---
const mime = MailCore.buildMime({ fromName: 'Veyora', fromAddr: 'veyora@northd.email', to: ['a@example.com'], subject: 'مرحبا', body: 'Hello\nWorld', date: 'Mon, 28 Dec 2026 10:00:00 GMT', messageId: 'abc', domain: 'northd.email' });
eq(/^From: Veyora <veyora@northd\.email>/m.test(mime.mime) && /^Message-ID: <abc@northd\.email>/m.test(mime.mime) && /^Subject: =\?UTF-8\?B\?/m.test(mime.mime), 'MIME has From, Message-ID, encoded non-ASCII subject', mime.mime.split('\r\n').slice(0, 6));

// --- inbound validation ---
const in1 = MailCore.validateInbound({ from: 'Person@Example.com', to: 'veyora@northd.email', subject: 'Re: Hi', text: 'Thanks!' });
eq(in1.ok === true && in1.value.from === 'person@example.com' && in1.value.subject === 'Re: Hi' && in1.value.text === 'Thanks!', 'inbound validates and normalizes', in1);
const in2 = MailCore.validateInbound({ from: 'nope', subject: 'x', text: 'y' });
eq(in2.ok === false && in2.code === 'invalid_from', 'inbound rejects bad from', in2);

// --- SMTP against a local mock server (no TLS, AUTH LOGIN) ---
const received = [];
const smtp = net.createServer((sock) => {
  let buf = '', inData = false, data = '', authStep = 0, user = '', pass = '';
  sock.write('220 mock.smtp ESMTP\r\n');
  sock.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
      if (inData) {
        if (line === '.') {
          inData = false;
          received.push({ data, user, pass, envelope: [] });
          sock.write('250 2.0.0 queued\r\n');
        } else data += line + '\r\n';
        continue;
      }
      if (authStep === 1) { user = Buffer.from(line, 'base64').toString('utf8'); authStep = 2; sock.write('334 UGFzc3dvcmQ6\r\n'); continue; }
      if (authStep === 2) { pass = Buffer.from(line, 'base64').toString('utf8'); authStep = 0; sock.write('235 2.7.0 ok\r\n'); continue; }
      if (/^EHLO/i.test(line)) sock.write('250-mock.smtp\r\n250 AUTH LOGIN\r\n');
      else if (/^HELO/i.test(line)) sock.write('250 mock.smtp\r\n');
      else if (/^AUTH LOGIN/i.test(line)) { authStep = 1; sock.write('334 VXNlcm5hbWU6\r\n'); }
      else if (/^MAIL FROM:/i.test(line)) sock.write('250 2.1.0 ok\r\n');
      else if (/^RCPT TO:/i.test(line)) sock.write('250 2.1.5 ok\r\n');
      else if (/^DATA/i.test(line)) { inData = true; sock.write('354 go ahead\r\n'); }
      else if (/^QUIT/i.test(line)) { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
  sock.on('error', () => {});
});
await new Promise((res) => smtp.listen(0, '127.0.0.1', res));
const port = smtp.address().port;
const envSmtp = { NORTHD_MAIL_DOMAIN: 'pixelarts.email', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_USER: 'veyora@pixelarts.email', SMTP_PASS: 'app-password', SMTP_TLS: 'false' };
const smtpRes = await MailCore.sendMail({ to: 'friend@example.com', subject: 'SMTP test', body: 'Sent over SMTP.', confirm: true }, { env: envSmtp });
eq(smtpRes.ok === true && smtpRes.message.provider === 'smtp' && smtpRes.message.from === 'veyora@pixelarts.email' && /@pixelarts\.email>$/.test(smtpRes.message.id), 'SMTP send succeeds against mock server', smtpRes);
eq(received.length === 1 && received[0].user === 'veyora@pixelarts.email' && received[0].pass === 'app-password' && /^From: Veyora <veyora@pixelarts\.email>/m.test(received[0].data) && /^Subject: SMTP test/m.test(received[0].data), 'SMTP server received AUTH LOGIN + own-domain MIME', received[0] && received[0].data.slice(0, 300));
const badAuth = await MailCore.sendMail({ to: 'friend@example.com', subject: 'x', body: 'y', confirm: true }, { env: { ...envSmtp, SMTP_PORT: '1' } });
eq(badAuth.ok === false && badAuth.code === 'provider_error', 'SMTP connection failure returns provider_error', badAuth);
await new Promise((res) => smtp.close(res));

console.log(`mail core: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
