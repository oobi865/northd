# Changelog
## Unreleased
- **Veyora Computer Hands.** The computer-use mode is now labeled Veyora Computer Hands in the settings toggle (`#veyoraComputerUse`), the activity log, the replies and the agent prompt. Veyora keeps its name; only the feature was renamed. The underlying loop and `runVeyoraComputerUse` behavior are unchanged.
- **Browser toolbar: links, extensions, page tools and a Chrome-style menu.**
  - Added a page-link popover (show URL, copy link/title, open in a browser tab), a long address/search bar with bookmark/history suggestions, an extensions panel with four built-ins and URL-only custom shortcuts, page info, a local screen preview, share, copy link/title/page text, edit page text, per-site zoom, a downloads list, and a Chrome-style tools menu (new/private tab, history, bookmarks, find, print, translate, full screen, reader view, page source, notes, settings and help).
  - The sandboxed `/api/view` iframe has an opaque origin, so login/cookie/payment access, reading selected text inside the frame, Chrome `.crx` extensions, casting and live editing of the original site are unavailable. The UI states these limits and uses server-fetched text for reader, find, print, copy-page-text and edit-copy tools. Screen capture is a local `getDisplayMedia` preview only. Zoom and the night filter apply to the main pane; split screen keeps its own view.
  - Tests: +26 `ui` (197 -> 223) -> 800 checks across ten suites; 109 live headless-Chromium toolbar interactions passed with no page errors.
- **Rename: Veyra -> Veyora** across the app, server, docs and tests.
  - Every persona string, DOM id, CSS class, function, route, storage key,
    folder and test suite now says Veyora: `NorthD/veyora-ui.js`,
    `NorthD/veyora-browser.js`, `NorthD/veyora.css`, `NorthD/veyora-logo.svg`,
    `NorthD/veyora/` (identity/soul/memory + agents), `/api/veyora/*`,
    `northd.veyoraAgent`, `DATA_DIR/veyora/*` and
    `tests/veyora_ops_core.test.mjs`.
  - Backward compatibility kept: `/api/veyra/*` still resolves to the same
    handlers (path rewrite at the top of the request handler) and
    `/api/status` keeps a `veyra` copy of the `veyora` block. The app reads
    `localStorage['northd.veyraAgent']` when the new key is empty and maps the
    old default agent id `veyra` -> `veyora`. `DATA_DIR/veyra` is moved to
    `DATA_DIR/veyora` once so existing agents (with their memory), routines,
    skills and approvals carry over; a legacy agent id or mail local part
    `veyra` is treated as `veyora`.
  - Tests: +5 `agent_core` (41 -> 46), +3 `server_endpoints` (201 -> 204),
    +1 `ui` (196 -> 197) -> 774 checks across the same ten suites.
- Veyora calls: sounds + per-agent call voices.
  - **Call sounds** (`NorthD/app.js`, WebAudio, no audio files): dial tone on
    send, repeating ring while the call is queued/ringing, answer chirp when
    it goes `in-progress`, end tone on completion or hang-up, error buzz on
    failure. A `Sounds on/off` toggle (`#veyoraCallSound`) in the Outgoing call
    panel persists in `localStorage` (`northd.callSound`).
  - **Per-agent call voice**: agents store `voice` + `language`
    (`server/agent-core.js`, sanitized; saved via
    `POST /api/veyora/agents/:id/update`, accepted on create, returned in
    `GET /api/veyora/agents`). `POST /api/calls` (preview, dial and approved
    calls) uses the agent's saved voice/language whenever the request leaves
    them unset or `auto`; explicit request values still win
    (`server/server.js` `applyAgentCallDefaults`). The agent editor has
    Language + Voice pickers (`#veCallLang`, `#veCallVoice`) and the call
    panel follows the selected agent's prefs.
  - **Voice picker fix**: with Language = Auto the Voice select was disabled;
    it now lists every Twilio catalogue voice grouped by language
    (`allCallVoices`). In `server/call-core.js`, a chosen voice with
    `language: "auto"` now keeps that voice and adopts its own locale
    (`voiceLanguage`, e.g. `Polly.Joey` → `en-US`), instead of being swapped
    for the detected language's default voice.
  - Tests: +4 `call_core` (109 → 113), +10 `server_endpoints` (191 → 201),
    +6 `ui` (190 → 196) → 771 checks.
