# Cloud computer

The cloud computer runs commands and virtual machines on the machine hosting
the NorthD server — not inside the browser sandbox.

## Concepts
- **One-shot run** — execute a command and get its output, exit code, and
  timeout/truncation flags. Good for a single check.
- **Virtual machine** — a persistent PTY session that stays open between runs,
  so you can type repeatedly into the same shell. Create, attach, send input,
  stream output, and kill.

## Machine types
| Type | Shell | Notes |
| --- | --- | --- |
| `linux` | `bash` | Available when bash exists on the host |
| `mac` | `zsh` | Available when zsh exists on the host |
| `windows` | `powershell` | Refused with HTTP 409 if PowerShell is absent |

A type is only offered as usable when its shell is present; otherwise the UI
shows it unavailable and creation fails with a clear error.

## Host requirements
- Python 3 with the `pty` module (standard on macOS/Linux).
- The chosen shell (`bash`, `zsh`, or `powershell`).
- The server user must be allowed to spawn the process.

## Security
These endpoints execute arbitrary commands as the server user. Bind the server
to a trusted interface, do not expose it publicly without auth, and review
destructive commands. `/api/cloud/run` is capped at 120 s and 200 KB output.
