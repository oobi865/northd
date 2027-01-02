# API reference

Base: `http://localhost:8787` (override with `PORT`).
Legacy: every `/api/veyora/*` route also answers on `/api/veyra/*` (pre-rename clients), `/api/status` returns the same block under `veyora` and `veyra`, and the agent id `veyra` resolves to `veyora`.

## Chat / fetch / view
- `POST /api/chat` — `{messages, model, provider?, upstreamModel?, agent?}` → `{answer, ...}`. With `agent` (a valid agent id) the server prepends that agent's identity, soul, memory and saved skills as a system message.
- `POST /api/fetch` — `{url}` → `{title, text}`.
- `GET /api/view?url=...` — sandboxed HTML document for the iframe.
- `GET /api/title?url=...` — `{title}`.
- `POST /api/search` — DuckDuckGo HTML parse (flaky in some environments).
- `GET /api/status` — configured providers, call readiness (no secrets).

## Veyora outgoing calls

Server-side Twilio integration. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`
and `TWILIO_FROM_NUMBER` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET`) before
starting the server. Without them every call endpoint returns `503
calls_not_configured` and nothing is dialed or stored.

- `GET /api/calls/status` — `{configured, provider, from, missing, features, note}`.
  `features.languages` lists all 65 Twilio `<Say>` locales
  (`{code, label, native, voice, voices[]}`, verified against Twilio's voice
  table) and `features.languageCount` is the total. `features.voices` keeps the
  quick presets (`auto`, `en-joanna`, `ar-zeina`, `es-lucia`, `fr-celine`,
  `de-vicki`, `zh-zhiyu`, `ja-mizuki`, `ko-seoyeon`, …) and
  `features.autoLanguage` is `true`.
- `GET /api/calls` — recent call history (masked numbers, status, `duration`,
  `answeredBy` once known).
- `POST /api/calls` — `{to, message, voice?, language?, agent?, preview?, confirm?}`.
  - `preview: true` validates and returns `{plan, needsConfirm}` without dialing.
  - Without `confirm: true` returns `428 confirmation_required` (never dials).
  - With `confirm: true` places a Twilio call with inline TwiML `<Say>` and returns `{call}`.
  - Validation: E.164 phone (`+` + 8–15 digits), message 1–1500 chars.
  - When `language` is omitted (or `auto`) it is detected from the message:
    script first (Arabic → `arb`, Japanese kana → `ja-JP`, Hangul → `ko-KR`,
    Han → `cmn-CN`, Hebrew → `he-IL`, Cyrillic → `ru-RU`, Devanagari → `hi-IN`,
    Thai, Greek, and the other Indic scripts), then common words/accents for
    Latin-script languages (Spanish, French, German, Italian, Portuguese,
    Dutch, Turkish, Polish, Czech, Romanian, Vietnamese, Indonesian, Swedish,
    Danish, Norwegian), else `en-US`.
  - `language` accepts Twilio locale codes and short aliases (`ar`, `ar-SA`,
    `en`, `fr`, `zh`, `zh-TW`, `yue`, `no`, `he`, `fil`, …); underscores and
    case are normalized.
  - `voice` must be one Twilio lists for the chosen locale; an unknown or
    mismatched voice falls back to that locale's default, so `<Say>` never
    gets an invalid voice/language pair. Defaults: `en-US` → `Polly.Joanna`
    (Twilio retired the old `alice` voice), Arabic → `Polly.Zeina` (`arb`) or
    `Polly.Hala-Neural`/`Polly.Zayd-Neural` (`ar-AE`), and so on per locale.
  - The preview/plan includes `languageLabel` (native name) for display.
  - Per-agent call voice: when `voice`/`language` are omitted or `auto`, the
    named agent's saved `voice`/`language` (from `POST /api/veyora/agents/:id/update`)
    is used; explicit values in the request always win. A chosen voice with
    `language: "auto"` keeps that voice and uses its own locale (e.g.
    `Polly.Joey` → `en-US`, `Polly.Zeina` → `arb`), so the TwiML pair is
    always valid.
- `POST /api/calls/end` — `{sid}` ends an in-progress call.
- `POST /api/calls/refresh` — `{sid}` fetches the live Twilio status and updates
  the stored record (`status`, `duration`, `answeredBy`, `endedAt`); returns
  `{ok, sid, status, duration, answeredBy, call}`. `503` when unconfigured,
  `400` on an invalid SID, `502 provider_error` if Twilio fails.
