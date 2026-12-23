/// <reference lib="webworker" />
import { thin, skeletonToPolylines, sauvola, bradley, enhanceGray, marchingContours, denoise } from '../core/geometry/imageTrace';
import type { Vec } from '../core/model/types';

/** Off-main-thread image work for Trace (keeps UI smooth on 2 GB phones).
 *  Messages:
 *   {type:'centerline', bin, w,h, sw,sh, eps} -> {lines: Vec[][]}
 *   {type:'filled', bin, w,h} -> {contours: [number,number][][]}
 *   {type:'clean', gray, w,h, method, threshold} -> {bin: ArrayBuffer} (enhance+threshold+denoise)
 *  Legacy centreline messages (no `type`) still accepted. */
self.onmessage = (e: MessageEvent) => {
  const wkr = self as unknown as Worker;
  try {
    const m = e.data as any;
    if (m.type === 'clean') {
      const gray = new Uint8ClampedArray(m.gray);
      const enhanced = enhanceGray(gray, m.w, m.h, 1.35, 0);
      let bin: Uint8ClampedArray;
      if (m.method === 'bradley') bin = bradley(enhanced, m.w, m.h, 0.18);
      else if (m.method === 'manual') { bin = new Uint8ClampedArray(m.w * m.h); for (let i = 0; i < bin.length; i++) bin[i] = enhanced[i] < (m.threshold ?? 180) ? 0 : 255; }
      else bin = sauvola(enhanced, m.w, m.h, 0.22, 31);
      bin = denoise(bin, m.w, m.h, 5);
      const out = new Uint8ClampedArray(bin).buffer;
      wkr.postMessage({ bin: out }, [out]);
      return;
    }
    if (m.type === 'filled') {
      const data = new Uint8ClampedArray(m.bin);
      const contours = marchingContours(data, m.w, m.h);
      wkr.postMessage({ contours });
      return;
    }
    // centerline (default)
    const { bin, w, h, sw, sh, eps } = m;
    const data = new Uint8ClampedArray(bin);
    const pxPerMmX = w / sw, pxPerMmY = h / sh;
    const toMm = (p: Vec): Vec => ({ x: p.x / pxPerMmX, y: p.y / pxPerMmY });
    const skel = thin(data, w, h);
    const lines = skeletonToPolylines(skel, w, h, toMm, eps);
    wkr.postMessage({ lines });
  } catch (err) {
    wkr.postMessage({ error: String(err) });
  }
};
export {};
