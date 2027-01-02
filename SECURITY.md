# Security Policy

## Reporting a vulnerability
Please do not open a public issue for security problems. Report privately to
the project maintainers. Include the affected version/endpoint and, if
possible, a minimal reproduction.

## Scope and known risks
- `/api/cloud/run` and `/api/cloud/vms` execute commands as the server user on
  the host. They must only be exposed on a machine you control. Review
  anything destructive.
- `/api/view` is an open proxy for public http(s) pages by design; restrict it
  before any public deployment.
- The server blocks localhost/link-local targets for fetch/view, caps body/page
  sizes, and applies per-IP rate limits. It does not log provider keys.
- The browser never stores provider keys; the server adds them server-side.
- Outgoing calls (`/api/calls`) keep Twilio credentials server-side, require
  `confirm: true` before dialing, rate-limit call placement, and store only
  masked phone numbers and a short message preview. Without Twilio credentials
  the endpoints return 503 and never fake a call. `/api/calls/refresh` and
  `/api/calls/clear` are rate-limited, validate the SID format and never return
  credentials or full phone numbers.

## Supported versions
Security fixes are applied to the current `main` branch.

## Email (Veyora Mail)
- Email is sent only from a domain you own. Consumer mailbox domains
  (gmail.com, hotmail.com, outlook.com, yahoo.com, icloud.com, proton.me, …)
  are refused with `domainError: "consumer_domain"`.
- `RESEND_API_KEY`, `SMTP_PASS` and `NORTHD_MAIL_WEBHOOK_SECRET` are read from
  the server environment only and are never returned by any endpoint.
- Nothing is sent without `confirm: true`; the preview returns `428` without
  it. Sends are rate-limited (10/min).
- Inbound webhook (`POST /api/mail/inbound`) should be protected by setting
  `NORTHD_MAIL_WEBHOOK_SECRET` and passing it in `x-northd-mail-secret`.

## Cloud computers
- Each computer's files live under `DATA_DIR/computers/<id>/workspace`; path
  traversal outside it is rejected. Commands still run as the server user on
  the host — same trust model as `/api/cloud/run`.
## Veyora agents
- Agents are stored under `DATA_DIR/veyora/agents/<id>/`; ids must match
  `^[a-z0-9][a-z0-9_-]{0,63}$`, so path traversal is rejected with `400`.
- Built-in agents (`veyora`, `scout`, `scribe`) can be edited but not deleted
  (`403 builtin_agent`). Agents created by a signed-in user belong to that
  username; other visitors get `403 forbidden` on edit and delete. On a local
  (unsigned) deployment all agents are owned by `local`.
- Agent content is capped (identity/soul/memory 400,000 chars each; persona
  4,000; description 280; name 60). Creation/update/delete are rate-limited
  (60/min per IP).
## Real phone numbers + WhatsApp
- Twilio credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` or
  `TWILIO_API_KEY`/`TWILIO_API_SECRET`) stay server-side. The health check
  (`GET /api/calls/numbers`, `GET /api/calls/status`) only reports account
  state, type and balance (numbers, no secrets, no SID/token), is cached 45 s
  and never echoes Twilio's raw response. Error responses carry a classified
  `billing` hint (title/fix/link) plus Twilio's HTTP status and error code —
  never the credentials or the raw provider message beyond the existing
  error text. Buying a number
  spends money on the account: it requires `confirm: true` (`428` otherwise)
  and is rate-limited (6/min). Releasing also requires `confirm: true`.
- `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` stay server-side; the
  preview endpoint never returns them. Sending requires `confirm: true`
  (`428` otherwise). The `wa.me` link contains only the recipient number and
  the message the user typed.
## Veyora routines, skills and approvals
- Routines live in `DATA_DIR/veyora/routines.json` and skills in
  `DATA_DIR/veyora/skills.json`; names/prompts/steps are length-capped and
  control characters stripped. Routine prompts run as the named agent with
  that agent's identity, memory and skills; they never receive credentials.
  The runner is disabled with `NORTHD_ROUTINE_RUNNER=0`.
- Approval rules live in `DATA_DIR/veyora/approvals.json`. Defaults are
  `auto` (the existing confirmations still apply); `ask` makes the action
  endpoint return `428 approval_required` and queue the request instead of
  acting. Queued payloads drop `token` and `approvalId`, pending requests
  expire after 30 minutes, and each request can be decided exactly once
  (`409 already_decided` afterwards). Approving executes the queued payload
  through the same core as the direct endpoint; the result is returned as-is
  and never includes credentials.
- Read aloud runs entirely in the browser (`speechSynthesis`); nothing about
  the answer is sent to a third party by the server.
