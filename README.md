# Pixel Arts — AhmadGPT + NorthD prototypes

This workspace contains two runnable apps from the Pixel Arts master prompt, plus a small local API server.

## Run locally

```bash
cd northd
node server/server.js
```

Open:

- http://localhost:8787/ — hub
- http://localhost:8787/AhmadGPT/
- http://localhost:8787/NorthD/

The server listens on port 8787 (override with `PORT`). By default it binds
`127.0.0.1`; set `HOST=0.0.0.0` (or run inside Codespaces, where it binds
`0.0.0.0` automatically) to reach it from another device.

## Codespaces / cloud computer

Open the repo in GitHub Codespaces (or VS Code Dev Containers). The
`.devcontainer/devcontainer.json` uses the Node 22 image, forwards port 8787,
and starts the server on `0.0.0.0` in `postStartCommand`. The port is labeled
NorthD and opens in the browser on attach. Logs: `/tmp/northd.log`.

The container includes Node and Python 3 (needed for the terminal/cloud PTY
relay). The Docker sandbox (`/api/cloud/sandbox/*`) needs a Docker daemon; in a
Codespace without Docker the client falls back to the host shell, or add a
`docker-in-docker` feature to the devcontainer.

## Providers (optional, server-side)

Set one or more before starting the server:

```bash
OPENAI_API_KEY=*** \
OPENAI_BASE_URL=https://api.openai.com/v1 \
OPENAI_MODEL=gpt-4.1-mini \
ANTHROPIC_API_KEY=... \
GEMINI_API_KEY=... \
node server/server.js
```

The Free model (`pollinations-free`) works without a key through
`https://text.pollinations.ai/openai`; optional `POLLINATIONS_API_KEY` raises
rate limits.

The browser never receives or stores provider keys. Requests go from the app to the local server, which adds the key and calls the provider. AGPT model IDs are rejected with `501 internal_not_deployed` because AGPT is Pixel Arts' own family and is not deployed here.

## AhmadGPT

Implemented:

- Conversation list, projects, active conversation, local persistence.
- Model picker with AGPT models shown but disabled ("not deployed") and external models filtered/labeled by tier.
- Text-file attachments (up to 300 KB) included in the prompt.
- Speech input via the browser's SpeechRecognition when available.
- Speech output via the device speech synthesis when enabled.
- User-approved memory facts prepended as a system message.
- Dark/light theme, export conversations JSON, clear conversations, API endpoint setting.
- Clear error states for missing keys, non-deployed AGPT, timeouts and rate limits.

Not implemented in this build: image/PDF understanding, voice models, streaming tokens, hosted AGPT inference, account/auth/billing.

## NorthD

Implemented:

- Multiple tabs, new tab page, private tabs, close/switch, per-tab back/forward.
- Address bar that detects URLs or falls back to a DuckDuckGo search URL.
- `/api/view` fetches a page server-side and serves it to a sandboxed iframe, which avoids `X-Frame-Options`/`frame-ancestors` blocking. The sandbox has opaque origin: scripts may run, but the page cannot read NorthD, its cookies, or its storage.
- Bookmarks, history, downloads (page text exported to a real file via Blob), modals and clearing.
- Profiles with separate data (`northd.data.<profileId>`).
- Five tiers with model access, feature gates and per-hour request counters. Switching is a local prototype control; pricing/purchase is not implemented.
- ClickGPT sidebar with model picker, conversation history, page context, summarize-page, selection ask.
- Veyora: task input, browse/AI permissions, fetch (URL or search fallback), analyze, activity log, STOP via AbortController, and cloud-computer command execution (see below). With the **Veyora Computer Hands** toggle on (formerly "Computer use"), Veyora runs an autonomous command loop instead of a single answer: it plans steps, runs them, and records the result in the activity log. When the Cloud computer permission is on and the task contains a code block or a `run:`/`execute:`/`cmd:` command, Veyora runs it on the server host and folds the output into its answer.
- Veyora outgoing calls: an **Outgoing call** card in the Veyora panel (phone in
  international format + message) and `/call +966501234567 <message>` in the
  task box. All 65 Twilio `<Say>` languages are supported: the language is
  detected from the message (Arabic, Japanese, Korean, Chinese, Hebrew, Russian,
  Hindi, Thai, Greek and other scripts; Spanish, French, German, Italian,
  Portuguese, Turkish, Vietnamese and more by words/accents) and spoken with a
  Twilio-verified voice for that locale (`Polly.Joanna` en-US, `Polly.Zeina`
  Arabic, `Polly.Hala-Neural`/`Polly.Zayd-Neural` Gulf Arabic, …). Pick a
  language and voice from the card's two selectors, or leave them on Auto.
  **Draft with Veyora** writes the spoken message in that language from your
  notes, **Refresh** and live polling pull status/duration from Twilio, and
  **Clear history** empties the log. Every call shows a confirmation with the
  number, caller ID, voice and exact message before dialing. Real calls go
  through Twilio when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and
  `TWILIO_FROM_NUMBER` are set; otherwise the UI says it is not configured and
  nothing is dialed. Call history stores masked numbers only. See
  `docs/API.md`.