- `POST /api/calls/clear` — `{}` clears stored call history and returns
  `{ok: true, calls: []}`.

Optional env: `TWILIO_TWIML_URL` (webhook mode for an interactive conversation),
`TWILIO_STATUS_CALLBACK_URL` (delivery/status webhook).

## Veyora agents
Agents live in `DATA_DIR/veyora/agents/<id>/` (`identity.md`, `soul.md`,
`memory.md`) with `index.json`. Built-ins (`veyora`, `scout`, `scribe`) are
seeded on first read from `NorthD/veyora/`.
- `GET /api/veyora/agents` → `[{id, name, description, builtin, creator, owner, default, createdAt, updatedAt}]`, Veyora first.
- `GET /api/veyora/agent?agent=<id>` → the same fields plus `identity, soul, memory`. `400 bad agent id`, `404 unknown agent`. The pre-rename id `veyra` is accepted and resolved to `veyora`.
- `POST /api/veyora/agents` — `{id?, name, description?, persona?, voice?, language?, creator?: "user"|"veyora", token?}`.
  - `id` is optional: slugified from `name` and made unique (`tutor`, `tutor-2`, …). An explicit duplicate id returns `409 {code:"exists"}`.
  - `persona` is written into `identity.md`; `soul.md` and `memory.md` get templates.
  - `201 {ok:true, id, agent}`. `400 name_required` / `bad_id`, `429 rate_limited`.
  - `owner` is the signed-in username for `token`, else `local`; `creator` records `user` or `veyora`.
- `POST /api/veyora/agent` — `{agent, name: "identity"|"soul"|"memory", content, token?}` → `{ok:true, agent, name}`. `404 unknown agent`, `403 forbidden` for another user's agent, `413 too_large`.
- `POST /api/veyora/agents/:id/update` — `{name?, description?, voice?, language?, token?}` → `{ok:true, agent}`. `voice` is a Twilio voice name (`Polly.Joey`) or `auto`/empty; `language` is a locale code (`en-US`, `arb`) or `auto`/empty. Invalid values are cleared rather than stored. Agent payloads include `voice` and `language`.
- `DELETE /api/veyora/agents/:id` — `{token?}` → `{ok:true, id}`. Built-ins return `403 {code:"builtin_agent"}`; another user's agent `403 forbidden`; missing `404`.
## Veyora routines
Routines are server-side scheduled prompts stored in `DATA_DIR/veyora/routines.json`.
A 20-second background runner fires due routines while the server is up (even
with no browser open); set `NORTHD_ROUTINE_RUNNER=0` to disable it. The model
call uses `NORTHD_ROUTINE_PROVIDER` (default `pollinations`), or the selected
provider's key. Results are appended to the agent's `memory.md`.
- `GET /api/veyora/routines` → `{routines:[{id, name, prompt, freq, time, weekday, everyMinutes, runAt, enabled, agent, skill, deliver, deliverTo, createdAt, updatedAt, lastRun, lastOutput, lastError, lastStatus, runCount, nextRun}], running}`.
- `POST /api/veyora/routines` — `{name (≤80), prompt (≤4000), freq: "manual"|"once"|"daily"|"weekly"|"interval", time "HH:MM", weekday 0–6, everyMinutes 5–10080, runAt (ms) or minutesFromNow (for once), agent, skill, deliver: "none"|"mail", deliverTo, enabled}` → `201 {ok:true, routine}`.
  - `400 name_required` / `prompt_required` / `run_at_required` / `run_at_past` / `deliver_to_required` / `unknown_skill`, `404 unknown agent`, `429 rate_limited`.
  - `once` disables itself after it runs; re-enabling a finished one-time routine without a new `runAt` needs a fresh time.
