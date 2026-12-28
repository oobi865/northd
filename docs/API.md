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
