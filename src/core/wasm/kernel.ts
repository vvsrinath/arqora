import type { Vec } from '../model/types';

/**
 * Rust/WASM geometry kernel loader (crates/geometry-kernel).
 * The .wasm is a static asset served from the same origin (Cloudflare Pages) —
 * all compute stays on the user's device. If loading fails (old browser,
 * file:// preview), callers fall back to the TypeScript implementations.
 */
interface KernelExports {
  memory: WebAssembly.Memory;
  alloc: (len: number) => number;
  dealloc: (ptr: number, len: number) => void;
  simplify: (ptr: number, len: number, eps: number) => bigint;
  polygon_area: (ptr: number, len: number) => bigint;
  path_length: (ptr: number, len: number) => bigint;
}
let instanceP: Promise<KernelExports | null> | null = null;

export function loadKernel(): Promise<KernelExports | null> {
  if (!instanceP) {
    instanceP = (async () => {
      try {
        if (typeof WebAssembly === 'undefined') return null;
        const res = await fetch('/wasm/geometry.wasm');
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const { instance } = await WebAssembly.instantiate(buf, {});
        return instance.exports as unknown as KernelExports;
      } catch { return null; }
    })();
  }
  return instanceP;
}
function writePts(ex: KernelExports, pts: Vec[]): { ptr: number; bytes: number } {
  const bytes = pts.length * 8;
  const ptr = ex.alloc(bytes);
  const view = new Float32Array(ex.memory.buffer, ptr, pts.length * 2);
  pts.forEach((p, i) => { view[i * 2] = p.x; view[i * 2 + 1] = p.y; });
  return { ptr, bytes };
}
function readPacked(ex: KernelExports, packed: bigint): Vec[] {
  const ptr = Number(BigInt.asUintN(32, packed));
  const len = Number(BigInt.asUintN(32, packed >> 32n));
  if (!ptr || !len) return [];
  const arr = new Float32Array(ex.memory.buffer.slice(ptr, ptr + len));
  ex.dealloc(ptr, len);
  const pts: Vec[] = [];
  for (let i = 0; i + 1 < arr.length; i += 2) pts.push({ x: arr[i], y: arr[i + 1] });
  return pts;
}
function readF64(bits: bigint): number {
  const b = new ArrayBuffer(8); new DataView(b).setBigUint64(0, bits, true);
  return new DataView(b).getFloat64(0, true);
}
/** Douglas–Peucker simplification in Rust/WASM. Returns null if unavailable (caller falls back to TS). */
export async function simplifyPointsWasm(pts: Vec[], eps: number): Promise<Vec[] | null> {
  const ex = await loadKernel(); if (!ex || pts.length < 3) return null;
  const inp = writePts(ex, pts);
  try { return readPacked(ex, ex.simplify(inp.ptr, inp.bytes, eps)); }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}
export async function measurePointsWasm(pts: Vec[], closed: boolean): Promise<{ area: number; length: number } | null> {
  const ex = await loadKernel(); if (!ex || pts.length < 2) return null;
  const inp = writePts(ex, pts);
  try {
    return {
      area: closed && pts.length >= 3 ? readF64(ex.polygon_area(inp.ptr, inp.bytes)) : 0,
      length: readF64(ex.path_length(inp.ptr, inp.bytes)),
    };
  } finally { ex.dealloc(inp.ptr, inp.bytes); }
}

function writeU8(ex: KernelExports, data: Uint8ClampedArray | Uint8Array): { ptr: number; bytes: number } {
  const bytes = data.length;
  const ptr = ex.alloc(bytes);
  new Uint8Array(ex.memory.buffer, ptr, bytes).set(data);
  return { ptr, bytes };
}
function readPackedU8(ex: KernelExports, packed: bigint): Uint8Array {
  const ptr = Number(BigInt.asUintN(32, packed));
  const len = Number(BigInt.asUintN(32, packed >> 32n));
  if (!ptr || !len) return new Uint8Array(0);
  const out = new Uint8Array(ex.memory.buffer.slice(ptr, ptr + len));
  ex.dealloc(ptr, len);
  return out;
}
interface KernelExportsImg extends KernelExports {
  sauvola: (ptr: number, len: number, w: number, h: number, k: number, window: number) => bigint;
  thin: (ptr: number, len: number, w: number, h: number) => bigint;
}
/** Sauvola thresholding in Rust/WASM. Null → TS fallback (`imageTrace.ts` sauvola). */
export async function sauvolaWasm(gray: Uint8ClampedArray, w: number, h: number, k = 0.22, window = 31): Promise<Uint8ClampedArray | null> {
  const ex = (await loadKernel()) as KernelExportsImg | null; if (!ex?.sauvola) return null;
  const inp = writeU8(ex, gray);
  try { const out = readPackedU8(ex, ex.sauvola(inp.ptr, inp.bytes, w, h, k, window)); return out.length === w * h ? new Uint8ClampedArray(out) : null; }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}
/** Zhang–Suen thinning in Rust/WASM. Input 0=ink/255=paper; output 1=skeleton. Null → TS fallback. */
export async function thinWasm(binary: Uint8ClampedArray, w: number, h: number): Promise<Uint8ClampedArray | null> {
  const ex = (await loadKernel()) as KernelExportsImg | null; if (!ex?.thin) return null;
  const inp = writeU8(ex, binary);
  try { const out = readPackedU8(ex, ex.thin(inp.ptr, inp.bytes, w, h)); return out.length === w * h ? new Uint8ClampedArray(out) : null; }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}

interface KernelExportsImg2 extends KernelExportsImg {
  bradley: (ptr: number, len: number, w: number, h: number, t: number) => bigint;
  enhance: (ptr: number, len: number, w: number, h: number, contrast: number, brightness: number) => bigint;
}
/** Bradley threshold in Rust/WASM. Null → TS fallback. */
export async function bradleyWasm(gray: Uint8ClampedArray, w: number, h: number, t = 0.18): Promise<Uint8ClampedArray | null> {
  const ex = (await loadKernel()) as KernelExportsImg2 | null; if (!ex?.bradley) return null;
  const inp = writeU8(ex, gray);
  try { const out = readPackedU8(ex, ex.bradley(inp.ptr, inp.bytes, w, h, t)); return out.length === w * h ? new Uint8ClampedArray(out) : null; }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}
/** Illumination correction + contrast in Rust/WASM. Null → TS fallback. */
export async function enhanceWasm(gray: Uint8ClampedArray, w: number, h: number, contrast = 1.35, brightness = 0): Promise<Uint8ClampedArray | null> {
  const ex = (await loadKernel()) as KernelExportsImg2 | null; if (!ex?.enhance) return null;
  const inp = writeU8(ex, gray);
  try { const out = readPackedU8(ex, ex.enhance(inp.ptr, inp.bytes, w, h, contrast, brightness)); return out.length === w * h ? new Uint8ClampedArray(out) : null; }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}

/** Ink-speck denoise in Rust/WASM. Null → TS fallback. */
export async function denoiseWasm(binary: Uint8ClampedArray, w: number, h: number, minComponent = 5): Promise<Uint8ClampedArray | null> {
  const ex = (await loadKernel()) as (KernelExportsImg2 & { denoise?: (ptr: number, len: number, w: number, h: number, min: number) => bigint }) | null;
  if (!ex?.denoise) return null;
  const inp = writeU8(ex, binary);
  try { const out = readPackedU8(ex, ex.denoise(inp.ptr, inp.bytes, w, h, minComponent)); return out.length === w * h ? new Uint8ClampedArray(out) : null; }
  finally { ex.dealloc(inp.ptr, inp.bytes); }
}