- `POST /api/veyora/routines/:id/update` — any of the same fields (omitted fields keep their values) → `{ok:true, routine}`.
- `DELETE /api/veyora/routines/:id` → `{ok:true, id}`.
- `POST /api/veyora/routines/:id/run` — runs it now → `{ok:true, routine, delivered, deliveryError}`; a model failure returns `502 {ok:false, code:"provider_error", routine}` and is recorded in `lastError`.
## Veyora skills
- `GET /api/veyora/skills?agent=<id>` → `{skills:[{id, agent, name, description, steps, createdAt, updatedAt}], agents:[{id, name}]}`.
- `POST /api/veyora/skills` — `{agent, name (≤60), description (≤240), steps (≤8000), id?}` → `201 {ok:true, skill}`. The id is a unique slug (`-2`, `-3` on collision); an explicit duplicate returns `409 {code:"exists"}`. `400 name_required` / `steps_required` / `bad_id`, `404 unknown agent`.
- `POST /api/veyora/skills/:id/update` — `{name?, description?, steps?}` → `{ok:true, skill}`; `DELETE /api/veyora/skills/:id` → `{ok:true, id}`.
- Skills are injected into `POST /api/chat` (with `agent`), the Veyora run prompt, and routines that run as that agent (or attach a skill).
## Veyora approvals
Per-action rules decide whether a side-effect action runs immediately or waits
for a click. Actions: `call`, `mail`, `whatsapp`, `buy_number`,
`release_number`, `shell`. Defaults are `auto`; set any to `ask`.
- `GET /api/veyora/approvals` → `{rules:{call:"auto"|"ask", …}, actions:[…], pending:[{id, action, summary, payload, agent, source, status, createdAt, decidedAt}]}`.
- `POST /api/veyora/approvals/rules` — `{call:"ask", …}` → `{ok:true, rules}`.
- When a rule is `ask`, the action endpoint answers `428 {ok:false, code:"approval_required", error:"Waiting for your approval: …", approval}` and does **not** act. The stored payload drops `token` and `approvalId`; pending requests expire after 30 minutes.
- `POST /api/veyora/approvals/:id/approve` → `{ok:true, approval, result, resultStatus}` — executes the action once through the same core as the direct endpoint and returns its real result (`result.ok === false` with the provider error, e.g. `mail_not_configured`, when it fails).
- `POST /api/veyora/approvals/:id/deny` → `{ok:true, approval}`. A second decision returns `409 already_decided`; unknown id `404 not_found`.
- `POST /api/veyora/approvals/clear` → `{ok:true, removed, pending}` removes decided history.
## Real phone numbers
- `GET /api/calls/numbers` → `{configured, missing, owned:[{sid, number, friendlyName, locality, region, country, capabilities}], health, whatsapp:{configured, missing, linkMode:true}}`. `health` is the Twilio account diagnosis (see below); add `?refresh=1` to bypass the 45 s cache.
- `GET /api/calls/status` now also returns `health` (the same diagnosis), `healthy` (boolean) and `problem` (`health.issue` or `null`). `?refresh=1` forces a fresh check.
- `POST /api/calls/numbers/search` — `{country?: "US"|"GB"|"SA"|…, areaCode?, limit?}` → `{ok, country, areaCode, numbers:[…]}` (voice-capable Twilio inventory). `503 calls_not_configured` without Twilio credentials.
- `POST /api/calls/numbers/buy` — `{number, confirm?: true, friendlyName?}`. Without `confirm:true` returns `428 confirmation_required` with a plan; with it, buys the number on Twilio, stores it in `DATA_DIR/numbers.json`, and uses it as the caller ID when `TWILIO_FROM_NUMBER` is unset.
- `POST /api/calls/numbers/release` — `{sid, confirm: true}` releases the number (stops billing); `428` without confirmation, `400 invalid_number_sid` for a bad SID.
### Twilio account health + billing diagnosis
`health` = `{ok, configured, status, type, balance, currency, healthy, issue, checkedAt}` (plus `missing` when unconfigured, `providerStatus` on an HTTP error).
- `status`: `active` | `suspended` | `closed` | `unconfigured` | `error`; `type`: `Full` | `Trial`; `balance`: number or `null`; `currency`: e.g. `USD`.
- `issue`: `null` when healthy, otherwise `{kind, title, fix, link, warning?}`:
  - `missing` — "Twilio needed" + the exact env vars to add.
  - `billing` — "Twilio account is suspended" (status not active), "No balance left" (balance ≤ 0), or "Twilio account is not active" (Twilio error 20005/10001/21472/30002). Links to `https://console.twilio.com/us1/account/billing`.
  - `closed` — "Twilio account is closed".
  - `trial` — "Trial account" (`warning: true`; calls only to verified numbers, can't buy numbers, upgrade fix) or "Trial accounts cannot buy numbers" (error 21404).
  - `low_balance` — "Low balance" (`warning: true`, shows the real balance).
  - `auth` — "Twilio rejected the credentials" (20003 / HTTP 401/403).
  - `rate_limit` (20429 / 429), `unavailable` (21422), `invalid` (21421), `from` (21606), `provider` ("Twilio did not answer").
  - `warning: true` means the account still works for calls (Trial, low balance); everything else blocks calls and number purchases.
- Every Twilio-backed endpoint (`/api/calls`, `/api/calls/end`, `/api/calls/refresh`, `/api/calls/numbers/search|buy|release`) returns `502 provider_error` with `{error, providerStatus, providerCode, billing}` when Twilio refuses; `billing` is the same `{kind, title, fix, link}` object.
- `call-core.js` exports `TWILIO_CONSOLE_URL`, `TWILIO_BILLING_URL`, `TWILIO_ERROR_HINTS`, `classifyTwilioError(data, httpStatus)`, `providerFailure(prefix, result, fallback)` and `accountHealth({env, fetchImpl, timeoutMs})`.
- `TWILIO_API_BASE` overrides `https://api.twilio.com` (used by tests with a local mock).
## WhatsApp
- `POST /api/whatsapp/preview` — `{to, message?}` → `{ok, to, toMasked, message, link, apiConfigured}`. `link` is `https://wa.me/<digits>?text=<message>`; `400 invalid_phone`.
- `POST /api/whatsapp/send` — `{to, message, confirm: true}`. Without `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` returns `503 whatsapp_not_configured` with the `wa.me` link. Without `confirm:true` returns `428 confirmation_required`. With both, sends through the WhatsApp Cloud API (`v21.0/<phone-number-id>/messages`) and returns `{ok, id, link}`.
## Veyora Mail (own domain only)
Email is sent from a mailbox on a domain **you own** — consumer mailboxes
(`gmail.com`, `hotmail.com`, `outlook.com`, `yahoo.com`, `icloud.com`,
`proton.me`, …) are rejected as a sender domain with
`domainError: "consumer_domain"`. The default sender is `veyora@northd.email`
(override with `NORTHD_MAIL_DOMAIN` / `NORTHD_MAIL_LOCAL`).
Provider: **Resend** when `RESEND_API_KEY` is set, else **SMTP**
(`SMTP_HOST`, `SMTP_PORT` default 587, `SMTP_USER`, `SMTP_PASS`,
`SMTP_SECURE`, `SMTP_TLS`). Without either, every send returns
`503 mail_not_configured` with the `missing` env vars and never fakes a send.
- `GET /api/mail/status` — `{configured, provider, domain, local, address,
  missing, domainError, domainValid, note}` (no secrets). `domainError` is
  `consumer_domain` for gmail.com/hotmail.com/etc. or `invalid_domain`.
- `GET /api/mail` — `{sent, inbox}` history (last 200 each, stored in
  `DATA_DIR/mail.json`).
- `POST /api/mail` — `{to, subject, body, agent?, preview?, confirm?}`.
  - `to` is one address or a comma-separated list (max 5); `subject` 1–200
    chars (newlines stripped); `body` 1–20,000 chars.
  - `preview: true` validates and returns `{ok, preview, needsConfirm, plan}`
    where `plan` has `from`, `fromName`, `fromHeader` (`Veyora <veyora@domain>`),
    `to`, `subject`, `bodyPreview`, `agent`, `domain`, `provider`.
  - Without `confirm: true` returns `428 confirmation_required` (never sends).
  - With `confirm: true` sends through Resend (`POST {RESEND_API_BASE}/emails`,
    `Authorization: Bearer …`) or SMTP (`EHLO`, `STARTTLS` if offered,
    `AUTH LOGIN`, `MAIL FROM`/`RCPT TO`/`DATA` with a UTF-8 MIME body), records
    the message and returns `{ok, message}`. Provider failures return
    `502 provider_error`. Rate limit: 10/min.
  - The sender mailbox is per agent: `veyora@domain`, `support@domain`, …
- `POST /api/mail/inbound` — `{from, to?, subject?, text}` stores an incoming
  message in the inbox. If `NORTHD_MAIL_WEBHOOK_SECRET` is set, the request
  must carry it in the `x-northd-mail-secret` header (or `secret` body field),
  else `401`.
- `POST /api/mail/clear` — `{}` empties sent + inbox history.

## Persistent cloud computers
Named computers that survive restarts: each has a record in
`DATA_DIR/computers.json` and its own workspace directory
`DATA_DIR/computers/<id>/workspace` (seeded with `README.md`).
Types: `linux` (bash), `mac` (zsh), `posix` (sh), `windows` (powershell).
A type is only available when its shell exists on the host; creating or
running an unavailable type returns `409`.
- `GET /api/cloud/computers` — `{computers:[{id,name,type,label,shell,os,
  createdAt,lastStartedAt,workspace,running,uptime}], types:[{id,label,shell,
  os,available}], isolation:{docker, mode:"host-shell", note}}`.
- `POST /api/cloud/computers` — `{name?, type?}` → `201 {computer}`.
- `GET /api/cloud/computers/:id` — `{computer}` (`404` if unknown).
- `DELETE /api/cloud/computers/:id` — stops the shell, deletes the record and
  the workspace directory → `{ok, id}`.
- `POST /api/cloud/computers/:id/start` — `{}` → `{ok, sessionId, computer,
  workspace}`; starts a PTY in the computer's workspace (`HOME`/`NORTHD_HOME`
  point there) and attaches to the Terminal SSE stream. Idempotent:
  `{alreadyRunning: true}` if already running.