- Veyora parity pass against Grok Bot and Hermes Agent — routines, skills,
  approvals and read-aloud:
  - **Routines** (`server/routine-core.js`, `DATA_DIR/veyora/routines.json`):
    server-side scheduled prompts (manual, once, daily, weekly, every N
    minutes) that run while NorthD is closed via a 20-second runner
    (`startRoutineRunner`, `NORTHD_ROUTINE_RUNNER=0` disables it), with
    per-routine agent, optional skill, optional email delivery through Veyora
    Mail, run-now, last output/error, and memory write-back. API:
    `GET/POST /api/veyora/routines`, `POST /api/veyora/routines/:id/update`,
    `DELETE /api/veyora/routines/:id`, `POST /api/veyora/routines/:id/run`.
  - **Skills** (`server/skill-core.js`, `DATA_DIR/veyora/skills.json`):
    per-agent saved procedures (unique slug id, name, description, steps)
    injected into `POST /api/chat` when it carries `agent`, into the Veyora
    run prompt, and into routines. API: `GET/POST /api/veyora/skills`,
    `POST /api/veyora/skills/:id/update`, `DELETE /api/veyora/skills/:id`.
  - **Approvals** (`server/approval-core.js`, `DATA_DIR/veyora/approvals.json`):
    per-action rules (`call`, `mail`, `whatsapp`, `buy_number`,
    `release_number`, `shell`; default `auto`, opt-in `ask`) and a pending
    queue. With `ask`, the action endpoint returns `428 approval_required`
    instead of acting; approve runs the queued payload once through the same
    core and returns its real result, deny discards it; 30-minute expiry,
    tokens stripped, `409 already_decided` on a second decision. API:
    `GET /api/veyora/approvals`, `POST /api/veyora/approvals/rules`,
    `POST /api/veyora/approvals/:id/approve|deny`,
    `POST /api/veyora/approvals/clear`. `/api/status` adds
    `veyora:{routines, skills, pendingApprovals, approvalRules}`.
  - **UI**: Read aloud button (`#veyoraReadAloud`), Approvals card (rule
    selects per action + pending cards with Approve/Deny), Routines card
    (list with schedule, last output, Run now / Edit / Pause / Delete, and a
    create/edit modal), skills section in the agent editor, and 428 handling
    in call, mail, WhatsApp, number buy/release and cloud-run flows.
  - Tests: new `tests/veyora_ops_core.test.mjs` (82), +68 in
    `server_endpoints` (123 → 191, with a mock model + mock Twilio server for
    routine runs, skills-in-prompt and approval flows), +35 in `ui`
    (152 → 187) → 742 checks across ten suites (557 before this wave).
- Bug fix: the Schedules tab "New schedule" / "Edit" dialog threw a
  TypeError because `openScheduleModal` looked up `#schTimeWrap` in markup
  that had no such element; the time field is now wrapped in
  `#schTimeWrap`. Removed a duplicate `mulberry32` definition in
  `NorthD/app.js`, and added three UI regression checks (schedule modal
  markup, every `querySelector('#id')` resolving to rendered markup, single
  `mulberry32`) → 745 checks.
- Twilio billing / account problems are now diagnosed and shown instead of a
  bare "Twilio needed": `server/call-core.js` adds `classifyTwilioError`
  (error codes 10001, 20005, 21472, 30002, 10002, 21404, 21422, 21421, 20003,
  20429, 21606 + message/HTTP fallbacks), `providerFailure` (every Twilio
  failure now returns `billing: {kind, title, fix, link}` + `providerCode`)
  and `accountHealth` (reads `Accounts/<SID>.json` + `Balance.json` →
  active/suspended/closed, Full/Trial, balance, and an `issue` with title,
  fix and billing link). `server/server.js` caches health 45 s, exposes it on
  `GET /api/calls/numbers` and `GET /api/calls/status` (`health`, `healthy`,
  `problem`), spreads `billing` onto error responses and invalidates the
  cache after a billing failure. UI: the call card and **Your Veyora number**
  show an error/warning box (`#veyoraCallProblem`, `#veyoraNumHealth`) with the
  exact problem, the fix and an "Open Twilio Console" link; states are
  "Twilio needed", "Twilio account is suspended", "No balance left", "Trial
  account", "Low balance", "Twilio rejected the credentials", "Twilio did
  not answer"; search is disabled only for hard problems (missing,
  suspended/closed, zero balance, bad credentials) and stays enabled for
  Trial/low-balance warnings; failed buys/calls show the diagnosis inline.
  Tests: +27 in `call_core`, +15 in `server_endpoints` (including an
  end-to-end mock Twilio server), +12 in `ui` → 557 checks across nine
  suites. Verified in headless Chromium against the mock (22/22 checks, no
  JS console errors).
