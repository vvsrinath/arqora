# Changelog
## 0.1.0 — Milestone 1 foundation + studios
- Vite/React/TS/PWA shell, design system, themes, beginner/standard/advanced modes, mobile nav, command palette.
- Shared document model, autosave (IndexedDB+localStorage), undo/redo, .arch export/import with ZIP path/size validation.
- Campus (institutions/students/subjects), Standards presets (unverified-labelled).
- Vector Studio, Trace, Orthographic Lab, Sheets with preflight/print, Review, Utilities.
- Tests: geometry, homography, Sauvola/thinning, ortho validation, utilities, SVG parse (scripts stripped).

## 0.2.0 — Kid-friendly + 2 GB phones + Cloudflare-static
- Learn studio: 6 plain-language lessons auto-ticked from real project state, tap-to-explain glossary, progress bar.
- Easy mode: 52px+ touch targets, larger text, friendly labels (Easy/Standard/Pro); Home "3 easy steps" first-run guide.
- Performance: React.lazy per-studio code-splitting (startup 292→189 KB, 94→63 KB gzip); auto Light mode via deviceMemory/cores (photos ≤1024px, undo≤20, trace≤250 shapes); drags use live update + single undo snapshot (no per-frame deep clone); image downscaling on import (Trace + Sheets raster); reduced-motion respected.
- Hosting: 100% static — zero fetch()/network calls in src (verified by grep); wrangler.toml (Pages, dist/), public/_headers (CSP/cache/security), _redirects SPA fallback. All work happens on the user's device; data in IndexedDB/localStorage.

## 0.3.0 — PDF trace import, auto corners, booleans, hidden lines, WebGL 3D
- Trace: PDF page-1 import via lazy pdf.js (453 KB + worker excluded from PWA precache, runtime CacheFirst); Harris auto paper-corner detection with safe manual fallback.
- Vector: real polygon booleans (polygon-clipping, lazy) union/intersect/subtract against nearest overlapping closed shape; originals replaced only on success, Undo restores.
- Orthographic: occlusion-sampled hidden-line generation (dashed grey) for front/top/side; lazy raw-WebGL solid viewer (no three.js, depth-tested hidden faces, drag/wheel) with SVG isometric fallback when WebGL unavailable.
- Tests: 19 pass (hidden-line occlusion incl. coincident-edge boundary case).

## 0.4.0 — Rust/WASM kernel, multi-page PDF, Trim/Extend
- Real Rust→WASM geometry kernel (`crates/geometry-kernel`, plain extern"C" ABI, no wasm-bindgen): Douglas–Peucker simplify, polygon area, path length. 26.8 KB in `public/wasm/geometry.wasm`, precached; TS fallback when unavailable. Rebuild: `scripts/build-wasm.sh`.
- Vector Simplify uses WASM; Trace traced shapes get a WASM simplification pass.
- PDF: multi-page navigation (Prev/Next, Page n/N) re-rendering pages locally.
- Draw: Trim at crossing + Extend to line (pure functions in utils, tail-intersection / ray-extension, no-change when no target found).
- Tests: 23 pass.

## 0.5.0 — WASM image kernels, Section A–A, template gallery
- Rust kernel gains Sauvola thresholding + Zhang–Suen thinning (verified in Node: exact 64 ink px on synthetic bar; bar thins to 12px centreline). Trace uses WASM first, TS fallback identical algorithms. Kernel 26.8→30.3 KB.
- Orthographic: Section A–A tab — sliding cut plane X, hatched poche rects for cut solids, dashed beyond-plane outlines, plain-language notes.
- Campus: template gallery with 3 clearly-fictional sample templates (unverified), one-tap copy-to-profile; teacher export/import workflow documented in-page.
- Tests: 24 pass.

## 1.0.1 — Launch hardening
- StudioErrorBoundary: a crashing studio shows a recovery card ("your work is safe", Try again / Reload) instead of a white screen.
- Render smoke tests (jsdom): App shell, Learn (EN+தமிழ் toggle), Orthographic Lab render without crashing. Total 38 tests.
- index.html: meta description, Open Graph/Twitter tags, apple-touch-icon; public/robots.txt.
- docs/PERFORMANCE.md: measured bundle sizes (shell 188.7 KB raw / 62.5 KB gzip; precache 393.6 KiB; pdf.js on-demand only).

