# Architecture

## Layout
- `NorthD/` — the browser shell (`index.html`, `app.js`, `styles.css`, `art.css`,
  `ART-Direction.md`). Pages are fetched server-side and rendered in a
  sandboxed iframe.
- `server/` — local API (`server.js`) and the PTY relay (`pty-relay.py`).
- `AhmadGPT/` — the separate assistant app.
- `shared/pixel.js` — shared client helpers (`P`: fetch, chat, models, dom).
- `scripts/` — build/publish and store-submit automation.
- `Apple/` — macOS/iOS/visionOS app sources and built artifacts.

## Data flow
1. The browser calls the local server (`/api/fetch`, `/api/view`, `/api/chat`).
2. The server adds provider keys (server-side) and proxies to model providers.
3. `/api/view` returns a sandboxed HTML document so `X-Frame-Options` no longer
   blocks rendering; the opaque sandbox prevents the page from reading NorthD.

## Cloud computer
- `/api/cloud/run` spawns a one-shot shell command and captures output.
- `/api/cloud/vms` keeps persistent PTY sessions (backed by `pty-relay.py`),
  with SSE streaming, buffered replay, input and kill.
- Machine types map to shells; a type whose shell is missing on the host is
  reported unavailable and creation fails clearly.
