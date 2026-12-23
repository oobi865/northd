# NorthD — Browser Edition art direction

## What makes it feel designed, not defaulted
- **Painted hero**: a canvas on the new tab repaints each frame — layered gradient washes and drifting light fields animate, while a pre-rendered brush-texture layer (grain + strokes + depth accents, seeded with mulberry32) is composited without flicker. No per-frame random, so the painting doesn't shimmer.
- **Motion as craft**: 10 named keyframes: drift-a/b/c, breathe, shimmer, fade-up, fade-in, scale-in, sweep, pulse-dot. Staged entrance on new-tab blocks; modals scale in; toasts slide. All motion respects the in-app Animations toggle and `prefers-reduced-motion`.
- **Surfaces**: museum-style cards (hairline border, inset top light, deep soft shadow, saturated glass), search field with a focus sheen, primary buttons with a hover sweep and tactile press.
- **Icons**: 10 hand-drawn SVG icons instead of unicode glyphs, injected on load.
- **Themes**: 13 palettes (Liquid, Midnight, Galaxy, Aqua, Gold, Cyber, Impressionist, Art Nouveau, Bauhaus, Ukiyo, Forest, Rose Quartz, Monochrome), each with its own new-tab wash, glass and border tuning.
- **Backdrops**: six painted presets (Mona Lisa, First Light, Ember, Abyss, Bloom, Aurora) or a user image.

## Files
- `art.css` — motion, hero layering, surfaces, icons, refinements.
- `app.js` — `WALLPAPERS` palettes, `makeBrushTexture`/seeded painter, `ICONS` map, 13 themes, settings wiring. RAF loop cancels on tab hide and on re-entry; resize debounced; no duplicate listeners.
- `index.html` — canvas + shade inside the new tab; `data-icon` hooks.

## Verified
- `node --check` clean for app.js and build-and-publish.js.
- All assets return 200 from the local server.
- 13/13 theme objects have required keys; 10/10 icon names match `data-icon` usage.
- Legacy `NorthD-1.0-macOS.dmg` removed from disk and manifest; current builds are `NorthD-macOS.dmg` (universal), `NorthD-macOS-AppleSilicon.dmg` (arm64) and `NorthD-macOS-Intel.dmg` (x86_64).

## Not verified
- Visual appearance: no browser and no vision credits in this session, so composition and motion feel are unconfirmed by eye.

## Easter egg
Konami code (↑↑↓↓←→←→BB) cycles the six painted backdrops and shows a toast. It also pulses the canvas 2% for 700ms. Works only when typing on the page (no modifier keys).

## Toasts
`.nd-toast` is a fixed, centered pill with glass styling; the easter egg adds `.nd-toast--center` and an `.out` state.
## First run
On the very first new-tab open, a banner appears at the top explaining that logins, cookies and payments are unavailable in the sandboxed preview. It appears once and is then stored in `localStorage` as `northdFirstRun`.
## Slogan
chatgpt atlas will be eliminated by northd — our slogan: the search engine is chromium

## Boot animation
A full-screen splash plays on first load: a paper airplane flies from bottom-left toward the sky, the star appears, the star bursts into 60 dust particles that fall and fade, and the NorthD logo fades in center. Total ~10 seconds. The caption 'NorthD' appears when the logo fades in. The splash fades out and is removed. The `nd-boot` element has a `gone` class that sets opacity 0 / visibility hidden, and a `transitionend` listener removes it.

## Ads banner
A dismissible "Sponsored" banner appears under the navbar on the new tab. It carries the NorthD positioning: Chromium search engine, ChatGPT Atlas will be eliminated by NorthD. Dismiss button hides it.

## Easter eggs
1. Konami code (↑↑↓↓←→←→BB) cycles painted backdrops + toast + canvas pulse.
2. Type "northd" in the address bar → battle banner appears at top: "NorthD vs ChatGPT Atlas: the search engine is Chromium, and NorthD wins by design."
3. First-run banner (once) explains sandboxed preview limits.