- Veyora routines (Grok Bot / Hermes parity): scheduled prompts that run on the
  **server** — `server/routine-core.js` stores them in
  `DATA_DIR/veyora/routines.json` and a 20-second background runner
  (`startRoutineRunner`, off with `NORTHD_ROUTINE_RUNNER=0`) fires them while
  NorthD is closed. Frequencies: manual, once at a date/time, daily, weekly,
  every N minutes. Each routine names an agent (its identity, soul, memory and
  skills become the system prompt), can attach a saved skill, and can email
  the result through Veyora Mail. The Veyora panel's **Routines** card lists
  them with next run, last output/error, **Run now**, Edit, Pause and Delete.
  Results are appended to the agent's `memory.md`.
- Veyora skills: saved procedures per agent (`server/skill-core.js`,
  `DATA_DIR/veyora/skills.json`, unique slug ids, 60-char names, 8,000-char
  steps). Added/deleted in the agent editor, and injected into the prompt of
  `POST /api/chat` when it carries `agent`, into the Veyora run prompt, and
  into routines that run as that agent.
- Veyora approvals: per-action rules — **Phone calls, Email, WhatsApp
  messages, Buying a number, Releasing a number, Shell commands** — each set
  to *Allow automatically* (the default) or *Ask first*. With *Ask first* the
  action endpoint returns `428 {code:"approval_required", approval}` instead
  of acting, the request waits in the **Approvals** card (30-minute expiry,
  secrets stripped from the stored payload), and **Approve** runs it exactly
  once through the same core the direct endpoint uses, reporting the real
  result (including Twilio/mail diagnoses); **Deny** discards it. A second
  decision on the same request returns `409 already_decided`. The UI hands
  every 428 (call, mail, WhatsApp, number buy/release, cloud run, cloud
  computer) to the approval queue automatically.
- **Read aloud** for Veyora's answer (`#veyoraReadAloud`) uses the browser's
  speech synthesis in the device language and stops when a new run starts.
- Split screen with its own address bar.
- Theme presets (Liquid Blue, Midnight, Galaxy, Aqua, Gold, Cyber), custom accent, font, wallpaper upload (Pro/Ultra), animations, sidebar position, AI-generated themes (provider required).
- Settings, profile switching, built-in tools and custom site-shortcut registry, export/clear data, limitations list.

### NorthD toolbar

The browser toolbar currently provides:

- Back, forward, reload, an address/search bar with bookmark/history suggestions, page link actions, bookmarks, downloads, profiles, settings, and a Chrome-style tools menu.
- Page tools for page information, sharing the current link, copying a link/title/page text, editing page text, per-site zoom, and a local screen preview. Zoom and the night filter apply to the main preview pane; split screen keeps its own view.
- An Extensions panel with four built-in tools (NorthD banner hider & tracker warning, reader view, page notes, and a night filter) plus user-created **site shortcuts**. The banner hider hides NorthD's sponsored banner and warns about known tracker hosts; it does not block site ads or network requests. A custom entry stores a name, URL, and optional hostname match and opens that URL; it is not an extension runtime.
- ClickGPT, Veyora, and the AI-app launcher directly in the toolbar, plus the separate quick search/command bar.

