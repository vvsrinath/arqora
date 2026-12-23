# ARQORA — From Hand Sketch to Architectural Reality
Offline-first PWA for architecture students/faculty.

## Run
```bash
npm install
npm run dev      # http://localhost:5173
npm test         # vitest
npm run build    # tsc + vite build (dist/, PWA-ready)
```
Deploy `dist/` to Cloudflare Pages (build command `npm run build`, output `dist`).

## What's inside (Milestone 1 + core studios)
- **Projects**: create/open/delete, autosave (IndexedDB + localStorage), undo/redo, export/import open `.arch` (ZIP via fflate: manifest.json, project.json, geometry/, sheets/, images/, metadata/).
- **Trace**: photo/camera/drop import, 4-corner perspective warp, illumination correction, Sauvola/Bradley/manual threshold, centreline skeleton (Zhang-Suen thinning) and filled poché (contour tracing), scale calibration, original/vector comparison. PDF pages: export page as image first (pdf.js not bundled in M1).
- **Draw**: line/polyline/rect/circle/polygon/arc/bezier/freehand/text/dimension/leader/hatch, select/move/node-edit, rotate/mirror/scale/offset/simplify, snapping (endpoint/midpoint/centre/intersection/grid), layers, line weights 0.13–1.00 mm, dash patterns, hatch patterns, SVG import/export.
- **Orthographic Lab**: first/third-angle Front/Top/Side projections from 3D boxes, 45° miter guide, dimension-conflict detection, ambiguity notes, 2D→3D extrusion, 3D→2D projection, isometric wireframe fallback.
- **Sheets**: ISO A0–A4, portrait/landscape/custom margins, auto title block from Campus profile, raster placement with DPI estimate, grayscale preview, print preflight (Ready/Warnings/Errors), print-to-PDF at 100% (vectors preserved), tiled A4 assembly.
- **Campus + Standards**: institution/student/subject profiles (no fabricated directory; verified only with source note), standards presets clearly labelled unverified, COA education vs technical standards distinction documented.
- **Review**: stamped notes, portable review JSON with project hash + revision mismatch detection.
- **Utilities**: scale, area, FSI, stairs, ramps, north arrow, scale bar, sun-path, wind rose.
- **Shell**: light/dark/system/high-contrast themes, beginner/standard/advanced modes, text size, Ctrl+K palette, shortcuts, mobile bottom nav, PWA service worker.

## Known limitations (honest)
- **Rust/WASM:** the shipped kernel (`crates/geometry-kernel` → `public/wasm/geometry.wasm`, 34 KB, rebuilt by `scripts/build-wasm.sh`) compiles and runs in-browser: Douglas–Peucker simplify, polygon area, path length, Sauvola, Bradley, enhance, Zhang–Suen thinning, denoise — every one Node-verified against the built .wasm, with identical TypeScript fallbacks when WASM is unavailable. The sibling crates (`image-processing`, `sketch-tracer`, `orthographic-engine`, `pdf-preflight`) hold tested native mirrors of the same algorithms (10 cargo tests); the app loads the geometry-kernel WASM.
- **Booleans** run via lazy `polygon-clipping`; **hidden lines** are occlusion-sampled dashed edges; **3D** is a lazy raw-WebGL viewer with the SVG isometric as fallback when WebGL is unavailable.
- **PDF import** uses lazy pdf.js (multi-page, excluded from precache, runtime-cached); **auto paper-corner detection** is Harris-based with manual drag fallback.
- **Pinch-zoom**: two-finger pinch + pan on the Draw canvas (plus wheel/buttons/double-click fit).
- Projection symbol artwork follows the standard truncated-cone arrangement (mirrored per angle) but must still be **verified against your institution manual** before claiming compliance.
- PDF compression uses object streams (no rasterisation), so photo-heavy PDFs may stay large — export vectors from Sheets instead.

See `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `docs/FEATURE_CHECKLIST.md`.

## Hosting (Cloudflare Pages — device-only, no server computes anything)
ARQORA is a **static site**. `grep -r "fetch(" src` returns nothing: no backend, no account, no uploads. All geometry/image/PDF work runs in the visitor's browser (Rust/WASM kernel + Web Workers), data lives in IndexedDB/OPFS/localStorage on that device.

Deploy: Cloudflare Pages → connect repo (or `wrangler pages deploy dist`) · Build `npm run build` · Output `dist` · `wrangler.toml` + `public/_headers`/`_redirects` pin immutable asset caching, no-cache for `index.html`/`sw.js`, and a strict CSP.

### Works on a 2 GB phone
- Studios are lazy-loaded (only the opened tool downloads) — startup JS is the shell only.
- **Light mode** (auto-detected via `deviceMemory`/`hardwareConcurrency`, or Settings → Phone speed): photos downscaled to ≤1024 px on import, undo capped at 20, trace capped at 250 shapes, drags use one undo snapshot instead of cloning per frame.
- Service worker precaches the shell; after first load everything works offline.

### Kid-friendly
- **Learn** (★ in nav): 6 tiny lessons with plain words, big tap targets, ticks when done, plus a tap-to-explain glossary.
- **Easy mode** (Settings / first run): 52 px buttons, larger text, all tool names visible.
- Home (no project yet): 3 big steps — Make → Draw/Trace → Print.