- `POST /api/cloud/computers/:id/stop` — `{}` → `{ok, computer}` (workspace
  files are kept).
- `POST /api/cloud/computers/:id/run` — `{command, timeoutMs?, confirm?}` →
  `{output, exitCode, timedOut, truncated, computerId, workspace, cwd}`.
  Runs in the computer's workspace. Destructive commands (`rm -rf`, `mkfs`,
  …) return `{dangerous: true}` unless `confirm: true`. Max 120 s, 200 KB.
- `GET /api/cloud/computers/:id/files?path=.` — directory listing.
- `GET /api/cloud/computers/:id/file?path=...` — `{content}` of a text file.
- `POST /api/cloud/computers/:id/file` — `{path, content, mode?}` (`mode`:
  `"write"` or `"append"`) → `{ok, path, size, mode, diff}`. Files are capped
  at 2 MB; any path that escapes the workspace returns `400`.

## Terminal
- `POST /api/terminal/sessions` — `{shell}` → `{id, shell}`.
- `POST /api/terminal/sessions/:id/input` — `{data}`.
- `POST /api/terminal/sessions/:id/kill`.
- `GET /api/terminal/sessions/:id/output` — SSE.

## Cloud computer (new)
- `GET /api/cloud/types` — `{types:[{id,label,shell,available}]}`.
- `POST /api/cloud/run` — `{command, shell?, timeoutMs?}` → `{output, exitCode, timedOut, truncated}`.
- `GET /api/cloud/vms` — `{vms:[{id,name,type,shell,createdAt}]}`.
- `POST /api/cloud/vms` — `{type?, name?}` → created VM (`201`).
- `POST /api/cloud/vms/:id/input` — `{data}`.
- `GET /api/cloud/vms/:id/output` — SSE (replays buffer).
- `POST /api/cloud/vms/:id/kill` — `{}` → `{ok:true}`.

