# NorthD

A desktop-first browser with AI built in — designed like a piece of art, not a template.

NorthD is a Chromium-based web experience with 13 custom themes, six painted canvas backdrops, a motion-driven new tab, and a sidebar that gives you ClickGPT (page chat), Veyra (browser agent), and a real terminal — all in one window.

## Features

- **Painted hero** — a canvas on the new tab repaints each frame with layered gradient washes and a seeded brush-texture layer (mulberry32) so it never shimmers.
- **13 themes** — Liquid, Midnight, Galaxy, Aqua, Gold, Cyber, Impressionist, Art Nouveau, Bauhaus, Ukiyo, Forest, Rose Quartz, Monochrome.
- **6 painted backdrops** — Mona Lisa, First Light, Ember, Abyss, Bloom, Aurora — plus your own image.
- **10 hand-drawn SVG icons** instead of unicode glyphs.
- **Motion as craft** — named keyframes, staged new-tab entrance, modals scale in, toasts slide. All respects the in-app Animations toggle and `prefers-reduced-motion`.
- **AI sidebar** — ClickGPT for page conversation, Veyra for browsing tasks with permissions, and a Terminal that runs commands on the host machine.
- **Sandboxed web** — pages render in a sandboxed iframe. Logins, cookies, and payments are not available in the preview.
- **Battle banner** — "NorthD vs ChatGPT Atlas: the search engine is Chromium, and NorthD wins by design."

## Easter eggs

1. **Konami code** (↑↑↓↓←→←→BB) — cycles all six painted backdrops, shows a toast, and pulses the hero canvas 2% for 700ms.
2. **Type "northd" in the address bar** — reveals the battle banner.
3. **First run** — a one-time banner explains the sandbox limitations.

## Files

```
NorthD/
  index.html          — app shell, new tab, sidebar panels, terminal
  app.js              — app logic, WALLPAPERS, makeBrushTexture, ICONS, 13 themes, easter eggs
  art.css             — motion, hero layering, surfaces, ads, toasts, boot
  styles.css          — base layout and nav
  ART-DIRECTION.md    — design spec
  Apple/              — SwiftUI app source (macOS/iOS/visionOS)
    NorthDApp.swift
    NorthDModel.swift
    NorthD.xcodeproj/
    dist/             — built artifacts (zips, DMGs, checksums)
```

## Run locally

```bash
cd /Users/ahmad/PixelArts
node server/server.js
```

Open http://localhost:8787/NorthD/

## Build

```bash
node scripts/build-and-publish.js
```

## License

Private — Ahmad's project. All rights reserved.