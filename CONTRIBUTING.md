# Contributing

Thanks for helping improve NorthD and the Pixel Arts prototypes.

## Ground rules
- Keep changes focused and reviewed. One logical change per pull request.
- No fabricated results: if something is not implemented, say so. Do not add
  placeholders that look like working features.
- Respect the design direction in `NorthD/ART-DIRECTION.md`: hand-designed
  visuals, restrained real motion, SVG icons, no AI-slop copy.
- Keep `reduce-motion` gating intact (in-app Animations switch and
  `prefers-reduced-motion`). New animation must respect both.
- Do not commit secrets. Provider keys and Apple credentials belong in the
  environment (`.env` is git-ignored), never in the repo.

## Development
```bash
node server/server.js           # API + static files on :8787
node --check server/server.js   # syntax check the server
node --check NorthD/app.js      # syntax check the browser shell
```

## Adding a command
Commands live in the `COMMANDS` array in `NorthD/app.js` (the command palette).
Each entry needs an `id`, `title`, optional `hint`, and a `run` function. Add a
matching row to `COMMANDS.md` and the changelog.

## Adding a cloud-machine type
1. Add the shell mapping to `CLOUD_TYPES` in `server/server.js`.
2. The type is marked unavailable automatically when its shell is missing on
   the host, and creation fails with a clear error rather than pretending.
3. Document it in `docs/CLOUD-COMPUTER.md` and the README.

## Testing
There is no automated suite; verification is static (`node --check`, grep) plus
manual endpoint checks. Please run the syntax checks above and, when you touch
the API, exercise the endpoint with `curl`.
