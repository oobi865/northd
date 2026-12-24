# API reference

Base: `http://localhost:8787` (override with `PORT`).

## Chat / fetch / view
- `POST /api/chat` — `{messages, model, provider?, upstreamModel?}` → `{answer, ...}`.
- `POST /api/fetch` — `{url}` → `{title, text}`.
- `GET /api/view?url=...` — sandboxed HTML document for the iframe.
- `GET /api/title?url=...` — `{title}`.
- `POST /api/search` — DuckDuckGo HTML parse (flaky in some environments).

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
