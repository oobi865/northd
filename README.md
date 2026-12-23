# Pixel Arts — AhmadGPT + NorthD prototypes

This workspace contains two runnable apps from the Pixel Arts master prompt, plus a small local API server.

## Run

```bash
cd /Users/ahmad/PixelArts
node server/server.js
```

Open:

- http://localhost:8787/ — hub
- http://localhost:8787/AhmadGPT/
- http://localhost:8787/NorthD/

The server listens on port 8787 (override with `PORT`).

## Providers (optional, server-side)

Set one or more before starting the server:

```bash
OPENAI_API_KEY=*** \
OPENAI_BASE_URL=https://api.openai.com/v1 \   # optional, OpenAI-compatible endpoints
OPENAI_MODEL=gpt-4.1-mini \                    # optional default
ANTHROPIC_API_KEY=... \
GEMINI_API_KEY=... \
node server/server.js
```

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
- Veyra: task input, browse/AI permissions, fetch (URL or search fallback), analyze, activity log, STOP via AbortController. Form filling and computer control are disabled and labeled as native-shell features.
- Split screen with its own address bar.
- Theme presets (Liquid Blue, Midnight, Galaxy, Aqua, Gold, Cyber), custom accent, font, wallpaper upload (Pro/Ultra), animations, sidebar position, AI-generated themes (provider required).
- Settings, profile switching, extension registry (UI only), export/clear data, limitations list.

Not implemented in this build: a real browser engine/tab groups/sync, extension runtime, password manager, translation, AI Theme Store backend, native desktop packaging, form filling/computer control, full multi-agent workflows.

## Server endpoints

- `GET /api/status` — which provider keys are configured (no secrets).
- `POST /api/chat` — `{messages, model, provider, upstreamModel}`.
- `POST /api/fetch` — `{url}` returns `{title, text}` for Veyra/summarize/download.
- `GET /api/view?url=...` — returns a sandboxed HTML document for the iframe.
- `GET /api/title?url=...` — lightweight title lookup.
- `POST /api/search` — DuckDuckGo HTML parser; currently flaky in this environment, so NorthD navigates search directly instead.

Security notes: the server blocks localhost/link-local targets for fetch/view, caps body/page sizes, applies per-IP rate limits, and does not log keys. `/api/view` is an open proxy for public http(s) pages by design; restrict it before any public deployment.

## Verification performed

- AhmadGPT: no-provider error path; successful chat through a local mock OpenAI-compatible endpoint; model picker/status; persistence.
- NorthD: navigation and search, sandboxed frame, split pane, bookmark/history modals, page-text download, private tab guard, Veyra fetch→analyze with a mock provider, Veyra STOP, Pro tier gating, AI theme generation with a mock provider.
- Both apps were exercised in a real browser; no console errors in the final paths tested.

The mock endpoint used for testing lives outside the app (`/Users/ahmad/.hermes/cache/scratch/mock_openai.py`) and is not part of the runtime.
## Build & publish (scripts/build-and-publish.js)

One command rebuilds every target, ad-hoc signs the .app bundles, packages DMGs/ZIPs,
refreshes `website/downloads.json` and writes `dist/publish.json`:

    node scripts/build-and-publish.js                 # full rebuild + publish
    node scripts/build-and-publish.js --skip-build     # repackage existing builds
    node scripts/build-and-publish.js --out /tmp/publish

Requires the bundled Xcode 27.3 at /Users/ahmad/Downloads/Xcode.app and its xcodebuild;
the project is generated at /tmp/northd/NorthD.xcodeproj (sources copied from
NorthD/Apple). Outputs in NorthD/Apple/dist:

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


## Running

    node scripts/supervisor.js     # keeps the API server alive on :8787, restarts on crash

`/` serves the NorthD browser, `/website/` is the download site, `/downloads/<file>` serves artifacts,
`/downloads.json` and `/publish` serve the manifest. The supervisor restarts the server if it exits,
so a crash no longer leaves you with a dead site.


## App icon

The app icon comes from artwork at `/tmp/NorthD-icon-1024.png` (or replace that file with your own
1024×1024 image and re-run `node scripts/build-and-publish.js`). The build script embeds it as
`Contents/Resources/NorthD.icns`, sets `CFBundleIconFile`, re-signs each bundle, and re-packs the
DMGs/ZIPs. `scripts/store-submit.js` reuses the same bundles for store packages.
