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

## Supported versions
Security fixes are applied to the current `main` branch.