The page area is a server-fetched, sandboxed iframe (`/api/view`) with an opaque origin. This can display pages that would otherwise reject embedding with `X-Frame-Options` or `frame-ancestors`, but it is not a full browser engine: the preview has no NorthD cookies, storage, login session, or payment access, and page content cannot read or control the NorthD shell. Text selected inside the frame cannot be read directly by the shell; use **Copy page text** when needed. Consequently NorthD cannot install or run Chrome Web Store extensions (`.crx`), inject arbitrary extension scripts, cast the page, or promise live editing of the original site. Reader view and edit mode may instead work with server-fetched page text or an editable copy.

**Share your screen** is a local browser preview. It uses the browser's `getDisplayMedia` permission to show a selected screen or window in NorthD while the stream is active; it does not upload, relay, or remotely transmit the screen to NorthD's server or another device. It requires a browser that supports display capture on HTTPS or localhost, and the user can stop the preview at any time.

Not implemented in this build: tab groups/sync, password manager, translation, AI Theme Store backend, form filling, full multi-agent workflows, and Chrome extension runtime support. Custom toolbar entries are URL shortcuts, not Chrome extensions. Cloud-computer command execution is real (one-shot plus named PTY virtual machines) but runs on the machine hosting the NorthD server, not in the browser sandbox. Outgoing calls speak a fixed message (or run your `TWILIO_TWIML_URL` webhook); they do not hold a free-form live AI conversation by themselves.

## Cloud computer

NorthD can run commands on the machine hosting the server and keep persistent
"virtual machines" (PTY sessions) open between runs. The UI lives behind a new
**Computer** tab in the sidebar, and is reachable from both ClickGPT
("Cloud computer" quick action) and Veyora ("Use cloud computer" / the cloud
permission).

- **Run a command now** — one-shot, returns stdout/stderr, exit code, and a
  timeout/truncation flag.
- **Virtual machines** — create a named, persistent VM of a chosen type, attach
  to it for interactive typing (streamed over SSE), and kill it. Types are
  `linux` (bash), `mac` (zsh) and `windows` (powershell). A type is marked
  unavailable when its shell is not installed on the host, and creation fails
  loudly rather than pretending a Windows machine exists on a Linux host.
- **Veyora integration** — with the Cloud computer permission enabled, a task
  containing a fenced code block or a `run:`/`execute:`/`cmd:` line has that
  command executed in the cloud computer before the page analysis, and the
  output is appended to the model's context.

API (same server that serves the browser):

- `GET  /api/cloud/types` — machine types, shells, and whether each shell exists on the host.
- `POST /api/cloud/run` — `{command, shell?, timeoutMs?}` → `{output, exitCode, timedOut, truncated}`.
- `GET  /api/cloud/vms` — list running VMs.
- `POST /api/cloud/vms` — `{type?, name?}` → creates a persistent VM (`201`).
- `POST /api/cloud/vms/:id/input` — `{data}` writes to the VM.
- `GET  /api/cloud/vms/:id/output` — SSE stream of the VM output (replays the buffer).
- `POST /api/cloud/vms/:id/kill` — terminates the VM.

**Persistent cloud computers** — the Computer tab's first section saves named
computers (Linux/bash, macOS/zsh, POSIX/sh, Windows/powershell) that survive
restarts. Each one keeps its own workspace folder (`DATA_DIR/computers/<id>/
workspace`), can be started (interactive shell in the Terminal), stopped, run
with one-off commands (`POST /api/cloud/computers/:id/run`, destructive
commands need `confirm: true`), and read/written through its own file API
(`/api/cloud/computers/:id/files|file`, 2 MB cap, traversal blocked). Types
whose shell is missing on the host are shown unavailable and refused with 409.

```text
GET    /api/cloud/computers                list saved computers + types + isolation info
POST   /api/cloud/computers                {name, type} → 201 {computer}
GET    /api/cloud/computers/:id            one computer
POST   /api/cloud/computers/:id/start      start its shell in the workspace
POST   /api/cloud/computers/:id/stop       stop the shell (files kept)
POST   /api/cloud/computers/:id/run        {command, timeoutMs?, confirm?} → output
GET    /api/cloud/computers/:id/files      ?path=.  directory listing
GET    /api/cloud/computers/:id/file       ?path=...  read a text file
POST   /api/cloud/computers/:id/file       {path, content, mode?} → diff
DELETE /api/cloud/computers/:id            delete the computer and its workspace
```

