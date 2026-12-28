# Cloud computer

The cloud computer runs commands and virtual machines on the machine hosting
the NorthD server — not inside the browser sandbox.

## Concepts
- **Cloud computer** — a named computer that survives server restarts. Each
  one has a record in `DATA_DIR/computers.json` and its own workspace folder
  `DATA_DIR/computers/<id>/workspace` (seeded with `README.md`). Create it
  once, then start, run commands in it, read/write its files, stop it, and
  come back later — its files are still there. `HOME` and `NORTHD_HOME` point
  at the workspace so tools it runs keep their state inside it.
- **One-shot run** — execute a command and get its output, exit code, and
  timeout/truncation flags. Good for a single check.
- **Virtual machine** — a throwaway PTY session that stays open between runs
  while the server is alive. Create, attach, send input, stream output, and
  kill. Cloud computer shells also stream through `/api/cloud/vms/:id/output`
  but are listed under `/api/cloud/computers`, not as VMs.

## Machine types
| Type | Shell | Notes |
| --- | --- | --- |
| `linux` | `bash` | Available when bash exists on the host (default) |
| `mac` | `zsh` | Available when zsh exists on the host |
| `posix` | `sh` | Always available on POSIX hosts |
| `windows` | `powershell` | Refused with HTTP 409 if PowerShell is absent |

A type is only offered as usable when its shell is present; otherwise the UI
shows it unavailable and creation fails with a clear error.

## Host requirements
- Python 3 with the `pty` module (standard on macOS/Linux).
- The chosen shell (`bash`, `zsh`, or `powershell`).
- The server user must be allowed to spawn the process.

## Cloud computer API
```bash
# list saved computers + types + isolation info
curl -s localhost:8787/api/cloud/computers
# create one
curl -s -X POST localhost:8787/api/cloud/computers \
  -H 'Content-Type: application/json' -d '{"name":"Build box","type":"linux"}'
# start its shell (returns sessionId for /api/cloud/vms/:id/output SSE)
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/start -d '{}'
# run a command inside its workspace
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/run \
  -H 'Content-Type: application/json' -d '{"command":"ls -la && node -v"}'
# files inside its workspace
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/file \
  -H 'Content-Type: application/json' -d '{"path":"notes.txt","content":"hello\n"}'
curl -s 'localhost:8787/api/cloud/computers/<ID>/file?path=notes.txt'
curl -s 'localhost:8787/api/cloud/computers/<ID>/files?path=.'
# stop the shell (files are kept) / delete the computer and its files
curl -s -X POST localhost:8787/api/cloud/computers/<ID>/stop -d '{}'
curl -s -X DELETE localhost:8787/api/cloud/computers/<ID>
```
`mode: "append"` on the file write appends instead of replacing, and every
write returns a `diff` (`added`/`removed` line counts). File paths that escape
the workspace return `400`; files over 2 MB return `413`.

## Security
These endpoints execute arbitrary commands as the server user. Bind the server
to a trusted interface, do not expose it publicly without auth, and review
destructive commands. `/api/cloud/run` and `/api/cloud/computers/:id/run` are
capped at 120 s and 200 KB output, and destructive commands need
`confirm: true`. Cloud computers are host shells in isolated workspace
directories (not containers); `/api/cloud/computers` reports whether Docker is
present via `isolation.docker`.
