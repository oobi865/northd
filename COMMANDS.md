# Commands

NorthD exposes two kinds of commands: a **searchable command palette** in the
browser, and **cloud-computer commands** that run on the server host.

## Command palette (⌘K / Ctrl+K)

Open the palette and type to filter. Use `↑`/`↓` to navigate and `↵` to run;
`esc` closes.

| Command | What it does |
| --- | --- |
| Open Cloud computer | Switch to the Computer tab |
| Run a command in the cloud computer | Prompt, then run one-shot and show output |
| Start a Linux VM | Create a persistent bash VM |
| Start a macOS VM | Create a persistent zsh VM |
| Start a Windows Server VM | Create a Windows VM (refused if PowerShell is missing) |
| Summarize current page | ClickGPT summarize the active page |
| Run Veyora | Run the agent on the task box |
| Stop Veyora | Abort the running agent |
| Open settings | Appearance, tiers, data |
| Change tier | Model access and limits |
| Open bookmarks | Saved pages |
| Open history | Recently visited pages |
| Change painted backdrop | Cycle the new-tab hero art |
| Open Terminal | Interactive shell tab |

## ClickGPT commands (`/`, `?`, `!`)

Type these in the ClickGPT input. They run locally and do **not** spend a model
request.

Slash `/` — actions:
- `/cloud` or `/computer` — open the Cloud computer tab
- `/agents` — list Veyora agents (built-in and yours)
- `/agent create <name> | <persona>` — create a Veyora agent and select it (`/newagent <name> | <persona>` also works)
- `/number` — open “Your Veyora number” to buy a real Twilio number
- `/whatsapp <number> <message>` — open WhatsApp with the message ready to send
- `/summary` — summarize the current page
- `/clear` — clear the chat
- `/model` — show the current model
- `/tier` — show tier and request limit
- `/terminal` — open the Terminal tab
- `/settings` — open settings
- `/buddy` — hatch or view this week's buddy
- `/help` — list commands

Question `?` — quick page Q&A (no need to say "this page"):
- `? <question>` — fetch the current page and answer the question from it
- `?summary` — summarize the current page

Bang `!` — execute on the cloud computer:
- `!run <command>` — run a one-shot command and show output
- `!vms` — list virtual machines
- `!types` — list machine types and availability
- `!vm <type>` — start a VM (`linux`, `mac`, `windows`)
- `!mac` — start a macOS VM (zsh)
- `!linux` — start a Linux VM (bash)
- `!windows` — start a Windows Server VM (refused if PowerShell is missing)
- `!kill <id|name>` — kill a VM
- `!status` — VM count plus machine types
- `!agents` — list Veyora agents
- `!agent create <name> | <persona>` — create a Veyora agent
- `!number` — open the real-number section in the Veyora tab
- `!whatsapp <number> <message>` — open WhatsApp with the message ready
- `!buddy` — hatch or view this week's buddy
- `!help` — list commands

Inside the Veyora task box:
- `/call +966501234567 <message>` — outgoing phone call (confirm first)
- `/mail name@example.com <subject> | <message>` — own-domain email (confirm first)
- `/whatsapp +966501234567 <message>` — WhatsApp with the message ready (confirm first)
- `/agent create <name> | <persona>` or `create an agent named Tutor that …` — Veyora creates a new agent and selects it

## Cloud-computer HTTP commands

Base: the server that serves the browser (default `http://localhost:8787`).

```bash
# List machine types and whether each shell exists on the host
curl -s localhost:8787/api/cloud/types

# Run one command now (returns output + exit code)
curl -s -X POST localhost:8787/api/cloud/run \
  -H 'Content-Type: application/json' \
  -d '{"command":"echo hello; uname -s"}'

# List running VMs
curl -s localhost:8787/api/cloud/vms

# Create a persistent VM (type: linux | mac | windows)
curl -s -X POST localhost:8787/api/cloud/vms \
  -H 'Content-Type: application/json' \
  -d '{"type":"linux","name":"build-box"}'

# Send input to a VM (use the id from the list/create response)
curl -s -X POST localhost:8787/api/cloud/vms/<VM_ID>/input \
  -H 'Content-Type: application/json' \
  -d '{"data":"echo from-vm\n"}'

# Stream a VM's output (SSE)
curl -sN localhost:8787/api/cloud/vms/<VM_ID>/output

# Kill a VM
curl -s -X POST localhost:8787/api/cloud/vms/<VM_ID>/kill \
  -H 'Content-Type: application/json' -d '{}'
```

`/api/cloud/run` accepts optional `shell` (`bash`, `zsh`, `sh`) and `timeoutMs`
(1000–120000, default 15000). It returns `{output, exitCode, timedOut, truncated}`.

### Windows note
The `windows` type needs `powershell` on the host. If it is absent, creation
returns HTTP 409 with a clear message instead of silently failing.