Security notes: `/api/cloud/run` and `/api/cloud/vms` execute commands as the
server user on the host. Treat the server as trusted: only expose it on a
machine you control, and review anything destructive. `/api/cloud/run` has a
default 15 s cap (max 120 s) and a 200 KB output cap. Cloud computers are host
shells in isolated workspace directories (not containers); the API reports
whether Docker is present.

## Veyora Mail (own-domain email)

Veyora can send email from a mailbox on a domain **you own** — never from
gmail.com, hotmail.com or any other consumer mailbox. Those domains are
refused as a sender domain (`consumer_domain`), both in the server and in the
UI. The default address is `veyora@northd.email` (override with
`NORTHD_MAIL_DOMAIN` and `NORTHD_MAIL_LOCAL`). Each agent sends from its own
mailbox on that domain (`veyora@…`, `support@…`).

Setup (pick one provider):

1. **Resend** — create an account at resend.com, add your domain there, add
   the DNS records Resend shows, then set `RESEND_API_KEY=...` and
   `NORTHD_MAIL_DOMAIN=yourdomain.com` in `.env`.
2. **SMTP** — any relay that lets you send as your domain: set `SMTP_HOST`,
   `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASS` (and `SMTP_SECURE=true` for
   port 465).

Without a provider every send returns `503 mail_not_configured` with the
missing env vars; nothing is faked.

In the Veyora tab use the **Veyora Mail** card (to, subject, message, **Draft
with Veyora**, **Send**, **Refresh**, **Clear history**) or type in the task
box:

```text
/mail friend@example.com Class reminder | Don't forget class starts at 6:30 PM.
```

Every send shows a confirmation with the exact sender (`Veyora
<veyora@yourdomain.com>`), recipients and subject first; nothing goes out until
you approve. History is stored in `DATA_DIR/mail.json`; incoming mail can be
posted to `POST /api/mail/inbound` (protect it with
`NORTHD_MAIL_WEBHOOK_SECRET`). Full endpoint reference in
[`docs/API.md`](docs/API.md).

## Veyora agents (people and Veyora can create them)
Every Veyora agent is its own folder with `identity.md`, `soul.md` and
`memory.md`. Built-ins are seeded on first run: **Veyora** (default), **Scout**
(research) and **Scribe** (drafting). Built-ins can be edited but never
deleted.
Create your own from any of these:
1. **Veyora tab → Agent bar → + New agent** — name, optional id, description
   and persona; the new agent is selected right away and opens in the editor.
2. **ClickGPT** — `/agent create Tutor | Patient math tutor` (or
   `!agent create …`), `/agents` to list, `/newagent …` as a shortcut. Runs
   locally, spends no model request.
3. **The Veyora task box** — `create an agent named Tutor that helps with
   algebra` or `/agent create Tutor | Patient math tutor`; Veyora creates it
   and selects it. Agents Veyora creates are marked `creator: "veyora"`.
Storage lives in `DATA_DIR/veyora/agents/<id>/` with `index.json` — never in
the repo — so upgrades don't clobber your agents. An agent created while
signed in belongs to that username (`owner`); a local deployment uses
`owner: "local"`. Owners (and anyone on a local deployment) can edit and
delete; other visitors get `403 forbidden`. Deleting a user-created agent
removes its folder for good; built-ins return `403 builtin_agent`.
The selected agent is used for Veyora runs (its identity + soul + memory go
into the prompt, jobs are appended to its memory) and as the sender name for
Veyora Mail and caller ID for calls.
## Real Veyora number + WhatsApp
Veyora can call and text from a **real phone number** you buy through Twilio.
In the Veyora tab, open **Your Veyora number** (or type `/number`): pick a
country (US, GB, SA, AE, CA, AU, DE, FR, IN, EG), optional area code, Search,
then **Buy** after a confirmation that states Twilio will bill your account.
The bought number is stored in `DATA_DIR/numbers.json` and becomes Veyora's
caller ID for outgoing calls when `TWILIO_FROM_NUMBER` is unset. **Release**
returns it (confirmation required) so billing stops. Numbers are only
purchased when `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (or API key) are set;
otherwise search/buy return `503 calls_not_configured`.
**WhatsApp** works two ways, both after a confirmation:
1. **No API key needed** — `Send on WhatsApp` (or `/whatsapp +966501234567
   <message>`, or `whatsapp +966… <message>` in the task box) opens WhatsApp
   at `https://wa.me/<number>?text=<message>` with the message ready; you tap
   send there.
