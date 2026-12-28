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
| Run Veyra | Run the agent on the task box |
| Stop Veyra | Abort the running agent |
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
- `!buddy` — hatch or view this week's buddy
- `!help` — list commands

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

## Veyra outgoing calls
Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER` in
`.env` (or the server environment), then restart. In the Veyra panel use the
**Outgoing call** card, or type in the task box:

```
/call +966501234567 Reminder: your class starts at 5 PM.
```

In the card:
- **Language** lists all 65 Twilio `<Say>` locales by native name (Auto,
  العربية, English (US), Français, Deutsch, 日本語, 한국어, 中文（普通话）, …).
  On Auto, Veyra detects the language from the message text: Arabic, Japanese,
  Korean, Chinese, Hebrew, Russian, Hindi, Thai, Greek and other scripts by
  script; Spanish, French, German, Italian, Portuguese, Dutch, Turkish, Polish,
  Vietnamese and more by words/accents; English otherwise.
- **Voice** lists every Twilio voice for the chosen language (Auto = that
  locale's default, e.g. `Polly.Joanna` for en-US, `Polly.Zeina` for Arabic,
  `Polly.Hala-Neural`/`Polly.Zayd-Neural` for Gulf Arabic, `Polly.Celine` for
  French). It is disabled on Auto because the voice follows the detected
  language.
- **Draft with Veyra** writes a short spoken message from what you typed (or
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
