# API reference

Base: `http://localhost:8787` (override with `PORT`).

## Chat / fetch / view
- `POST /api/chat` — `{messages, model, provider?, upstreamModel?}` → `{answer, ...}`.
- `POST /api/fetch` — `{url}` → `{title, text}`.
- `GET /api/view?url=...` — sandboxed HTML document for the iframe.
- `GET /api/title?url=...` — `{title}`.
- `POST /api/search` — DuckDuckGo HTML parse (flaky in some environments).
- `GET /api/status` — configured providers, call readiness (no secrets).

## Veyra outgoing calls

Server-side Twilio integration. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`
and `TWILIO_FROM_NUMBER` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET`) before
starting the server. Without them every call endpoint returns `503
calls_not_configured` and nothing is dialed or stored.

- `GET /api/calls/status` — `{configured, provider, from, missing, features, note}`.
  `features.voices` lists the voice presets (`auto`, `en-joanna`, `en-matthew`,
  `ar-zeina`, `ar-hala`, `ar-zayd`) and `features.autoLanguage` is `true`.
- `GET /api/calls` — recent call history (masked numbers, status, `duration`,
  `answeredBy` once known).
- `POST /api/calls` — `{to, message, voice?, language?, agent?, preview?, confirm?}`.
  - `preview: true` validates and returns `{plan, needsConfirm}` without dialing.
  - Without `confirm: true` returns `428 confirmation_required` (never dials).
  - With `confirm: true` places a Twilio call with inline TwiML `<Say>` and returns `{call}`.
  - Validation: E.164 phone (`+` + 8–15 digits), message 1–1500 chars.
  - When `language` is omitted it is detected from the message: Arabic text
    (`\u0600–\u06FF`) → `arb` with `Polly.Zeina`; otherwise `en-US` with
    `Polly.Joanna` (Twilio retired the old `alice` voice). Pass `voice` and/or
    `language` to override. Arabic dialects: `arb` (Zeina) or `ar-AE` with
    `Polly.Hala-Neural` / `Polly.Zayd-Neural`.
- `POST /api/calls/end` — `{sid}` ends an in-progress call.
- `POST /api/calls/refresh` — `{sid}` fetches the live Twilio status and updates
  the stored record (`status`, `duration`, `answeredBy`, `endedAt`); returns
  `{ok, sid, status, duration, answeredBy, call}`. `503` when unconfigured,
  `400` on an invalid SID, `502 provider_error` if Twilio fails.
- `POST /api/calls/clear` — `{}` clears stored call history and returns
  `{ok: true, calls: []}`.

Optional env: `TWILIO_TWIML_URL` (webhook mode for an interactive conversation),
`TWILIO_STATUS_CALLBACK_URL` (delivery/status webhook).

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
