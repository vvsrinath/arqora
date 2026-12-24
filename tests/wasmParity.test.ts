import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { douglasPeucker, polygonArea, perimeter } from '../src/core/geometry/utils';
import { sauvola, thin } from '../src/core/geometry/imageTrace';
import type { Vec } from '../src/core/model/types';

let ex: any;
beforeAll(async () => {
  const buf = readFileSync('public/wasm/geometry.wasm');
  const { instance } = await WebAssembly.instantiate(buf, {});
  ex = instance.exports;
});
function unpack(packed: bigint): Uint8Array {
  const ptr = Number(BigInt.asUintN(32, packed)); const len = Number(BigInt.asUintN(32, packed >> 32n));
  const out = new Uint8Array(ex.memory.buffer.slice(ptr, ptr + len)); ex.dealloc(ptr, Math.max(len, 1)); return out;
}
function callU8(fn: (...a: any[]) => bigint, input: Uint8Array, ...args: any[]): Uint8Array {
  const ptr = ex.alloc(input.length);
  new Uint8Array(ex.memory.buffer, ptr, input.length).set(input);
  try { return unpack(fn(ptr, input.length, ...args)); } finally { ex.dealloc(ptr, input.length); }
}
function wasmSimplify(pts: Vec[], eps: number): Vec[] {
  const f32 = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => { f32[i * 2] = p.x; f32[i * 2 + 1] = p.y; });
  const bytes = new Uint8Array(f32.buffer);
  const out = callU8(ex.simplify, bytes, eps);
  const view = new Float32Array(out.buffer, out.byteOffset, out.length / 4);
  const res: Vec[] = [];
  for (let i = 0; i + 1 < view.length; i += 2) res.push({ x: view[i]!, y: view[i + 1]! });
  return res;
}
function wasmMeasure(pts: Vec[], fn: (ptr: number, len: number) => bigint): number {
  const f32 = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => { f32[i * 2] = p.x; f32[i * 2 + 1] = p.y; });
  const bytes = new Uint8Array(f32.buffer);
  const ptr = ex.alloc(bytes.length);
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  const bits = fn(ptr, bytes.length); ex.dealloc(ptr, bytes.length);
  const b = new ArrayBuffer(8); new DataView(b).setBigUint64(0, bits, true);
  return new DataView(b).getFloat64(0, true);
}
const approxEq = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-6);

describe('WASM <-> TS parity (simplify / area / length)', () => {
  const cases: { name: string; pts: Vec[]; eps: number }[] = [
    { name: 'empty', pts: [], eps: 1 },
    { name: 'single point', pts: [{ x: 5, y: 5 }], eps: 1 },
    { name: 'two points', pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }], eps: 1 },
    { name: 'zero-length duplicates', pts: [{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }, { x: 9, y: 5 }, { x: 9, y: 5 }], eps: 0.5 },
    { name: 'collinear', pts: Array.from({ length: 50 }, (_, i) => ({ x: i * 10, y: 0 })), eps: 1 },
    { name: 'zigzag ints', pts: Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: i % 2 ? 30 : 0 })), eps: 5 },
    { name: 'noisy seeded ints', pts: Array.from({ length: 100 }, (_, i) => ({ x: i * 7, y: ((i * 37) % 23) })), eps: 3 },
  ];
  for (const c of cases) {
    it(`simplify parity: ${c.name}`, () => {
      const w = wasmSimplify(c.pts, c.eps);
      const t = douglasPeucker(c.pts, c.eps);
      expect(w.length).toBe(t.length);
      w.forEach((p, i) => { expect(p.x).toBeCloseTo(t[i]!.x, 4); expect(p.y).toBeCloseTo(t[i]!.y, 4); });
    });
  }
  it('area parity square + degenerate', () => {
    const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(approxEq(wasmMeasure(sq, ex.polygon_area), polygonArea(sq))).toBe(true);
    expect(wasmMeasure([{ x: 0, y: 0 }], ex.polygon_area)).toBe(0);
  });
  it('length parity vs perimeter', () => {
    const pts = [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 6, y: 4 }];
    expect(approxEq(wasmMeasure(pts, ex.path_length), perimeter(pts))).toBe(true);
    expect(wasmMeasure([], ex.path_length)).toBe(0);
  });
});
describe('WASM <-> TS parity (image kernels)', () => {
  it('sauvola: ink agreement >= 98% on noisy pattern', () => {
    const w = 32, h = 32, g = new Uint8ClampedArray(w * h);
    for (let i = 0; i < g.length; i++) g[i] = 90 + ((i * 37) % 140);
    for (let y = 12; y < 20; y++) for (let x = 6; x < 26; x++) g[y * w + x] = 30;
    const wasm = callU8(ex.sauvola, g, w, h, 0.22, 31);
    const ts = sauvola(new Uint8ClampedArray(g), w, h, 0.22, 31);
    let agree = 0;
    for (let i = 0; i < g.length; i++) if ((wasm[i] === 0) === (ts[i] === 0)) agree++;
    expect(agree / g.length).toBeGreaterThanOrEqual(0.98);
  });
  it('thin: bar collapses to centreline in both', () => {
    const w = 24, h = 24, b = new Uint8ClampedArray(w * h).fill(255);
    for (let y = 10; y < 14; y++) for (let x = 3; x < 21; x++) b[y * w + x] = 0;
    const wasm = callU8(ex.thin, b, w, h);
    const rowsW = new Set<number>(); let nW = 0;
    for (let i = 0; i < wasm.length; i++) if (wasm[i] === 1) { nW++; rowsW.add(Math.floor(i / w)); }
    const ts = thin(new Uint8ClampedArray(b), w, h);
    const rowsT = new Set<number>(); let nT = 0;
    for (let i = 0; i < ts.length; i++) if (ts[i] === 1) { nT++; rowsT.add(Math.floor(i / w)); }
    expect(nW).toBeGreaterThan(8); expect(nT).toBeGreaterThan(8);
    expect([...rowsW].every(r => r >= 11 && r <= 12)).toBe(true);
    expect([...rowsT].every(r => r >= 11 && r <= 12)).toBe(true);
  });
});