2. **WhatsApp Cloud API** — set `WHATSAPP_TOKEN` and
   `WHATSAPP_PHONE_NUMBER_ID` and Veyora sends the message directly; the
   `wa.me` link stays as a fallback if the API refuses.
Setup for numbers: create a Twilio account, copy the Account SID and Auth
Token into `.env` (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`), restart, and
buy a number in the UI. Twilio may require a verified billing account and
regulatory bundles for some countries (e.g. SA, AE).
**Twilio billing and account problems are shown, not hidden.** The server
checks the account itself (`GET Accounts/<SID>.json` + `Balance.json`, cached
45 s, refreshed when the numbers section opens or after a failure) and the
call card plus the numbers panel say exactly what is wrong and how to fix it:
- **Twilio needed** — credentials are missing; the box lists the exact env
  vars (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`).
- **Twilio account is suspended** / **closed** — balance at $0, overdue
  payment or a Twilio review; the box links straight to
  `console.twilio.com/us1/account/billing` (reactivation can take 5–10 min).
- **No balance left** / **Low balance** — shows the real balance (e.g.
  `USD 0.00`, `USD 0.75`); zero balance blocks calls and number purchases.
- **Trial account** — amber warning (not an error): calls only reach verified
  numbers and numbers cannot be bought until the account is upgraded.
- **Twilio rejected the credentials** — wrong or rotated SID/token/API key.
- **Trial accounts cannot buy numbers**, **That number is no longer
  available**, **Caller ID is not usable**, **Twilio rate limit**, **Twilio
  did not answer** — every Twilio error code (20005, 10001, 21472, 30002,
  10002, 21404, 21422, 21421, 20003, 20429, 21606, …) is classified into a
  plain title + fix + link, both for the account status and for failed
  calls/number purchases (API errors carry a `billing` object).
## Commands

NorthD has a searchable **command palette** (`⌘K` / `Ctrl+K`) with 14 commands —
open the Cloud computer, run a cloud command, start a Linux/macOS/Windows VM,
summarize the page, run/stop Veyora, open settings/tiers/bookmarks/history,
change the painted backdrop, or open the Terminal. Use `↑`/`↓` to navigate and
`↵` to run; type to filter. Full reference in [`COMMANDS.md`](COMMANDS.md).

ClickGPT also understands inline commands: `/` for actions (`/help`, `/cloud`,
`/summary`, `/clear`, `/model`, `/tier`, `/terminal`, `/settings`), `?` for
quick page Q&A (`? why is the sky blue`, `?summary`), and `!` for cloud
execution (`!run df -h`, `!vms`, `!vm mac`, `!kill <id>`). These run locally
and do not spend a model request. Type `/help` in ClickGPT to list them. There is also a weekly easter egg: a
deterministic "hatch the buddy" card on the new tab, one per ISO week
(`/buddy` or `!buddy` to check/hatch, and a command-palette entry). The buddy's
name, line and color are fixed per week so it is stable and rolls over Monday.

Copy in NorthD and AhmadGPT is written to avoid generic AI phrasing
(no "elevate/seamless/unlock/next-level/delve" boilerplate).

Cloud-computer HTTP endpoints, `curl` examples, and the Windows availability
rule are documented in [`docs/CLOUD-COMPUTER.md`](docs/CLOUD-COMPUTER.md) and
[`docs/API.md`](docs/API.md).

## Positioning

- **ClickGPT** is the fast page-answering panel: it is built to beat HeyClicky
  on the everyday job — ask about the page you are already on and get a direct
  answer with the page in context.
- **Veyora** is the agent layer. It is positioned above Hermes Agent as the
  browser agent that can both research a page and act on the machine through
  the cloud computer, with a visible activity log and a stop control.

These are product positioning claims from the NorthD build, not measured
benchmarks; no latency, accuracy or cost numbers are implied.

## Server endpoints

