/// <reference lib="webworker" />
import { zipSync } from 'fflate';

/** Dedicated compute worker: ZIP compression + WASM geometry/image kernels off the main thread.
 *  All heavy buffers arrive/leave as Transferables (zero-copy). */
let wasmP: Promise<any | null> | null = null;
function loadWasm(): Promise<any | null> {
  if (!wasmP) {
    wasmP = (async () => {
      try {
        const res = await fetch('/wasm/geometry.wasm');
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const { instance } = await WebAssembly.instantiate(buf, {});
        return instance.exports;
      } catch { return null; }
    })();
  }
  return wasmP;
}
function unpack(ex: any, packed: bigint): Uint8Array {
  const ptr = Number(BigInt.asUintN(32, packed));
  const len = Number(BigInt.asUintN(32, packed >> 32n));
  if (!ptr || !len) return new Uint8Array(0);
  const out = new Uint8Array(ex.memory.buffer.slice(ptr, ptr + len));
  ex.dealloc(ptr, len);
  return out;
}
function withBuf(ex: any, bytes: Uint8Array, fn: (ptr: number) => bigint): Uint8Array {
  const ptr = ex.alloc(bytes.length);
  new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
  try { return unpack(ex, fn(ptr)); } finally { ex.dealloc(ptr, bytes.length); }
}

self.onmessage = async (e: MessageEvent) => {
  const wkr = self as unknown as Worker;
  const m = e.data as any;
  try {
    if (m.type === 'zip') {
      const files: Record<string, Uint8Array> = {};
      for (const en of m.entries as { name: string; buf: ArrayBuffer }[]) files[en.name] = new Uint8Array(en.buf);
      const zipped = zipSync(files, { level: 0 });
      const out = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
      wkr.postMessage({ zip: out }, [out]);
      return;
    }
    const ex = await loadWasm();
    if (!ex) { wkr.postMessage({ error: 'wasm unavailable' }); return; }
    if (m.type === 'simplify') {
      const input = new Uint8Array(m.buf);
      const out = withBuf(ex, input, (ptr: number) => ex.simplify(ptr, input.length, m.eps));
      const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      wkr.postMessage({ buf }, [buf]);
      return;
    }
    if (['sauvola', 'bradley', 'enhance', 'thin', 'denoise'].includes(m.type)) {
      const input = new Uint8Array(m.buf);
      let out: Uint8Array;
      if (m.type === 'sauvola') out = withBuf(ex, input, (ptr: number) => ex.sauvola(ptr, input.length, m.w, m.h, m.k ?? 0.22, m.window ?? 31));
      else if (m.type === 'bradley') out = withBuf(ex, input, (ptr: number) => ex.bradley(ptr, input.length, m.w, m.h, m.t ?? 0.18));
      else if (m.type === 'enhance') out = withBuf(ex, input, (ptr: number) => ex.enhance(ptr, input.length, m.w, m.h, m.contrast ?? 1.35, m.brightness ?? 0));
      else if (m.type === 'thin') out = withBuf(ex, input, (ptr: number) => ex.thin(ptr, input.length, m.w, m.h));
      else out = withBuf(ex, input, (ptr: number) => ex.denoise(ptr, input.length, m.w, m.h, m.minComponent ?? 5));
      const buf = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
      wkr.postMessage({ buf }, [buf]);
      return;
    }
    wkr.postMessage({ error: 'unknown job' });
  } catch (err) {
    wkr.postMessage({ error: String(err) });
  }
};
export {};
