# ARQORA Rust crates

| Crate | Role | Status |
|---|---|---|
| `geometry-kernel` | **Shipped WebAssembly kernel** loaded by the app (`public/wasm/geometry.wasm`, 34 KB). Exports C ABI over linear memory: `simplify`, `polygon_area`, `path_length`, `sauvola`, `bradley`, `enhance`, `thin`, `denoise`, `alloc`/`dealloc`. Rebuild: `scripts/build-wasm.sh`. Every export Node-verified against the built `.wasm`. | ✅ Compiled & in use (TS fallbacks retained) |
| `image-processing` | Native mirrors of threshold/denoise kernels with a safe Rust API | ✅ 2 cargo tests pass |
| `sketch-tracer` | Chaikin smoothing, Douglas–Peucker, join-at-endpoints | ✅ 3 cargo tests pass |
| `orthographic-engine` | Box projection (6 directions), section cutting, occlusion | ✅ 2 cargo tests pass |
| `pdf-preflight` | Sheet checks: page size, margins, line weights, effective DPI | ✅ 3 cargo tests pass |

Run native tests: `cargo test --manifest-path crates/<name>/Cargo.toml`
Rebuild the shipped WASM: `./scripts/build-wasm.sh` (needs `rustup target add wasm32-unknown-unknown`)