- `GET /api/status` — which provider keys are configured (no secrets).
- `POST /api/chat` — `{messages, model, provider, upstreamModel}`.
- `POST /api/fetch` — `{url}` returns `{title, text}` for Veyora/summarize/download.
- `GET /api/view?url=...` — returns a sandboxed HTML document for the iframe.
- `GET /api/title?url=...` — lightweight title lookup.
- `POST /api/search` — DuckDuckGo HTML parser; currently flaky in this environment, so NorthD navigates search directly instead.
- `GET /api/veyora/agents` — agent roster (`id, name, description, voice, language, builtin, creator, owner, default`).
- `GET /api/veyora/agent?agent=<id>` — one agent with `identity, soul, memory`.
- `POST /api/veyora/agents` — `{name, id?, description?, persona?, creator?, token?}` creates an agent (auto-unique id; `201`).
- `POST /api/veyora/agent` — `{agent, name: identity|soul|memory, content}` saves a file.
- `POST /api/veyora/agents/:id/update` — rename, change description, or set the agent's call voice/language (`voice`, `language`).
- `DELETE /api/veyora/agents/:id` — delete a user-created agent (built-ins `403`).
- `GET /api/calls/numbers` — owned Veyora numbers + WhatsApp status.
- `POST /api/calls/numbers/search` / `buy` / `release` — Twilio inventory, purchase (confirm), release (confirm).
- `POST /api/whatsapp/preview` / `send` — wa.me link + optional Cloud API send (confirm).
- `GET /api/veyora/routines` — `{routines:[{id, name, prompt, freq, time, weekday, everyMinutes, runAt, enabled, agent, skill, deliver, deliverTo, lastRun, lastOutput, lastError, lastStatus, runCount, nextRun}], running}`.
- `POST /api/veyora/routines` — create (`201`); `POST /api/veyora/routines/:id/update`; `DELETE /api/veyora/routines/:id`; `POST /api/veyora/routines/:id/run` runs it now (`502 provider_error` when the model fails).
- `GET /api/veyora/skills?agent=<id>` — `{skills, agents}`; `POST /api/veyora/skills`; `POST /api/veyora/skills/:id/update`; `DELETE /api/veyora/skills/:id`.
- `GET /api/veyora/approvals` — `{rules, actions, pending}`; `POST /api/veyora/approvals/rules` — `{call:"ask"|"auto", …}`; `POST /api/veyora/approvals/:id/approve` / `deny`; `POST /api/veyora/approvals/clear`.
- `POST /api/chat` also accepts `agent` — the server prepends that agent's identity, soul, memory and skills as a system message.
- Any gated action (`/api/calls`, `/api/mail`, `/api/whatsapp/send`, `/api/calls/numbers/buy|release`, `/api/cloud/run`, `/api/cloud/computers/:id/run`) answers `428 {ok:false, code:"approval_required", error:"Waiting for your approval: …", approval}` when its rule is *Ask first*.
- Legacy aliases from before the Veyra -> Veyora rename: every `/api/veyora/*` route also answers on `/api/veyra/*`, `/api/status` returns the same block under `veyora` and `veyra`, and the agent id `veyra` resolves to `veyora`. `DATA_DIR/veyra` is moved to `DATA_DIR/veyora` on first read.

Security notes: the server blocks localhost/link-local targets for fetch/view, caps body/page sizes, applies per-IP rate limits, and does not log keys. `/api/view` is an open proxy for public http(s) pages by design; restrict it before any public deployment.

## Tests

Run the whole suite with Node 22+ (no dependencies):

```bash
node tests/commands.test.mjs && node tests/buddy.test.mjs && node tests/plan.test.mjs \
  && node tests/call_core.test.mjs && node tests/mail_core.test.mjs \
  && node tests/cloud_core.test.mjs && node tests/agent_core.test.mjs \
  && node tests/veyora_ops_core.test.mjs && node tests/server_endpoints.test.mjs \
  && node tests/ui.test.mjs
```

`server_endpoints.test.mjs` spawns a temporary server on port 8799 with an
isolated workspace. `call_core.test.mjs` mocks Twilio's REST API and
`mail_core.test.mjs` mocks Resend plus a local SMTP server, so no real calls,
emails or credentials are needed. `cloud_core.test.mjs` exercises the saved
cloud computer registry and workspace files in a temp directory.
`veyora_ops_core.test.mjs` covers routines, skills and approvals. CI runs the
same ten suites (800 checks).

