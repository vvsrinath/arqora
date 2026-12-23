# Architecture (Milestone 1)
- `src/core/model` — shared project/document model (shapes, layers, pages, ortho boxes, academic profiles, reviews).
- `src/core/geometry` — pure geometry (snap, hit-test, simplify, offset, homography), SVG serialise/parse, image kernels (Sauvola/Bradley/thinning/contours), ortho projection/validation. UI-free → unit-testable, portable to Rust/WASM (`crates/`).
- `src/core/storage/arch.ts` — .arch ZIP container (fflate), IndexedDB + localStorage, safe import (path traversal, size caps, script stripping on SVG import).
- `src/studios/*` — Trace, Orthographic, Vector, Sheets, Campus, Review, Utilities; lazy-load candidates for code-splitting (3D/PDF/trace are already separate modules).
- `src/app/App.tsx` — shell, navigation, themes/modes, undo/redo, autosave debounce, command palette.
Data flow: studios call `update(fn)` → deep-cloned project → undo stack push → debounced persist. Geometry never auto-changed without user action; validation only reports.