- Veyora agents anyone can create (and Veyora can create too): new
  `server/agent-core.js` stores agents in `DATA_DIR/veyora/agents/<id>/`
  (seeded with built-ins Veyora, Scout, Scribe; never written into the repo).
  Agents record `owner` (signed-in username or `local`), `creator`
  (`user`/`veyora`/`builtin`), description and timestamps. New/updated API:
  `POST /api/veyora/agents` (optional id → auto-unique slug, persona,
  description, `201`), `POST /api/veyora/agents/:id/update`,
  `DELETE /api/veyora/agents/:id` (built-ins `403 builtin_agent`), ownership
  checks (`403 forbidden`), rate limits. UI: a visible Agent bar under the
  Veyora header (select, Edit, **+ New agent**), richer create modal (name, id,
  description, persona), editor shows creator and a Delete button for
  user-created agents. ClickGPT: `/agents`, `/agent create <name> | <persona>`,
  `!agents`, `!agent create …`, `!newagent …`; the Veyora task box understands
  `create an agent named Tutor that …`. Auth and poll stores now respect
  `NORTHD_DATA_DIR`.
- Real Veyora phone number: buy a real Twilio number in the Veyora tab (**Your
  Veyora number**, or `/number`): search by country/area code, **Buy** (confirm
  — Twilio bills your account), **Release** (confirm). The bought number is
  saved in `DATA_DIR/numbers.json` and becomes Veyora's caller ID when
  `TWILIO_FROM_NUMBER` is unset. Endpoints: `GET /api/calls/numbers`,
  `POST /api/calls/numbers/search`, `POST /api/calls/numbers/buy`,
  `POST /api/calls/numbers/release`.
- WhatsApp: **Send on WhatsApp** in the call card, `/whatsapp +966… <message>`,
  `!whatsapp …`, or `whatsapp +966… <message>` in the task box. Always
  confirms first. Opens `https://wa.me/<number>?text=<message>` with the
  message ready (no API key), or sends directly through the WhatsApp Cloud
  API when `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` are set. Endpoints:
  `POST /api/whatsapp/preview`, `POST /api/whatsapp/send`.
- Veyora Mail (own domain only): Veyora can now send email from a mailbox on a
  domain you own — default `veyora@northd.email` — never gmail.com, hotmail.com
  or another consumer mailbox (refused with `consumer_domain`). New
  `server/mail-core.js` with validation (max 5 recipients, subject ≤200, body
  ≤20,000), Resend transport (`RESEND_API_KEY`) and zero-dependency SMTP
  transport (`SMTP_HOST/PORT/USER/PASS/SECURE/TLS`, STARTTLS, AUTH LOGIN,
  UTF-8 MIME), per-agent sender mailboxes (`veyora@…`, `support@…`). New
  endpoints: `GET /api/mail/status`, `GET /api/mail`, `POST /api/mail`
  (`preview:true`, then `confirm:true`; 428 without confirmation; 503
  `mail_not_configured` with missing vars), `POST /api/mail/inbound` (optional
  `NORTHD_MAIL_WEBHOOK_SECRET`), `POST /api/mail/clear`. Veyora tab has a
  **Veyora Mail** card (to, subject, message, Draft with Veyora, Send, Refresh,
  Clear history) and the task box understands `/mail name@example.com Subject
  | Message`; `/mail` and `!mail` open the card. History lives in
  `DATA_DIR/mail.json`.
- Persistent cloud computers: named computers (Linux/bash, macOS/zsh,
  POSIX/sh, Windows/powershell when available) that survive restarts. New
  `server/cloud-core.js` stores a registry in `DATA_DIR/computers.json` and a
  workspace per computer in `DATA_DIR/computers/<id>/workspace` (seeded with
  `README.md`, used as `HOME`/`NORTHD_HOME`). New endpoints under
  `/api/cloud/computers`: list/create/get/delete, `start` (interactive PTY in
  the workspace, idempotent), `stop` (files kept), `run` (one-off command in
  the workspace, destructive commands need `confirm:true`), `files`/`file`
  read-write with diff and traversal protection (2 MB cap). Computer shells
  stream through `/api/cloud/vms/:id/output` but are not listed as throwaway
  VMs. Computer tab has a new **Cloud computers** section (name, type, New
  computer, Start/Open shell/Stop/Delete, run-in-computer box, isolation
  note).