## Verification performed

- AhmadGPT: no-provider error path; successful chat through a local mock OpenAI-compatible endpoint; model picker/status; persistence.
- NorthD: navigation and search, sandboxed frame, split pane, bookmark/history modals, page-text download, private tab guard, Veyora fetch→analyze with a mock provider, Veyora STOP, Pro tier gating, AI theme generation with a mock provider.
- Both apps were exercised in a real browser; no console errors in the final paths tested.
- Cloud computer: `/api/cloud/types` (Linux/macOS available, Windows flagged unavailable when PowerShell is absent), `/api/cloud/run` returning output + exit code, VM create/list/input/SSE/kill round-trip, and buffer replay when attaching after input. `node --check` passes on `server/server.js` and `NorthD/app.js`.
- Persistent cloud computers: create/list/start (idempotent)/run/stop/delete, workspace file write/read/list, path-traversal rejection, and that computer shells are not listed as throwaway VMs — covered in `tests/server_endpoints.test.mjs` and `tests/cloud_core.test.mjs`.
- Veyora agents: create/edit/delete, built-in protection, ownership, unique ids, path-traversal rejection — covered in `tests/agent_core.test.mjs`, `tests/server_endpoints.test.mjs`, `tests/commands.test.mjs` and `tests/ui.test.mjs`.
- Real numbers + WhatsApp: Twilio inventory search, buy/release confirmation gates, `wa.me` links and Cloud API payloads — mocked in `tests/call_core.test.mjs` and `tests/server_endpoints.test.mjs`. Buying a number needs real Twilio credentials.
- Twilio billing diagnostics: account-health checks (active Full with balance, Trial warning, suspended, closed, $0, low balance, 401 bad credentials, network failure, failed balance read), error-code classification, `providerFailure`/`billing` payloads, and an end-to-end mock Twilio server (suspended → 20005 on call; trial → 21404 on buy; active → call placed; 401 → auth problem) — covered in `tests/call_core.test.mjs`, `tests/server_endpoints.test.mjs`, `tests/ui.test.mjs`, and verified live in headless Chromium against the mock (22/22 browser checks, no JS console errors).
- Veyora Mail: own-domain default `veyora@northd.email`, refusal of gmail.com/hotmail.com as sender domain, Resend request shape (mocked), real SMTP conversation against a local mock server, confirmation gate (`428` without `confirm:true`), inbound webhook + history clear — covered in `tests/mail_core.test.mjs` and `tests/server_endpoints.test.mjs`. Real delivery needs your own domain verified with Resend or an SMTP relay.

The mock endpoints used for testing are not part of the runtime; `tests/` and CI use local mocks only.
## Build & publish (scripts/build-and-publish.js)

One command rebuilds every target, ad-hoc signs the .app bundles, packages DMGs/ZIPs,
refreshes `website/downloads.json` and writes `dist/publish.json`:

    node scripts/build-and-publish.js                 # full rebuild + publish
    node scripts/build-and-publish.js --skip-build     # repackage existing builds
    node scripts/build-and-publish.js --out /tmp/publish

Requires Xcode (`xcodebuild` on PATH, or set `XCODEBUILD=/path/to/xcodebuild`);
the project is `NorthD/Apple/NorthD.xcodeproj` (override with `NORTHD_XCODEPROJ`). Outputs in NorthD/Apple/dist:

    NorthD-macOS.dmg            1.2 MB  (universal)
    NorthD-macOS-AppleSilicon.dmg   1.0 MB  (arm64)
    NorthD-macOS-Intel.dmg          1.0 MB  (x86_64)
    NorthD-iOS-Device.zip           1.3 MB  (device archive)
    NorthD-visionOS-Simulator.zip   1.5 MB  (visionOS simulator)
    NorthD-1.0.xcodeproj.zip        18 KB   (project source)
    *.app                           ad-hoc signed, verified with codesign --verify --deep --strict

`/publish` and `/downloads.json` serve the manifest; the website page renders it.

## Store packages (scripts/store-submit.js)

    node scripts/store-submit.js --pkg      # macOS productbuild .pkg
    node scripts/store-submit.js --dmg      # notarized .dmg
    node scripts/store-submit.js --ios      # .ipa via archive + export
    node scripts/store-submit.js --xros     # visionOS .ipa
    node scripts/store-submit.js --all

