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

## Email (Veyra Mail)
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