## Veyora outgoing calls
Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` in
`.env` (or the server environment), then restart. If Twilio is missing or
has an account problem (suspended/closed, no balance, low balance, trial
limits, bad credentials, rate limit), the call card and **Your Veyora number**
show the exact problem, the fix and a link to the Twilio Console billing
page; nothing is hidden behind a generic "Twilio needed". In the Veyora panel use the
**Outgoing call** card, or type in the task box:

```
/call +966501234567 Reminder: your class starts at 5 PM.
```

In the card:
- **Language** lists all 65 Twilio `<Say>` locales by native name (Auto,
  العربية, English (US), Français, Deutsch, 日本語, 한국어, 中文（普通话）, …).
  On Auto, Veyora detects the language from the message text: Arabic, Japanese,
  Korean, Chinese, Hebrew, Russian, Hindi, Thai, Greek and other scripts by
  script; Spanish, French, German, Italian, Portuguese, Dutch, Turkish, Polish,
  Vietnamese and more by words/accents; English otherwise.
- **Voice** lists every Twilio voice for the chosen language (Auto = that
  locale's default, e.g. `Polly.Joanna` for en-US, `Polly.Zeina` for Arabic,
  `Polly.Hala-Neural`/`Polly.Zayd-Neural` for Gulf Arabic, `Polly.Celine` for
  French). It is disabled on Auto because the voice follows the detected
  language.
- **Draft with Veyora** writes a short spoken message from what you typed (or
  the task box), in the chosen language, which you can edit before calling.
- **Refresh** pulls the live Twilio status for active calls and fills in
  duration; active calls also refresh themselves while they are ringing.
- **Clear history** empties the stored call log.
`Ctrl/⌘ + Enter` in the message box places the call (after confirmation).

HTTP examples:

```bash
# Is calling configured? (no secrets returned)
curl -s localhost:8787/api/calls/status

# Validate + preview a call without dialing
curl -s -X POST localhost:8787/api/calls \
  -H 'Content-Type: application/json' \
  -d '{"to":"+966501234567","message":"Reminder: class at 5 PM.","preview":true}'

# Place the call (requires confirm:true; without it you get 428)
curl -s -X POST localhost:8787/api/calls \
  -H 'Content-Type: application/json' \
  -d '{"to":"+966501234567","message":"Reminder: class at 5 PM.","confirm":true}'

# Any language works: the language is detected and a matching voice picked
curl -s -X POST localhost:8787/api/calls \
  -H 'Content-Type: application/json' \
  -d '{"to":"+81312345678","message":"こんにちは、明日の会議は10時です。","preview":true}'

# Or force a language / voice (both must be a Twilio-valid pair)
curl -s -X POST localhost:8787/api/calls \
  -H 'Content-Type: application/json' \
  -d '{"to":"+33612345678","message":"Bonjour","language":"fr-FR","voice":"Polly.Celine","preview":true}'

# Recent calls (masked numbers)
curl -s localhost:8787/api/calls

# End an in-progress call by its Twilio SID
curl -s -X POST localhost:8787/api/calls/end \
  -H 'Content-Type: application/json' -d '{"sid":"CA..."}'

# Refresh one call's live status (duration, answeredBy)
curl -s -X POST localhost:8787/api/calls/refresh \
  -H 'Content-Type: application/json' -d '{"sid":"CA..."}'

# Clear call history
curl -s -X POST localhost:8787/api/calls/clear \
  -H 'Content-Type: application/json' -d '{}'
```

## Veyora Mail (own-domain email)
Veyora sends email only from a domain you own — never gmail.com, hotmail.com
or another consumer mailbox. Default sender: `veyora@northd.email`.
Set `RESEND_API_KEY` (and `NORTHD_MAIL_DOMAIN=yourdomain.com`) or the
`SMTP_*` variables, restart, then use the **Veyora Mail** card in the Veyora
tab or type in the task box:
```
/mail friend@example.com Class reminder | Don't forget class starts at 6:30 PM.
```
**Draft with Veyora** writes the subject and message; **Send** always shows a
confirmation (sender, recipients, subject) before anything goes out.
```bash
# Is mail configured? (no secrets; shows own-domain address + missing vars)
curl -s localhost:8787/api/mail/status
# Validate + preview without sending (503 mail_not_configured if unconfigured)
curl -s -X POST localhost:8787/api/mail \
  -H 'Content-Type: application/json' \
  -d '{"to":"friend@example.com","subject":"Class reminder","body":"Starts at 6:30 PM.","preview":true}'
# Send (requires confirm:true; without it you get 428)
curl -s -X POST localhost:8787/api/mail \
  -H 'Content-Type: application/json' \
  -d '{"to":"friend@example.com","subject":"Class reminder","body":"Starts at 6:30 PM.","confirm":true}'
# History (sent + inbox) / clear
curl -s localhost:8787/api/mail
curl -s -X POST localhost:8787/api/mail/clear -H 'Content-Type: application/json' -d '{}'
# Inbound webhook (set NORTHD_MAIL_WEBHOOK_SECRET to require the header)
curl -s -X POST localhost:8787/api/mail/inbound \
  -H 'Content-Type: application/json' -H 'x-northd-mail-secret: <secret>' \
  -d '{"from":"friend@example.com","to":"veyora@northd.email","subject":"Re: Class","text":"Got it!"}'
```

## Persistent cloud computers
In the Computer tab, **Cloud computers** saves named computers that survive
restarts. Type a name, pick a type, click **New computer**; then **Start**,
**Open shell**, **Stop**, or **Delete**. Commands typed in the "Run in the
selected computer" box execute inside that computer's workspace.
```bash
# List saved computers, types, isolation info
curl -s localhost:8787/api/cloud/computers
# Create one
curl -s -X POST localhost:8787/api/cloud/computers \
  -H 'Content-Type: application/json' -d '{"name":"Build box","type":"linux"}'
# Start its shell / run a command in its workspace / stop it
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/start -d '{}'
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/run \
  -H 'Content-Type: application/json' -d '{"command":"ls -la && node -v"}'
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/stop -d '{}'
# Files in its workspace
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/file \
  -H 'Content-Type: application/json' -d '{"path":"notes.txt","content":"hello\n"}'
curl -s 'localhost:8787/api/cloud/computers/<ID>/file?path=notes.txt'
# Delete the computer and its workspace
curl -s -X DELETE localhost:8787/api/cloud/computers/<ID>
```