- Rate limits are now scoped per endpoint family (calls, mail, cloud), so
  sending email no longer uses up the call budget. CORS allows `DELETE` and
  the `x-northd-mail-secret` header. `normalizeEmail` lowercases the whole
  address.
- Tests: new `tests/mail_core.test.mjs` (36 checks: domain rules, Resend mock,
  real SMTP conversation against a local mock, MIME, inbound) and
  `tests/cloud_core.test.mjs` (23 checks); endpoint tests grew to 73 (mail +
  cloud computers), UI tests to 109, command tests to 20 (344 total). CI
  syntax-checks the new files, greps the new routes and runs both new suites.

- Veyora outgoing calls: Outgoing call card in the Veyora panel plus `/call
  +<number> <message>` (and "call +<number> say …") in the task box. Server
  endpoints `/api/calls`, `/api/calls/status`, `/api/calls/end` use Twilio when
  `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` are set;
  unconfigured servers return 503 and never fake a call. Every call requires
  confirmation; history masks numbers; optional webhook mode via
  `TWILIO_TWIML_URL`.
- Veyora calls, smarter: Arabic messages are detected automatically and spoken
  with `Polly.Zeina` (`arb`); default English voice moved from the retired
  Twilio `alice` to `Polly.Joanna`. New voice picker with presets (English
  Joanna/Matthew, Arabic Zeina, Gulf Arabic Hala/Zayd `ar-AE`). **Draft with
  Veyora** writes a short spoken message from the task text. **Refresh** and
  automatic polling update live status, duration and answeredBy
  (`POST /api/calls/refresh`), and **Clear history** empties the log
  (`POST /api/calls/clear`). `Ctrl/⌘+Enter` places a call.
- Veyora calls, all languages: new `server/call-languages.js` catalogue with
  all 65 Twilio `<Say>` locales and 272 verified Polly/Google voices (default
  voice per locale). Auto-detection now covers Arabic, Japanese, Korean,
  Chinese, Hebrew, Russian, Hindi/Bengali/Punjabi/Gujarati/Tamil/Telugu/
  Kannada/Malayalam/Marathi, Thai, Greek by script, plus Spanish, French,
  German, Italian, Portuguese, Dutch, Turkish, Polish, Czech, Romanian,
  Vietnamese, Indonesian, Swedish, Danish and Norwegian by words/accents.
  Language aliases (`ar`, `ar-SA`, `zh`, `zh-TW`, `yue`, `no`, `he`, …) resolve
  to Twilio locales. Voices are validated against the chosen locale so a
  mismatched voice falls back to that locale's default instead of failing
  `<Say>`. The call card now has **Language** and **Voice** selectors (Voice
  lists every Twilio voice for the chosen language) and **Draft with Veyora**
  writes in the selected language.
- Codespaces: devcontainer now uses Node 22, binds 0.0.0.0, forwards port 8787
  publicly, and waits for the server on attach. Server defaults to 0.0.0.0
  when `CODESPACES` is set.
- Hardening: `/api/fetch`, `/api/view`, `/api/title` share one SSRF check and
  re-validate redirects; static/download path guards; more MIME types; fixed
  malformed icon tags in `NorthD/index.html`; Free model now actually routes to
  Pollinations; desktop dev server path resolved.
- Tests: new `tests/call_core.test.mjs`, plus call/SSRF checks in server and UI
  tests; CI runs all suites and syntax-checks new files.

- Veyora logo: new 24x24 16-bit pixel-art "V with wings" SVG (purple V,
  cyan wing tips, dark outline), used in the Veyora panel header (large) and
  the toolbar Veyora button (icon).

- Default sidebar tab is now Veyora (DEFAULT_UI.sidebarTab='veyora'); startup
  applies ui.sidebarTab instead of forcing Computer; Veyora tab+panel active in
  the markup. Veyora sits next to ClickGPT in the toolbar. Quick slash-commands
  still open ClickGPT by design.

- Wallpapers: add Olive, Coral, Azure, Plum, Mint, Sand (30 total).
- New: "Set as OS wallpaper" button + POST /api/os/wallpaper — writes the
  backdrop to ~/Pictures and sets the desktop (macOS osascript/System Events,
  Linux gsettings->feh, Windows 409 without PowerShell). Supports dryRun;
  tests use dryRun so the real desktop is never changed.