## 1.0.3 — Per-sheet filters, copy/paste, Hindi Learn, feedback export
- Sheets: per-sheet shapeIds now honoured (auto-fit + SVG export draw only that sheet's shapes); Ortho-generated sheets record their shape ids; "Only ortho views / Show all" controls in Sheets.
- Draw: Copy/Paste (buttons + Ctrl+C/Ctrl+V) with offset cloning.
- Learn: हिन्दी (Hindi) full translation of all 6 lessons + glossary alongside English/தமிழ்; glossaries aligned (7 entries each).
- Settings: offline feedback form — downloads arqora-feedback.json with device/perf context; nothing auto-sent.
- Tests: 43 pass.

## 1.3.0 — English-only + remaining spec features completed
- English-only UI (owner direction): language selectors removed, UI forced to English; Learn defaults to English. (Translation dictionaries remain in code but unused by the shell.)
- Orthographic: Bottom view + Rear view with hidden-line edges (6-direction coverage).
- Draw: double-click a node in Node tool to delete it; numeric X/Y entry + move-selection-to-point; angle lock (H/V, 45°); favourite tools (★, persisted, favourites strip); two-finger pinch zoom/pan; right-click context menu (Duplicate/Edit nodes/Delete); shape outliner.
- DXF ASCII import (LINE/LWPOLYLINE/POLYLINE/CIRCLE/ARC/TEXT, INSUNITS scaling).
- Trace: photo quality checker; Worker also runs Clean + Filled tracing; Cancel operation button (terminates worker, originals untouched).
- Sheets: CUSTOM sheet size with W/H mm inputs; title-block layouts (bottom-right, right-side vertical, compact) from institution profile; per-sheet shape filters.
- Campus: duplicate any standards preset into an editable custom profile (persisted, usable in Sheets).
- Utilities: real PDF compression via pdf-lib (object streams, on-device, lazy chunk excluded from precache).
- Settings: searchable settings; Projects: Backup-all ZIP; storage >80% warning.
- Tests: 53 pass.

## 1.4.0 — Jury Review + Student Arch Profile (Portfolio)
- Review → Jury mode: full-screen presentation of sheets (←/→/Esc, slide dots), presentation timer (5–20 min, pause/reset, time-up flag), editable rubric (criteria/max/score) with auto total/percent/grade, panelists + date + verdict, printable jury report download. Rubric persists in the project (jury field).
- New Arch Profile (Portfolio) studio: profile card from Campus data, auto-derived skills chips from actual project contents, best-works gallery with live SVG thumbnails per project (★ star), achievements & repertoire CRUD (persisted locally), printable portfolio export (HTML → PDF).
- Nav + Home card for Arch Profile; fixed missing nav.portfolio i18n key.
- Tests: 56 pass. Verified live in browser (Arch Profile screen renders portfolio/skills/achievements correctly).

## 1.5.0 — Spec audit: remaining features completed (English-only UI)
- Orthographic: Right-side, Bottom and Rear views with hidden-line edges (all six directions).
- Vector: perpendicular + tangent snapping (independent toggles), add-node by clicking a segment in Node tool, layer reorder (↑↓), per-layer colour picker + line-weight, long-press context menu, pinch zoom (already had buttons/wheel).
- Trace: rotate image ±90° (corners reset with guidance).
- Sheets: extra preflight checks (tiny text <1.8mm, overlapping filled shapes), placed-image alignment (left/centre/right).
- Utilities: jurisdiction profile (name/source/version, persisted) shown with FSI — educational only, no compliance claims.
- Standards: publication + verification date fields on presets, shown in Campus.
- docs/BENCHMARKS.md: measured WASM timings (simplify 20k pts 61.7ms; Sauvola 1600×1200 270ms; thinning 391ms — desktop Node, dense stress patterns).
- Tests: 59 pass. Live-verified in browser (all six ortho directions present).

## 1.6.0 — Landing page, guided install, native-app feel
- Home is now a landing page: hero + Start-here steps, all 9 feature cards (incl. Jury Review & Arch Profile), platform install section (Android / iPhone / PC cards with detected-device hint), FAQ accordion, demo-project CTA.
- Install flow: real PNG icons (192/512 + maskable safe-zone + apple-touch), manifest shortcuts (Trace/Draw/Jury via ?view= deep links, honoured on load), persistent install banner with platform-aware text, guided install modal (exact steps per platform), appinstalled detection hides prompts once installed, 7-day dismissal.
- Native feel: apple-mobile-web-app metas + splash background, tap-highlight off, touch-action manipulation, overscroll none, press-scale feedback, 16px mobile inputs (no iOS zoom), safe-area padding, skip-to-content link, online/offline header chip, vibration feedback on tool picks (Android), standalone class hides install prompts.
- Draw: new Measure tool (click two points → mm/m/ft readout, draws nothing).
- Tests: 61 pass. Verified live: landing install + FAQ sections render; manifest contains icons+shortcuts+standalone.

## 1.7.0 — Replaces CamScanner / Canva-Slides / iLovePDF workflows
- CamScanner replacement: multi-photo stitching for A1/A2 sheets (overlap search + feathered composite, side-by-side or stacked), on top of photo-quality check, illumination correction, Sauvola cleanup, centreline/poché vectors, and one-tap Export traced SVG. No blurry-JPEG endpoint.
- Canva/PowerPoint replacement: Sheets true-scale mode (exact 1:20–1:500 paper size at 100% print, auto-fit alternative), ISO line weights, placed-image alignment, and sheets pack now includes PNG renders (1600px) alongside vectors.
- iLovePDF/Smallpdf replacement: Utilities → Merge & compress PDFs — reorderable multi-file merge into one portfolio PDF with object-stream compression, size/target reporting (default 10 MB classroom target), fully offline, no limits. Verified with a real 2-file merge test (3 pages out).
- Tests: 64 pass.

## 1.8.0 — White minimalist theme + separate landing page
- Whole app forced to clean white minimalist theme (light only; Settings theme picker replaced with Minimal White). Refined tokens: white surfaces, #ececec hairlines, no shadows, black-on-white nav active state, softer chips/inputs.
- Landing page is now a separate first screen (no app chrome): sticky white header (Features/How/Install/FAQ + Open ARQORA), big headline, feature grid (8 tools), how-it-works, platform install cards, FAQ, final CTA. "Open ARQORA" / demo enters the app shell and remembers entry (localStorage); ?view= deep links (PWA shortcuts) skip the landing. Sidebar gains a Website button to return.
- App Home remains the in-app dashboard after entry.
- Tests: 66 pass (landing renders first; entered users land in app Home).

## 1.9.0 — Professional Draw (AutoCAD-style measurement) + spec-gap completion
- Dynamic dimension label follows the cursor while drawing (distance · angle · paper-mm at current scale); bottom status bar (cursor XY, real vs paper mm, snap kind, typed distance, layer, zoom, scale).
- Direct distance entry: type a number while drawing, Enter places the point at exactly that distance toward the cursor. Drawing-scale selector (1:1–1:500) in the toolbar.
- Array tool (count × spacing duplicates), opacity slider, Measure tool (mm/m/ft, draws nothing).
- Perpendicular + tangent snapping; add-node by clicking a segment; layer reorder/colour/weight controls; long-press context menu.
- Orthographic: Right-side view (all six directions); "Use my drawn rectangles" links Trace/Draw rectangles directly into 2D→3D extrusion.
- Trace: rotate ±90°.
- Sheets: custom sizes, title-block layouts (horizontal/vertical/compact), true-scale mode, image alignment, extra preflight checks (tiny text, overlaps).
- Utilities: jurisdiction profile (name/source/version) with FSI. Standards presets carry publication/verification dates.
- Global professional white UI pass (hairlines, no shadows, black primary buttons, uppercase panel labels).
- Verified end-to-end live: demo sketch → Clean → 11 traced shapes in Draw → Ortho extrude adds solid with overlap validation. Tests: 59+ pass.

## 2.0.0 — Warm architectural premium redesign (white, minimalist, human)
- Palette psychology: warm paper white (#FAF9F6), ink (#1C1B17), terracotta/clay accent (#B4552D — earth/material warmth, creativity), sage success, sand neutrals. Mostly-white theme throughout the app.
- Editorial typography: Georgia serif display headings with italic terracotta accent words; sans body; uppercase micro-labels; pill primary buttons (ink, terracotta hover).
- Landing: blueprint-grid illustration (hand-drawn plan + elevation + north arrow + dimension ticks), numbered serif feature list (01–08, no emojis), hairline rules, generous whitespace.
- App: warm hairline borders, terracotta active-nav bar/focus/selection, warm scrollbars, canvas selection/snap accents in terracotta.
- Landing remains the separate first page; app shell after entry. Tests: 66 pass. Verified live (landing + shell screenshots, computed fonts/background).

## 2.0.1 — Full QA pass + dual free hosting (Cloudflare / Netlify)
- QA: browser-checked every view (landing, learn, trace, draw, ortho, sheets, campus, portfolio, review/jury, utilities, settings) — zero console errors. Fixed a real flash-of-empty-state bug: deep links now show a proper loading skeleton while IndexedDB/OPFS loads (with 2s storage timeouts so it can never hang).
- Hosting: netlify.toml (build/publish/SPA/security+cache headers, no functions) alongside wrangler.toml for Cloudflare Pages (`_headers`+`_redirects` in dist). docs/HOSTING.md with step-by-step for both. Static-only: no server code on either host.

## 2.1.0 — Phone & tablet responsive overhaul
- Tablet (761–1100px): icon-rail sidebar (76px) so the canvas keeps room; phones (≤760px): 60px bottom-nav targets, 48px inputs/buttons (16px font stops iOS zoom), safe-area padding top+bottom, dvh sizing, no horizontal scroll.
- Touch grips enlarged: Trace corner handles (~2× plus bigger numerals), Draw node/snap grips ~2.5×, canvas height capped at 58dvh on phones.
- Fixed Sheets grid: desktop 1.6fr/1 split now lives in a min-width:901px media rule, so phones correctly stack to one column (inline styles previously overrode the responsive collapse).
- Landing header links hide on small phones (Open button stays).
- Tests: 66 pass. Desktop verified unchanged (Sheets 620/388px columns).

## 2.2.0 — Ownership footer, About section, inspect deterrent
- Landing About section: why ARQORA was created (students struggling with scattered/broken tools; one calm all-in-one for Civil/Mechanical/Architecture basics; more features from user recommendations) + developer story (Srinath Vatchavari Venkateshan, Mechanical Engineering background, interdisciplinary problem-solver).
- Footer everywhere: © 2026 Srinath Vatchavari Venkateshan — All rights reserved · Created & developed by Srinath Vatchavari Venkateshan · LinkedIn / portfolio / email contacts.
- Casual inspection deterrent: F12 / Ctrl+Shift+I,J,C / Ctrl+U blocked with a notice; right-click menu suppressed outside canvas/inputs. (Client-side deterrent only — source is public on GitHub.)
- Tests: 67 pass.

## 2.2.1 — Device-only privacy proof
- Settings → Privacy check: live on-device audit (cookies, trackers, local storage items/quota, OPFS, server uploads, account) — all green verified in browser.
- Code audit: the only fetch() in src is the same-origin WASM engine file; no XHR/beacon/WebSocket/cookies/analytics; no serverless functions in either hosting config (Cloudflare wrangler.toml / Netlify netlify.toml are static-only).
- Landing FAQ gains "Where is my data stored?" — nowhere but the user's device.
- Tests: 68 pass.

## 2.3.0 — Professional Draw tools (CAD/Illustrator-grade) + beginner grouping
- New tools: Ellipse, Measure (mm/m/ft), plus existing suite.
- CAD-style measured drawing: live dynamic dimension tag (distance · angle · paper mm), type-a-distance entry (type number + Enter while drawing), drawing-scale selector, bottom status bar (cursor/real/paper/snap/layer/zoom/scale), angle lock H/V/45°.
- Exact transforms panel: rotate by typed degrees, scale by typed factor, offset by typed mm, fillet corners by radius (quadratic-arc sampling), rectangle corner radius, opacity, Array (count × spacing), Align selection (left/center/right/top/middle/bottom).
- Toolbar grouped by task (Edit/Basic/Path/Annotate); Beginner mode shows only basics + starter bar ("Draw a room for me", trace shortcut, typed-distance tip).
- Trace→3D link verified end-to-end in browser (demo sketch → 11 shapes → extruded solid with validation).
- Tests: 70 pass.

## 2.4.0 — MS Paint basics + CAD selection/join fixes in Draw
- New tools: Pencil (smoothed Chaikin freehand, no snap), Eraser (click/drag to erase, Undo restores), Fill bucket (fill colour picker + click closed shape), Join tool (click two glowing endpoints to join exactly there).
- Selection fixed: rubber-band marquee drag on empty canvas, larger hit tolerances + node grips, Ctrl+A / Select-all button, endpoint dots always visible on open paths (filled terracotta while drawing/joining) so joins are easy to find.
- CAD prompt line in the status bar ("Specify next point…", "JOIN: pick endpoint…", typed-distance echo).
- Beginner mode: persistent big-button quick bar (Pencil/Eraser/Line/Rectangle/Circle/Ellipse/Text/Measure/Undo/Trace) with 56px targets.
- Tests: 73 pass (Chaikin endpoints, join-at-endpoints orientation, marquee intersection).

## 2.4.0 — Export everywhere: .arch + PDF + PNG
- Header Export ▾ menu: .arch project file · PDF (print sheet at 100%, vectors preserved) · PNG image (2000px render of all visible shapes, bbox-fitted) · All-sheets PDF pack (HTML → multi-page PDF).
- Projects list: per-project .arch / PNG / PDF-pack buttons.
- Sheets: direct Export sheet PNG (2000px) alongside SVG + pack ZIP.
- Verified live: Export menu opens with all four options; PNG click downloads Trace-Test-House.png.
- Tests: 75 pass (SVG/PNG builder + print HTML).

## 2.4.1 — Audit corrections: real WASM denoise, domain crates, pinch hardening
- geometry-kernel gains `denoise` (ink-speck removal, Node-verified: 2px speck removed, 64px block kept); Trace fallback path uses WASM denoise. Kernel now 34.4 KB with 8 compute exports.
- crates/image-processing, sketch-tracer, orthographic-engine, pdf-preflight now contain real tested Rust (10 cargo tests passing) mirroring the shipped algorithms; crates/README.md maps shipped vs native crates.
- Pinch-zoom hardened: pointercancel clears pinch state; double-click empty canvas fits view (same fit logic as Fit button/Fit-on-open).
- README "Known limitations" rewritten to current truth (WASM shipped, booleans/hidden-lines/WebGL/pdf.js/Harris/pinch all implemented); stale Milestone-1 claims removed.

## 2.5.0 — Adobe-grade layers, images, type & templates; transform handles + smart guides
- Layers (Draw): per-layer opacity slider + blend modes (Normal/Multiply/Overlay/Screen/Darken), rendered as grouped SVG opacity/mix-blend; exports carry layer opacity.
- Shapes: gradient fills (from/to/angle), drop shadows, rectangle corner radius, opacity — in canvas, SVG export, Sheets and PNG/PDF renders.
- Text: multi-line wrapped text boxes (box width, line spacing, alignment) in Draw properties + contextual bar; wraps in SVG export via shared wrapText.
- Sheets images: drag to move with magenta smart guides (snap to margins/centre/other images), non-destructive crop (L/T/R/B %), frame shapes (rect/circle/arch), opacity + blend mode, one-click white knockout (canvas alpha, stored on device).
- Sheets templates: Concept Sheet, Site Analysis Grid, Orthographic Sheet, Portfolio Spread (2 pages) — pre-placed placeholder frames + typography hierarchy, per-sheet shape filters preset.
- Draw UX: on-canvas 8-point transform bounding box (corner/edge scale, rotate handle, Shift=aspect/45°, Alt=from centre), contextual properties bar for the selection, Space+drag pan, Alt+drag duplicate, two-finger tap undo, CAD prompt line.
- Tests: 78 pass (wrap/gradient/guides/marquee/fillet).

## 2.6.0 — AutoCAD DXF bridge + Sheets image transform handles
- DXF export (Draw panel + header Export menu): ASCII DXF in mm with LINE, LWPOLYLINE (rects/polygons/paths), CIRCLE, ARC, ELLIPSE, TEXT and dimension/leader geometry; Y flipped to DXF Y-up; layer names preserved. Round-trip tested through the app's own DXF importer.
- Sheets placed images: on-canvas transform handles — 8 resize handles (corner/edge, Shift aspect-locks) + rotate handle (Shift snaps 45°) around the selected photo, on top of existing drag-move with magenta smart guides, opacity/blend/crop/frame/white-knockout contextual bar.
- Fixed template placeholder coordinates to page-mm space (were off-sheet at y=800) and hardened pointer capture (selection set before capture, try/catch).
- crates/* domain libraries now real tested Rust (image-processing, sketch-tracer, orthographic-engine, pdf-preflight); geometry-kernel WASM gained denoise (34.4 KB). README limitations rewritten to current truth.
- Tests: 80 pass (npm) + 10 cargo tests.

## 2.7.0 — Class presets, Will-It-Fit simulator, orthographic tutor, site auto-dimension
- Shareable class preset: Campus "30-second title block" (college/department/subject code/roll no/sheet no/projection, saved locally) + Share Class Preset link (?preset= base64url JSON: sheet size, margins, scale, title-block fields) — opening the link pre-fills any student's app (pending preset applied on project load, URL cleaned).
- Neutral presets shipped: "Indian University Standard (First-Angle, ISO A1/A2)" and "Portfolio / Concept Board (Borderless)" — generic, unverified-labelled, no college names hardcoded anywhere.
- Utilities "Will it fit?" simulator: real drawing W×H (m) × views × sheet → per-scale paper sizes, green BEST FIT (largest fitting standard scale), overflow warnings vs border+title block.
- Orthographic Lab construction slider (Steps 1–5): bounding box → front → top → 45° miter side transfer → hidden dashed lines, with step explanations; scrubbing reveals/hides each stage.
- Trace 1-tap site measure: after 1-line calibration, auto-dimensions every traced room (longest wall in m + floor area m²/ft²-labelled text) using calibration factor (fallbacks to drawing scale, labelled).
- DXF export already shipped in 2.6.0 (AutoCAD bridge) — unchanged.
- Tests: 84 pass.

## 2.8.0 — Pan-India 3-tier rules engine + live audit trails + tamper-evident stamp
- Tier 1 National Baseline (NBC 2016 reference values: riser ≤190, tread ≥250, ramp 1:12, BIS SP 46/ISO drafting refs, URDPFI note) as fallback defaults.
- Tier 2 State presets (one-click): Tamil Nadu TNCDBR 2019, Maharashtra UDCPR, Delhi MPD/UBBL, Karnataka, Kerala KMBR/KPBR, Custom blank — indicative values clearly labelled "verify against official byelaw"; source+version stored per preset.
- Tier 3 Edit & Lock overrides: every parameter (max FSI, ground coverage, front/rear/side setbacks, OSR %, riser/tread limits, ramp) editable ✎ inline; editing marks the profile Custom Edited; save named custom rulesets locally, export/import JSON to share with class/office.
- Live Audit Trail drawers (🧮 Show Math) on FSI, Staircase and Ramp: step-by-step arithmetic, rule applied with source, PASS/FAIL remaining margin — no black-box numbers.
- Sheets: "Insert Compliance Audit Block" stamps a vector Area Statement & Compliance Audit table (plot, setbacks, coverage, FSI, stair/ramp checks, timestamp, override flag) using the latest Utilities audit summary.
- Tamper-evident stamp: Ruleset name (Unmodified/Custom Edited) + 6-char audit hash (sensitive low-bits djb2 over summary+ruleset) — any edited value changes the hash.
- Tests: 89 pass (rules math: FSI 480/300=1.60 FAIL vs 1.50, setback footprint, tier fallback, hash sensitivity).

## 2.9.0 — Landing page rebuilt to the Night-Before-Crit brief
- Hero: "From Hand Sketch to Print-Ready Architectural Sheets — Free & Offline." with exact subheadline, primary CTA "Open Studio (No Sign-Up)", secondary "Try Sample A1 Sheet" (loads demo project straight into Sheets — no blank screen), install CTA, and a 3-step visual (tilted phone photo → clean vectors + scale → print-ready A1 title-block sheet).
- Trust strip: Works 100% Offline · Runs on 2 GB RAM Phones · 100% Private (Zero Cloud Uploads) · Any-College Ready (preset link).
- "Night-Before-Crit Problem Solver": the 4 workflow cards with studio copy (Perspective Sketch Scanner, 2D CAD & Orthographic Lab, A0–A4 Presentation & Tiled Printing, Pan-India Standards & Site Calculators).
- Interactive Before/After slider (drag handle, keyboard arrows, range input): messy notebook sketch → straightened, dimensioned clean drawing with title block.
- Who It's For: Architecture Students (1st–5th Year) / Interns & Architects columns, with the About, Install, FAQ and ownership footer retained below.
- Tests: 89 pass.

## 3.0.0 — Drafting Paper & Ink design system + thumb-zone mobile UX + samples & loupe
- Palette: warm tracing-paper light theme (#F7F6F2 canvas, #18181B ink, vermilion #D94E1F accent) and Night Studio dark (#121316/#1C1E24, #FF6B35) — selectable in Settings, light default. Figma-style floating sidebar card on desktop, slim 44px header.
- Typography: serif display headings, sans UI, monospace tabular numbers for dimensions/coords/scales/status.
- Mobile thumb-zone: studio-switcher bottom bar (Trace|Draw|Ortho|Sheets|Tools), horizontally-scrollable tool dock, floating contextual pill (weight/layer/duplicate/delete) above the dock when a shape is tapped, project scale badge in header.
- Samples on Home: 1st-Year Orthographic Block, Traced Floor Plan (calibrated), A2 Jury Presentation Board — one tap loads each.
- Magnifier loupe: 132px zoom lens follows touch drags of Draw nodes/transforms and Trace perspective corners (60px+ above thumb).
- Draw: floating Undo/Redo pill (top-left canvas), true-scale scale bar (0–1m–2m segments at current zoom), visual line-weight preview buttons (Proj/Vis/Cut bars) + weight bars in properties/layers, keyboard tool shortcuts (L/R/C/O/T/D/H/M/V/X/P), CAD command prompt incl. JOIN/ERASER/FILL states, beginner quick bar (always in Easy mode).
- Sheets: gray-desk true sheet preview with drop shadow + red margin hairlines & cyan centre guides (non-printing).
- Draw empty state: drafting illustration with Scan Hand Sketch / Start Blank Plan (1:100) / Open Sample Jury Sheet cards.
- Tests: 90 pass.

## 3.1.0 — Progressive disclosure: 5-button primary strip, drawers, hierarchy, breadcrumb header
- Draw decluttered: primary strip shows only Select / Line / Rectangle / Pencil / More tools / Properties. All other tools, layer/weight/scale/snap/numeric controls live in the More drawer; Snap/Properties/Layers/Outliner live in a collapsible inspector (auto-opens on selection, ✕ to close, bottom-sheet on mobile).
- Contextual properties bar appears only with a selection (already present) — object properties are fully hidden when nothing is selected.
- Direct manipulation first: double-tap/double-click a text shape in Draw to edit it (inspector opens, textarea focuses); numbers are fine-tuning inside the inspector, never the primary move/resize path (drag, handles, pinch already shipped).
- Visual hierarchy (3-level rule): warm paper canvas (#F7F6F2 / night #121316), white floating toolbars with soft shadow + 12–16px padding, and exactly one solid primary action per screen (Export ▾, Sheets Export PDF, Trace Generate, Landing Open) — every other button is ghost/outline.
- Touch: touch-action:none on drafting surfaces (canvas + sheet preview), button press feedback scale(0.95) at 100ms.
- Persistent minimal header: [Project Name] › [Studio] + Saved ✓ autosave chip (monospace); mobile bottom bar remains the 5-tab studio switcher with 1-word labels.
- Tests: 90 pass.

## 3.2.0 — Stabilization: strict TS audit, WASM parity, workers, schema recovery, Playwright E2E
- TypeScript strict audit: `strict` + `noUncheckedIndexedAccess` enabled in tsconfig.json (app code) — `tsc --noEmit` clean (749 initial findings resolved via bounded-index assertions + targeted guards; runtime behaviour unchanged, verified by the full suite).
- WASM↔TS parity suite (tests/wasmParity.test.ts, 11 tests): identical inputs through compiled geometry.wasm and TS fallbacks — simplify (empty/degenerate/collinear/zigzag/noisy), area, length exact-subset equality; Sauvola ink agreement ≥98% on noisy patterns; thinning centreline agreement.
- Compute off the main thread: new compute.worker.ts handles fflate ZIP compression and WASM simplify/Sauvola/Bradley/enhance/thin/denoise via Transferable ArrayBuffers (Draw simplify tries worker first); Trace worker now instantiates WASM internally for clean/thin with TS fallback. .arch export compresses in the worker.
- Schema versioning & recovery: projects carry schemaVersion (current 2); migrateProject() upgrades old IndexedDB/localStorage/.arch records on load (defaults for missing layers/pages/fields, corrupt records stashed to a recovery backup instead of dropped); Settings → "Safe Mode — Recover Raw JSON/.arch" recovers any exported file as a new copy.
- Error Boundary now offers "Copy Error + Project State" (stack, view, project, UA) for precise bug reports; no Sentry (privacy: nothing leaves the device).
- PDF import renders at up to ~300 DPI in Full mode (Light mode caps for 2 GB phones).
- Playwright E2E (e2e/core.spec.ts, `npm run e2e`): Create Project → Draw Line → Export .arch download; Trace demo sketch → Clean → vectors; Offline reload via service worker — 3/3 passing in headless Chromium.
- Tests: 89 unit/render/parity + 3 E2E.

## 3.3.1 — Bug-fix & ergonomics sweep (CamScanner-style Trace, touch precision)
- Trace: paper corners auto-detected on load (Harris, drag to fine-tune); scan modes (B/W document, grayscale, colour photo) generating send-to-Sheet scans; 5-stage progress stepper (Photograph→Correct→Clean→Trace→Calibrate→Verify); stitching photo guidance.
- Touch: 2-finger rule — entering pinch cancels any in-progress draft (no accidental dots); freehand/pencil commits require ≥40ms + real movement; magnifier loupe now also follows endpoint drafting; snap-lock haptic (vibrate 10ms) on lock change.
- Text hit-testing sized from actual text length/line count (long labels selectable); traced auto-dimension text sized to sheet-mm (was oversized).
- Double-click fit only on empty canvas (no zoom jumps when double-clicking shapes).
- Preflight in plain English with 1-click fixes: Add my name (Campus), Add north arrow, Thicken thin lines.
- Live QA sweep: zero new console errors across Draw (More/Properties), Ortho construction steps, Sheets audit insert, Utilities audit toggles, Jury presentation.
- Tests: 90 pass.

## 3.4.0 — Progressive disclosure, thumb-zone mobile, CAD prompts, loupe & haptics
- Draw decluttered: primary strip (Select/Line/Rectangle/Pencil/More/Properties) with grouped flyout slots (Select, Draw, Shapes, Annotate, Modify) showing labels + shortcut keys; full tool/settings drawer behind More; inspector (Snap/Properties/Layers/Outliner/SVG-DXF) hidden until toggled or a selection auto-opens it; Snap/Outliner/SVG panels are collapsible <details> (Snap open only with nothing selected).
- Touch: 2-finger rule (pinch entry cancels in-progress drafts; freehand/pencil commits need ≥40ms + movement), loupe follows endpoint drafting too, snap-lock haptic (vibrate 10ms) on lock changes, double-click empty canvas = Fit (no longer hijacks shape double-clicks).
- Direct manipulation: double-click a text shape to edit (inspector opens, textarea focused); numbers remain fine-tuning inside the inspector.
- Hierarchy: warm-paper canvas, white floating toolbars with soft shadow, one solid primary action per screen (Export ▾ / Export PDF / Generate / Open Studio), all other buttons ghost.
- Sheets rebuilt: page-chip tabs, gray desk with paper shadow, correct % margin guides + centre lines, reserved title-block strip (no more overlap), single sticky inspector (Preflight with plain-English 1-click fixes → Placed Images → Sheet Settings → Templates & Audit), audit block anchored to drawing bbox.
- Header: persistent breadcrumb [Project] › [Studio] + Saved ✓ chip; mobile bottom dock uses 1-word studio tabs.
- Tests: 102 pass (incl. WASM parity + render).

## 3.5.0 — CamScanner-style Trace workspace + touch precision fixes
- Trace redesigned as a capture workspace: sticky perspective stage (desktop) / compact sticky stage (mobile), floating glass capture pill (Retake · ✨ Auto Scan · Auto corners), photo-quality chip overlaid on the canvas, clickable 6-stage stepper (Photograph→Correct→Clean→Trace→Calibrate→Verify) scrolling to each panel.
- One-tap Auto Scan: auto-detects corners (Harris) → cleans → traces, with stale-closure fix (binary ref) verified live (demo sketch: 10→20 shapes).
- Scan modes: Document B/W, Grayscale, Colour photo — with Before/After wipe slider in Step 3 and "Send scan to Sheet" placing the scan as a framed placed image.
- Touch: 2-finger pinch entry cancels in-progress drafts (no accidental dots); pencil/freehand commits require ≥40ms + real movement; loupe also follows endpoint drafting; snap-lock haptics (vibrate 10ms) on lock changes.
- Fixes: double-click Fit only on empty canvas (no zoom hijack when double-clicking shapes); text hit-area sized from text length/lines; traced auto-dimension text sized to sheet-mm.
- Live QA sweep across Draw/Ortho/Sheets/Utilities/Review interactions: zero console errors.
- Tests: 90 pass.

## 3.6.0 — Block Library + Wall tool + Angular dimension
- Block Library (Draw ▦ Blocks / inspector panel): single & double door swings, window, U/L stairs with UP arrows, WC, basin, tree, person — inserted at the snapped cursor as grouped shapes on their proper layers (doors/windows/furniture/text), ghost preview while placing, repeat placement until Esc/Cancel. Verified live: door inserted (3 grouped shapes), zero console errors.
- Wall tool: 2 clicks → double-line wall polygon with real thickness (100 internal / 115 / 200 external / 230 / 300 mm selector in the context bar), concrete-hatch poché on the Walls layer, typed-distance entry supported. Verified live (hatched wall committed).
- Angular dimension: 3 clicks (vertex → edge 1 → edge 2) → arc + degree label on the Dimensions layer; live step prompt (1/3, 2/3, 3/3) and angle preview. Verified live: "Angle 90.9°" selected on a right-angle click test.
- New geometry helpers: wallPolygonPoints, angleDegAt (unit-tested: offsets, 90°/180°/45° cases, degenerate wall); angular SVG rendering for canvas/export/Sheets.
- Tests: 108 pass.
- Known limits: wall openings are punched by erasing a segment then inserting a door/window block (click-to-punch openings not yet built); block sizes are standard defaults — resize/rotate with selection handles.

## 3.7.0 — Autosave safety net, direct PDF, wall openings
- Autosave safety: every save keeps the previous version in a separate IndexedDB backup store before overwriting; if the primary record is missing/corrupt or older than its backup, a "Recovered autosave found" banner offers one-tap restore (dismiss remembers per-version). Save health is tracked across localStorage/IndexedDB/OPFS — the header chip only says Saved when at least one store succeeded; storage-full (>90% quota) and total save failure show actionable banners with Export .arch + Retry. pagehide flush saves the in-flight project when the tab closes.
- Direct PDF: Sheets primary button now generates a real PDF file (pdf-lib) at true page size with a 300-DPI composite (drawing inset by margins, title-block strip, placed images with crop/opacity/blend/rotation) — no print dialog, works on phones. Browser Print remains for fully-vector plotter output. Header Export ▾ PDF also direct. Verified live: 785 KB PDF, MediaBox exactly 420×297 mm (A3).
- Wall openings: tapping a Door/Double-Door/Window block ON a wall punches an opening (900/1500 mm) centred at the tap, splits the wall into pieces, and aligns the block to the wall direction (window centred on the wall). Verified live: toast + door placed in gap, shapes 26→30, zero console errors.
- Tests: 115 pass (wall centreline/opening geometry, title-block lines, sheet viewBox auto/true-scale, storage helpers).
- Honest trade-off: direct PDF is a 300-DPI raster embed (not vector) — labelled in the UI; use Print (browser) for vector lines.

## 3.8.0 — Canvas-first Draw, guided workflow, touch gestures
- Draw UX rebuilt around the canvas: full-height canvas (no more fixed 560px box), floating pill toolbar centred over the canvas (desktop) / thumb dock (mobile), slide-over Properties inspector on desktop and draggable half-screen bottom sheet on mobile (peek/half/full detents), More settings as an overlay panel/bottom sheet, beginner tools as a floating dock, undo/redo as a left-edge dock. Duplicate selection toolbar and hint paragraph removed (inspector + status bar carry it).
- Mobile navigation capped at 4 tabs (Home · Trace · Draw · Sheets) + More drawer with all other studios. Header/bottom dock auto-hide while a finger is drawing on the canvas and return on lift.
- Guided handoffs: "Send Vectors to Draw →" (Trace, enabled after tracing), "Place on Sheet →" (Draw canvas pill), "Export PDF / Print →" (Sheets tabs row, scrolls to preflight). New projects default to A3 landscape @ 1:100 mm; the New dialog leads with one-tap "New Sketch" and tucks naming under Advanced Setup.
- Touch: 2-finger tap = Undo, 3-finger tap = Redo (status-bar hint); snap crosshair renders exactly 45 px above the finger during touch drafting with live mm coordinates (restores the lost loupe); Snap ON / Angle lock / Light-mode pills in the status bar + Snap panel, angle-lock select highlights when active.
- Trust signals: header chip now reads "Saved locally • Just now/2m ago/…" (real timestamp, ticking), one-tap "Backup .arch" chip appears when the last export is >7 days old.
- Sheets preflight: every fix renamed "Fix automatically" and snap-to-standard (thin lines → exactly 0.13 mm); new auto-fixes for tiny labels (→2 mm), missing institution, overlapping shapes (→ Draw), low-DPI placed images (→ placed list). Anchors added for scroll-to.
- Tests: 117 unit/render + 3/3 Playwright E2E (spec updated to the New Sketch flow).
- Verified live: floating strip + Snap badge + Next pill, auto-hide class on canvas touch, line/wall draw, crosshair centre exactly 45px above touch point, 2-finger undo / 3-finger redo shape counts, 4-tab bar + More drawer, Trace/Sheets pills, New Sketch A3@1:100 creation (cleaned up after).

## 3.9.0 — Ortho Exam Mode, Sheets distribute/nudge, canvas summary
- Ortho Exam Mode: start a timed (5/10/15/30 min) 5-question exam mapped 1:1 to the construction-tutor steps. Answer per step (projection-aware: top-view placement flips first/third angle), check instantly with a +1/explain, slider locks until you finish, timer auto-finishes at zero. Result card shows score, rubric-band grade (O/A/B/C/D mirroring Jury), time used, per-question recap, Retake, and a printable result-slip download. Questions/grades are pure exported helpers (examQuestions/examGrade).
- Sheets: tick 3+ placed images to distribute their centres evenly (horizontal/vertical; distributeStarts pure helper), and arrow-key nudge for the selected image (1 mm, Shift = 10 mm; nudgeDelta helper) with an inspector hint.
- Draw accessibility: canvasSummary (pure helper) groups shapes into walls/closed shapes/dimensions/curves/lines/labels with correct singular/plural; rendered in a visually-hidden aria-live region (updates as you draw) plus a toggleable visible Summary bar in the status bar.
- Tests: 122 unit/render pass. Verified live: exam Q1/Q2 correct → 3/5 (60%, C) result + 1110-byte result slip downloaded, slider disabled in exam, 10:00 timer; distribute centres 50/200/350 exactly even; nudge +1mm/+10mm on selected image (test images removed after); summary "131 shapes — 4 walls, 16 closed shapes, 1 dimension, 101 lines, 9 labels" in both live region and visible bar. Zero console errors.

## 3.10.0 — Batch scan queue + QR preset sharing
- Trace batch queue: add up to 12 photos, press Process once — each page runs the Auto Scan pipeline (auto corners → clean → trace) via an imgRef-safe warp, lands as "Trace p1/p2… line/poché N" shapes, with per-item pending/running/done(n shapes)/failed chips, Cancel (stops after current page), Clear finished, and per-item remove. Remove trace batch now deletes all pages' shapes (generated ids accumulate across the queue). Also fixed a latent hang: the clean-cancel path now resolves false instead of leaving the promise pending.
- Campus QR preset: "Share Class Preset link" now also generates a 560px QR of the ?preset= URL (lazy qrcode) beside the link, with a printable QR card download ("Scan to load class settings" + preset summary). Clipboard write is awaited/catch-guarded (no unhandled rejection).
- Tests: 124 unit/render pass (traceShapeName legacy/batch naming, preset QR payload generates a real PNG). Verified live: 2 sketch files fed through the real file input → p1 15 shapes + p2 13 shapes named Trace p1/p2 in storage, Remove batch cleared both (0 remaining); QR rendered + card downloaded (21,940 bytes). Zero console errors after the clipboard fix.

## 4.0.0 — Studio-grade refactor: calm drafting workspace + Chrome/memory hardening
Executed in four verified pushes. No cloud dependencies added; strict TS and all suites green (127 unit/render · 3/3 Playwright, locator updated for the new dock).

**Part 2 — PWA/memory fixes**
- Storage durability: `navigator.storage.persist()` requested on first save (incl. project creation); saves now write localStorage synchronously first; new `flushProjectNow` runs inside Trace's camera-capture click (main button + floating Retake) so an Android camera-intent tab kill can't lose work; `.arch` already carries schemaVersion + forward migration on load.
- Low-RAM image decode: `downscaleImageFile` uses `createImageBitmap(..., {resizeWidth})` when `deviceMemory ≤ 4`, falling back to the existing `<img>` path. Worker traffic already transferable-based (clean/trace/compute/zip); contours/lines replies are structured-clone by necessity (nested point arrays).
- WASM: audited — every JS call site alloc/dealloc pairs correctly, so linear memory is bounded by peak working set, not call count; no allocator rebuild was needed (parity-tested binary unchanged).
- Gestures locked: `overscroll-behavior:none` + `touch-action:none` on the canvas (no pull-to-refresh/back-swipe); 1-finger draw/select with 45px offset crosshair, 2-finger pan/pinch (draft-cancel), 2-tap undo / 3-tap redo, PC shortcuts (L/W/R/D, Esc, Ctrl+Z, Space+drag pan) with flyout key hints.
- SW integrity: WASM already precached (`**/*.wasm` glob); lazy-chunk failures now hit a dedicated "new version ready — reload" boundary instead of a generic crash.

**True-vector Direct PDF** — Sheets/App direct exports now draw real pdf-lib vectors (drawSvgPath with dash arrays, native circle/ellipse, Helvetica text for labels/dimensions/angulars, title-block strip + logo, embedded photos rasterised only). Exact page MediaBox verified in tests (A3 = 420×297mm, loadable, <300 KB for a 5-shape sheet vs multi-MB rasters). The previous 300-DPI canvas composite remains as automatic fallback. Honest approximations in vector mode: hatch patterns fill as light poché tone, gradients fill with their first stop, dimension labels are horizontal, shadows are skipped, tile-printing (existing, 10mm overlap + cut guides) remains the hostel-printer path.

**Hybrid canvas+SVG renderer** — past 600 visible shapes, static ink rasterises once to a cached `<canvas>` (transform-reused during pan/zoom within ±25% scale, re-rasterised when coverage/key changes); only selected shapes, drafts, ghost blocks and snap markers stay in the SVG overlay. Verified: 781-shape project → canvas 1014×661, **8 SVG nodes**, ink sampled across the full drawing, zero errors.

**Part 1 — UI/UX overhaul (within the existing routes; studios were not merged into one screen)**
- Draft/Sheet segmented mode toggle (Draw ⇄ Sheets) + 2D/3D toggle in Orthographic (WebGL massing); sidebar gains a **Studio Kit** group (Learn/Campus/Portfolio/Review/Utilities/Settings), mobile bar capped at **Home · Studio · 3D Check · Kit** with the Kit drawer.
- Vocabulary: Layers → **Butter Paper** (eye toggles + translucency sliders already per-layer) with a **butter-paper underlay** toggle rendering the active sheet photo at 35% under your ink in Draw; stroke weights → **Rapidograph nib presets** (0.13/0.25/0.35/0.50/0.70 with true-thickness previews + full select retained).
- Dock regrouped to 5 slots: Select/Edit (+modify actions) · Wall & Openings (wall + door/window punch blocks) · Pen & Shapes · Entourage & Poché (hatch/fill presets: solid poché, 45° hatch, pale wash; stair/WC/basin/tree/person stamps; north-arrow stamp) · Dimension/Text.
- Chrome auto-fades (header, dock, toolbars, undo dock, next-step pill) to opacity 0 while a pointer is down on the canvas, restoring on release.
- **4 studio moods** in Settings: Cartridge & Ink (warm paper #F6F3EB, vermilion #D94E34), Yellow Butter Paper, 2 AM Hostel Dark (matte #121212), Classic Blueprint (Prussian #0F2A4A). Hairline pass: 6px radii, flat 1px borders. Note: moods restyle chrome/paper — existing shapes keep their ink colours.
- Verified live: 5-slot dock + Wall flyout, Butter Paper header + nib presets + underlay toggle, Sheets Draft→Draw handoff, Ortho 2D/3D → WebGL, Blueprint theme screenshot, sidebar Studio Kit grouping, mobile nav labels. Test residue from verification (synthetic shapes/images) was removed through the app's own delete paths.

## 4.1.0 — Simplification pass (full-app UI/UX audit)
Audited every screen programmatically (visible-button counts, overflow, clipped text, page heights) and by eye. Findings + fixes:
- **Global chrome dedup (every screen):** header Undo/Redo/Save trio removed (sidebar/dock/keyboard remain), Command-palette duplicate button in sidebar removed, mode/online chips removed — header is now breadcrumb · Saved · scale · Backup (when due) · Export · ⌘K (8 buttons → 3). Sidebar bottom Undo/Redo row removed. Install banner now shows only on Home.
- **Beginner-first:** fresh installs default to Easy mode; on mobile the 5-slot strip auto-hides in beginner mode leaving only the big-tool dock (trimmed to 10 core tools, single scrollable row). Slot names plain-English (Draw, Blocks).
- **Draw calm-down:** the "More" sheet is gone — its unique controls (angle lock, scale, pen/fill colour, line pattern, numeric entry) live in Canvas settings inside Properties; favourites moved into the inspector. Flyouts no longer snap-shut on mouse-leave (outside tap closes). Inspector: Duplicate/Copy/Delete always visible, everything else behind a collapsed "More actions" (advanced mode opens it); Block Library is collapsible; Butter Paper blend/reorder controls are advanced-only. Status bar is single-line (verbose Real/Paper/Layer stats hidden ≤1400px, badge pills removed, snap state still reads inline when snapped).
- **Long pages tamed:** Sheets inspector self-scrolls on desktop (page 2130px → 1070px), Utilities calculators 1–12 sit behind one closed section (4290px → 2120px; state preserved), Campus template gallery collapsible (4820px → 4130px), Home studio grid behind "Browse all studios" (2921px → 2190px), Trace stitch/sheet-size options collapsed, Ortho duplicate 3D→2D button removed and Manual dimension check collapsed. Sidebar labels wrap instead of clipping.
- **Bugs fixed by the audit/E2E:** (1) auto-fade-on-draw was eating clicks on overlay buttons themselves (capture-phase class + pointer-events:none mid-click) — now only SVG-originated pointerdowns fade chrome; (2) hybrid raster could settle at the pre-fit view after auto-fit — now re-rasterises when the settled view differs; (3) beginner dock wrapping to two rows ate canvas clicks in E2E — dock trimmed to one row.
- Tests: 127 unit/render · 3/3 Playwright (real-mouse flows incl. flyout picking). Note: this session's browser screenshots were unavailable (desktop window not visible), so verification used DOM/layout metrics + E2E; the in-app browser tab shows the result live.
