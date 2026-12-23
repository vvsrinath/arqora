# Benchmarks (measured)

Measured 2026-12-23 on the development machine (desktop-class CPU, Node 20, release WASM build) using stress-pattern inputs — not a phone. Expect phones to be several times slower; Light mode (≤1024 px images) exists for that reason. Bundle sizes: see PERFORMANCE.md.

| Operation | Input | Time (desktop) | Notes |
|---|---|---:|---|
| WASM simplify (Douglas–Peucker) | 20,000-point polyline | 61.7 ms | → 4,436 kept points (44,360 bytes f32) |
| WASM Sauvola threshold | 1600×1200 synthetic pattern | 270.1 ms | 872,001 ink px of 1,920,000 |
| WASM Zhang–Suen thinning | same 1600×1200 binary | 390.8 ms | Dense noise pattern → 727,084 skeleton px (worst-case density) |
| WASM polygon area / path length | square / 3-segment path | <1 ms | Verified exact in tests |

Real traced drawings (sparse line art on white) thin far faster than the dense-noise stress pattern because most pixels are background skipped after early iterations converge locally. Trace centreline work runs in a Web Worker (with WASM/TS fallbacks) so the UI stays responsive regardless; Clean/Filled also run in the Worker.

Re-measure on target devices with a realistic A3 hand drawing before quoting any speed claim (spec §21).