- Wallpapers: add Teal, Navy, Maroon, Slate (24 total).
- Home: add "Save wallpaper (PNG)" button (exports the hero canvas and downloads it).

- Wallpapers: add Sky, Violet, Lime, Crimson, Amber, Rose (20 total).
- Themes: add Solar Dusk, Mint Aero, Indigo Night (16 total).
- Home: add "Auto-cycle backdrop" (persists; cycles every 6s) and "Surprise me"
  (random backdrop + random theme) buttons.

- Wallpapers: add Meadow, Storm, Copper, Glacier (full backdrop list now 14).
- Home: add a "Random backdrop" button that picks from the full list, applies
  it, saves, and toasts the name.

- Computers: add POSIX (sh) as a computer/shell option (Linux=bash, macOS=zsh,
  POSIX=sh); Windows still needs PowerShell (not installed). Note: these are
  host shells, not full-distro VMs.
- Wallpapers: add four painted backdrops — Forest, Sunset, Dune, Night — to the
  home backdrop row and Settings.

- Cloud: new "Run in a fresh computer" box in the Computer tab — run a
  command in a fresh shell (Linux bash / macOS zsh), get stdout/stderr and
  the exit code, with the same destructive-command guard, and no leftover
  processes. VM list now shows uptime.

- Logo upload: Settings > Logo accepts an image, removes its background
  (edge flood-fill) and applies it to the home logo; Reset restores the
  bundled logo. Default logo is the background-stripped uploaded mark.
- AI apps list expanded to 20 companies (added Cohere, Character.AI, Poe,
  Replit, Cursor, Notion AI, Amazon Q, Apple Intelligence, OpenRouter, MiniMax).

### Added
- Toolbar: Veyora and ClickGPT buttons plus an AI apps launcher (dropdown of
  famous-company AI apps: ChatGPT, Claude, Gemini, Grok, Perplexity, Copilot,
  DeepSeek, Meta AI, Le Chat, Qwen).
- A second search-like bar in the navbar with a Settings button and Go.
- Home page: AhmadGPT/NorthD logo next to the search bar, an AI-apps grid, and
  a backdrops row (painted hero wallpapers). Settings gained a Backdrops row.
- Tests: ui.test.mjs (19). CI runs five suites (72 assertions).

All notable changes to this workspace are documented here. Format follows
Keep a Changelog and this project uses semantic versioning.

## [Unreleased]

### Added
- Weekly easter egg: a deterministic "hatch the buddy" card on the new tab,
  one per ISO week (stable name/line/hue per week, rolls over Monday), with
  `/buddy` and `!buddy` and a command-palette entry.
- ClickGPT `/`, `?`, `!` command system: `/ ? !` run locally without a model
  request. Slash actions (open Cloud computer, summarize, clear, model, tier,
  terminal, settings, help); question form (`? <question>`, `?summary`) answers
  from the current page; bang executes cloud commands (`!run`, `!vms`, `!types`,
  `!vm linux|mac|windows`, `!mac`, `!kill`, `!status`, `!help`).
- Cloud computer: one-shot command execution (`/api/cloud/run`) and named
  persistent virtual machines (`/api/cloud/vms`) with live input, output and
  kill, plus machine-type availability (Linux/macOS/Windows, Windows refused
  when PowerShell is absent).
- A **Computer** tab in the NorthD sidebar for VMs and one-shot commands.
- Cloud-computer access from ClickGPT (quick action) and Veyora (permission +
  code-block/`run:` command execution folded into the answer).
- A searchable **command palette** (`⌘K` / `Ctrl+K`) with 14 commands, arrow
  navigation and live filtering.

### Changed
- README: cloud computer docs, Veyora behavior, positioning section, verification.
- Settings: corrected the "computer control disabled" note to describe the
  real cloud-computer integration.

## [1.0.0] — 2026-12-23

### Added
- NorthD browser: tabs, new tab, private tabs, history/back-forward, bookmarks,
  downloads, profiles, five tiers, ClickGPT, Veyora (fetch/analyze), split
  screen, 13 themes, AI themes, painted hero backdrop, easter eggs (Konami,
  address-bar banner).
- AhmadGPT assistant app.
- Local API server with `/api/chat`, `/api/fetch`, `/api/view`, `/api/title`,
  `/api/search`, and interactive PTY terminal sessions.
- macOS/iOS/visionOS build + packaging scripts and download manifest.