See `COMMANDS.md` for ready-to-run `curl` examples.

## Security notes
- `/api/fetch`, `/api/view`, `/api/title` and `/api/proxy` block localhost,
  private-network and link-local targets, and follow redirects manually so
  each hop is re-checked.
- `/api/cloud/*` runs commands as the server user; only expose the server on a
  machine you control or behind auth.
- Call credentials stay server-side; `/api/calls/status` and history mask
  phone numbers and never return tokens.
- Mail credentials (`RESEND_API_KEY`, `SMTP_PASS`, `NORTHD_MAIL_WEBHOOK_SECRET`)
  stay server-side; `/api/mail/status` only reports whether they exist.
  Consumer domains (gmail.com, hotmail.com, …) are refused as a sender domain.
  `/api/mail/inbound` accepts a shared secret header for webhook relays.
- Cloud computer files are confined to `DATA_DIR/computers/<id>/workspace`
  (path traversal is rejected with `400`); `/api/cloud/computers/:id/run`
  executes as the server user, with the same destructive-command guard as
  `/api/cloud/run`.
- Approval rules are a convenience on top of the existing confirmations, not a
  substitute for them: destructive shell commands and paid actions still ask
  for `confirm: true`, and an approval only ever runs the exact payload that
  was queued, once, before its 30-minute expiry. Queued payloads never contain
  tokens. Anyone who can reach the server can change rules or approve queued
  actions, so keep the server on a machine you control or behind auth.
