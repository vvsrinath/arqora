#!/usr/bin/env bash
# Build the ARQORA geometry kernel (Rust -> WASM) into public/wasm/.
# Requires: rustup target add wasm32-unknown-unknown
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --release --target wasm32-unknown-unknown --manifest-path crates/geometry-kernel/Cargo.toml
mkdir -p public/wasm
cp crates/geometry-kernel/target/wasm32-unknown-unknown/release/geometry_kernel.wasm public/wasm/geometry.wasm
echo "Wrote public/wasm/geometry.wasm ($(stat -c%s public/wasm/geometry.wasm) bytes)"