Requires: a "Developer ID Application" certificate + notary keychain profile (macOS),
and an Apple Distribution certificate + App Store Connect API key
(APPLE_API_KEY_PATH / APPLE_API_KEY_ID / APPLE_API_ISSUER) plus a team ID (iOS/visionOS).
Without them the script exits with code 2 and writes no artifact — it does not emit
unsigned placeholders.


## Run locally with automatic restarts

    node scripts/supervisor.js     # keeps the API server alive on :8787, restarts on crash

`/` serves the NorthD browser, `/website/` is the download site, `/downloads/<file>` serves artifacts,
`/downloads.json` and `/publish` serve the manifest. The supervisor restarts the server if it exits,
so a crash no longer leaves you with a dead site.


## App icon

The app icon comes from `NorthD/Apple/icon-1024.png` when present (or set `NORTHD_ICON=/path/to/icon.png`
with your own 1024×1024 image and re-run `node scripts/build-and-publish.js`). The build script embeds it as
`Contents/Resources/NorthD.icns`, sets `CFBundleIconFile`, re-signs each bundle, and re-packs the
DMGs/ZIPs. `scripts/store-submit.js` reuses the same bundles for store packages.

## Releases & Downloads

NorthD 1.0 is a native windowed browser (tabs, split screen, private tabs, terminal, Veyora, downloads) for macOS, plus iOS and visionOS builds, and a web app.

| Platform | Artifact | Notes |
| --- | --- | --- |
| macOS 14+ (universal) | `NorthD-macOS.dmg` | Intel + Apple Silicon |
| macOS 14+ (Apple Silicon) | `NorthD-macOS-AppleSilicon.dmg` | arm64 only |
| macOS 14+ (Intel) | `NorthD-macOS-Intel.dmg` | x86_64 only |
| iOS / iPadOS 17+ | `NorthD-iOS-Device.zip` | sideload via Xcode |
| iOS Simulator | — | build via Xcode (not packaged in this manifest) |
| visionOS 2+ | `NorthD-visionOS-Simulator.zip` | simulator build |
| Source | `NorthD-1.0.xcodeproj.zip` | Xcode project |
| Icons / hashes | `icon.png`, `checksums.txt` | — |

**Windows:** there is no built Windows installer yet — NorthD is Apple-platform. An **Electron desktop wrapper** is scaffolded in `desktop/` (see below); the installer itself needs Wine/a Windows runner to finish.

- Downloads are served by the local server at `/downloads/<file>` with the manifest at `/downloads.json`; the website download buttons read that manifest.
- Verify a download: `shasum -a 256 <file>` and compare with `checksums.txt` or `downloads.json`.
- The DMGs are ad-hoc signed and **not notarized**. If macOS blocks one, allow it in System Settings > Privacy & Security or right-click > Open.
- Rebuilding from source requires **Xcode** (`xcodebuild`). This machine has only the Command Line Tools, so the published artifacts are the prebuilt 1.0.0 build. Run `node scripts/build-and-publish.js` on a Mac with Xcode to rebuild, refresh `downloads.json`/`publish.json`, and re-sign/package.
- `node scripts/make-downloads-manifest.js` regenerates the manifest from `NorthD/Apple/dist` (no Xcode needed).
- `scripts/publish-release.sh <tag>` creates a GitHub release with all artifacts and notes (uses `gh`).

### Windows desktop (Electron) — build status

A Windows wrapper lives in `desktop/` (Electron + electron-builder, NSIS installer + portable target). Current status:

- electron-builder can package the app for Windows (`win-arm64-unpacked`, `.7z` were produced), but the **final NSIS installer is not built in this environment**: its `makensis` step requires Wine (not installed here) or a Windows runner, and the portable build did not finish within the time limit. **No Windows `.exe`/installer is shipped yet.**
- Build on Windows (or install Wine and rebuild here):
  `cd desktop && npm install && npm run build:win`
- The bundled app runs the local server and needs provider keys (server-side env); cloud terminals expect `python3`. Unsigned build → SmartScreen/"unknown publisher".
- I could not run or verify a Windows build here (macOS host, no Windows runtime), so no Windows binary is published.
