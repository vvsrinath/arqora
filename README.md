# ARQORA — From Hand Sketch to Architectural Reality

**Version 3.10.0** · Offline-first PWA for architecture, civil and mechanical students — trace a hand sketch, draw it precisely, check its projections, and publish a print-ready sheet. Everything runs on your own device: **no server, no uploads, no account, no analytics, no cookies.** After the first load it works fully offline, including on 2 GB RAM phones.

Created & developed by **Srinath Vatchavari Venkateshan** (Mechanical Engineering background) — built because students were losing studio nights to scattered, broken tools. Feedback from students shapes the roadmap; see the About section on the landing page.

---

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 124 Vitest unit/render tests
npm run typecheck  # strict TypeScript, noUncheckedIndexedAccess
npm run build      # tsc + Vite build → dist/ (PWA-ready static site)
npm run e2e        # 3 Playwright end-to-end flows (create→draw→export, trace, offline reload)
```

Deploy `dist/` as a static site — **Cloudflare Pages** (recommended) or Netlify. Build command `npm run build`, output `dist` — full steps in [`docs/HOSTING.md`](docs/HOSTING.md). No backend exists to configure.

## The workflow (guided, studio to studio)

Each studio ends with a **Next-Step pill** so you never wonder where to go next:

**Trace → Draw → Orthographic Lab → Sheets → Export PDF**

1. **Trace** a photo of your sketch → 2. **Send Vectors to Draw** → refine, dimension, add walls/blocks → 3. **Place on Sheet** → preflight, fix, export.

New projects open straight onto an **A3 @ 1:100** canvas ("New Sketch" — one tap, setup under *Advanced Setup*).

## Studios

### 📷 Trace — photograph → correct → clean → vector → calibrate → verify
- Photo / camera / gallery / **multi-page PDF** import (rendered on-device, ~300 DPI)
- Perspective warp with Harris **auto paper-corner detection** + manual drag corners, photo-quality checker
- **CamScanner-style capture stage**: sticky preview, floating capture pill, one-tap **Auto Scan**, clickable 6-stage stepper, Before/After wipe slider
- Clean modes: Sauvola / Bradley / manual threshold with illumination correction; **centreline vectors or filled poché**
- **Batch scan queue**: add up to 12 photos, process once — each page auto-traces as `Trace p1, p2…` shapes with per-page status and cancel
- Multi-photo **stitch** for A1/A2 sheets, rotate ±90°, 2-point scale calibration, 1-tap room auto-dimension, verify compare modes
- Scan modes (B/W, grayscale, colour photo) with **Send scan to Sheet**

### ✏️ Draw — canvas-first CAD sketching
- Full toolset: line, polyline, rectangle, circle, ellipse, polygon, arc, Bézier, freehand/pencil, text, linear + **angular dimensions**, leader, hatch, measure, trim/extend/join/split, fillet, align, exact rotate/scale/offset/array, gradients/shadows
- **Block Library**: single/double door swings, window, U/L stairs, WC, basin, tree, person — stamped at the snapped cursor as grouped shapes on their proper layers, with ghost preview
- **Wall tool**: two clicks → double-line wall polygon with real thickness (100/115/200/230/300 mm); tapping a Door/Window block **on** a wall punches the opening and aligns the block to it
- Snapping (endpoint/midpoint/centre/intersection/perpendicular/tangent/grid), angle lock, typed-distance entry, numeric coordinates, layers (colour/weight/opacity/blend/reorder/lock)
- Canvas-first UI: floating pill toolbar, slide-over inspector (draggable bottom sheet on mobile), auto-hiding header/dock while drawing, 2-finger tap undo / **3-finger tap redo**, offset snap crosshair 45 px above your finger, Snap/Angle/Light-mode status badges, screen-reader canvas summary (`aria-live`)
- DXF (ASCII) import/export, SVG import/export, beginner quick dock for first-years

### ⬜ Orthographic Lab
- First/third-angle projections in **all 6 directions** with occlusion-sampled dashed hidden lines, 45° miter construction tutor (5 steps)
- **Exam Mode**: timed 5-question practice on the tutor steps (projection-aware), rubric-band grading, printable result slip
- Conflict/ambiguity validation, manual dimension checks, Section A–A (boxes + drawn plan), elevation-from-plan with per-shape heights/sills
- 2D→3D extrusion, lazy WebGL viewer with SVG isometric fallback, one-tap **Make A3 sheet**

### 🖨 Sheets — publisher
- A0–A4 + custom sizes, true-scale or auto-fit, margin/centre guides, reserved title-block strip fed by Campus profiles
- Placed images: drag/resize/rotate/crop/frames/white-knockout/blend, **distribute evenly**, arrow-key nudge (1 mm, Shift = 10 mm)
- Templates (Concept / Site / Orthographic / Portfolio) and a **compliance audit block** stamped with a hash of your ruleset checks
- **Preflight** with plain-English warnings and one-click **Fix automatically** actions (thin lines → 0.13 mm, missing name/north arrow/institution, tiny labels, overlaps, low-DPI images)
- **Direct PDF generation** (pdf-lib, true page size, 300 DPI render — no print dialog) *and* browser Print for fully-vector plotter output, tiled A4 printing, SVG/PNG/pack exports

### 🎓 Campus, Standards & Rules
- Institution / student / subject profiles, logo, template import/export, fictional-labelled sample gallery
- **QR class preset**: share college/subject/roll/sheet settings as a link *or a scannable QR card* — classmates open ARQORA pre-filled
- Standards presets + custom duplicates, clearly labelled unverified unless you verify them
- **Pan-India rules engine** (3 tiers): NBC baseline → state presets (TN/MH/Delhi/Karnataka/Kerala) → your editable overrides with JSON export/import. Values are **indicative — always verify against your institution/local-body manual**

### ✓ Review & Jury
- Stamped review notes, portable review JSON with revision-hash mismatch detection
- Presentation mode with slide timer, weighted rubric with auto grade, printable jury report

### ★ Portfolio, Utilities, Learn
- **Arch Profile**: best-works gallery with thumbnails, auto-derived skills, achievements, printable portfolio export
- **Utilities**: FSI/stair/ramp calculators with live audit trails, Will-It-Fit sheet simulator, sun-path/wind, offline PDF merge/compress
- **Learn**: 6 bite-size lessons that tick themselves off from your real project state, glossary, printable handout, class poster with QR

## Privacy, autosave & trust
- **Device-only by design.** The only network fetch in the app is the same-origin `/wasm/geometry.wasm`; all image/PDF/geometry work happens in your browser (Web Workers + Rust/WASM).
- Storage merges localStorage + IndexedDB + OPFS (newest wins). Every save keeps the **previous version as a recoverable backup** — a torn save surfaces a "Recovered autosave found" banner instead of silent loss; storage-full states warn with Export/Retry actions; closing the tab flushes the in-flight project.
- Header shows **"Saved locally • Just now / 2m ago"** and a one-tap **Backup .arch** reminder; `.arch` is an open ZIP container (manifest + project + geometry + sheets + images) for backup/moving devices.
- No Sentry/cloud reporting (privacy): errors show a local boundary with *Copy Error + Project State*.

## PWA & install
Real 192/512/maskable icons, offline shell, prompt-mode updates (you restart when ready — never mid-draft), deep links (`?view=draw`), and guided install flows for Android, iPhone ("Add to Home Screen") and desktop. Browsers can't force an install prompt, so ARQORA detects the platform and shows the exact taps.

## Performance (2 GB phones welcome)
- Shell is ~63 KB gzip; every studio and heavy lib (pdf.js, pdf-lib, polygon-clipping, qrcode) lazy-loads on demand
- **Light mode** auto-detected (`deviceMemory`/`hardwareConcurrency`) or forced in Settings: smaller import caps, undo/trace caps, downscaled images
- Image/geometry/ZIP work runs in Web Workers; a **Rust/WASM geometry kernel** (34 KB, plain `extern "C"` ABI) accelerates simplify/Sauvola/thinning/denoise with identical TypeScript fallbacks
- See [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) and [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md)

## Tech stack
React + TypeScript + Vite · Rust/WASM (`crates/geometry-kernel`; sibling crates are tested native mirrors) · fflate · pdf-lib · pdfjs-dist · polygon-clipping · qrcode · Tailwind-free hand-rolled design system ("Drafting Paper & Ink", light default + Night Studio dark)

## Repository layout
```
src/app/            shell, landing page, install flow, navigation
src/studios/        trace · vector (Draw) · orthographic · sheets · campus · review · portfolio · utilities · learn
src/core/           model, geometry (snap/warp/ortho/svg/dxf), storage (.arch/OPFS/migrate), rulesets, blocks, preset, wasm
src/workers/        trace + compute Web Workers
crates/             Rust/WASM geometry kernel + native mirror crates
e2e/ tests/         Playwright flows · Vitest unit/render/parity suites
docs/               HOSTING · ARCHITECTURE · PERFORMANCE · BENCHMARKS · FEATURE_CHECKLIST
public/wasm/        built geometry.wasm (rebuild: scripts/build-wasm.sh)
```

## Honest limitations
- **Direct PDF is a 300 DPI raster embed** at true page size (fast, phone-friendly); use Sheets → *Print via browser* when you need fully-vector lines for a plotter.
- **DXF is ASCII only** (binary DXF unsupported); PDF compression uses object streams, so photo-heavy PDFs stay large.
- Draw renders as SVG DOM — multi-thousand-shape imports (large DXFs) can repaint slowly on low-end phones; traced shapes are capped per page to keep devices fluid.
- Projection-symbol artwork and all state-byelaw values are **indicative starting points** — verify against your institution manual / local body before claiming compliance.
- QR preset sharing *generates* codes; in-app camera QR scanning is not included. Physical plotter/Android-device QA is still pending pilot feedback.

## Version history
See [`CHANGELOG.md`](CHANGELOG.md) (current: **3.10.0**) and [`docs/FEATURE_CHECKLIST.md`](docs/FEATURE_CHECKLIST.md).

---
© 2026 Srinath Vatchavari Venkateshan — All rights reserved · Created & developed by Srinath Vatchavari Venkateshan · Offline-first PWA · Projects stored locally — export .arch backups regularly.
