# Performance record (measured, ARQORA 1.0.1 build)

Measured from `dist/` after `npm run build` (raw / gzip):

| Piece | Raw | Gzip | When loaded |
|---|---:|---:|---|
| App shell (`index-*.js`) | 188.7 KB | 62.5 KB | First load only |
| CSS | 8.2 KB | 2.4 KB | First load |
| Each studio chunk (Vector/Trace/Ortho/Sheets/Campus/Learn/Utilities/Review) | 5–28 KB | 2–10 KB | Only when its tab is opened |
| Rust/WASM kernel | 32.1 KB | 12.9 KB | Precached; used by Trace/Draw kernels |
| Trace worker | 2.2 KB | 1.1 KB | Centreline tracing |
| polygon-clipping | 25.9 KB | 8.2 KB | Only on a Boolean click |
| WebGL 3D viewer | 3.7 KB | 1.9 KB | Only on the 3D tab |
| pdf.js + worker | 442.7 + 1215.1 KB | 131 + 359 KB | **Only when a PDF is opened**; excluded from precache, runtime-cached after |

- **PWA precache: 24 entries, 393.6 KiB** — first online visit downloads the shell + WASM; everything else streams in on demand and is then cached for offline use.
- **2 GB phone path (Light mode):** images downscaled to ≤1024 px on import, undo ≤20, traced shapes ≤250/run, worker tracing, live-drag (no per-frame deep clone). Auto-detected via `deviceMemory`/`hardwareConcurrency`/Data-Saver; manual override in Settings.
- **No server compute:** Cloudflare Pages serves these static files; all geometry/image/PDF work runs in the visitor's browser. (Verified: the only `fetch()` in `src/` loads the same-origin `/wasm/geometry.wasm` asset.)

Startup numbers are bundle measurements, not device benchmarks — test on your target phones with a realistic drawing (Trace a full A3 sheet, open Sheets, print) and record timings before quoting speeds.
