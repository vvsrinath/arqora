export type PerfMode = 'auto' | 'light' | 'full';
export interface PerfSettings { mode: PerfMode; light: boolean; reason: string; maxImageDim: number; undoLimit: number; traceMaxShapes: number; }
export function detectLight(): { light: boolean; reason: string } {
  try {
    const nav = navigator as any;
    const mem = nav.deviceMemory as number | undefined;
    const cores = nav.hardwareConcurrency as number | undefined;
    if (mem !== undefined && mem <= 2) return { light: true, reason: `This device reports ${mem} GB RAM — Light mode on to stay smooth.` };
    if (cores !== undefined && cores <= 4 && (mem === undefined || mem <= 4)) return { light: true, reason: `This device has ${cores} CPU cores — Light mode on to stay smooth.` };
    const conn = nav.connection;
    if (conn && conn.saveData) return { light: true, reason: 'Data Saver is on — Light mode on.' };
  } catch {}
  return { light: false, reason: 'This device looks fine for full quality.' };
}
export function getPerfSettings(): PerfSettings {
  let mode: PerfMode = 'auto';
  try { const v = localStorage.getItem('arqora:perf'); if (v) mode = JSON.parse(v); } catch {}
  if (mode === 'light') return { mode, light: true, reason: 'You chose Light mode.', maxImageDim: 1024, undoLimit: 20, traceMaxShapes: 250 };
  if (mode === 'full') return { mode, light: false, reason: 'You chose Full quality.', maxImageDim: 1600, undoLimit: 60, traceMaxShapes: 600 };
  const d = detectLight();
  return d.light
    ? { mode, light: true, reason: d.reason, maxImageDim: 1024, undoLimit: 20, traceMaxShapes: 250 }
    : { mode, light: false, reason: d.reason, maxImageDim: 1600, undoLimit: 60, traceMaxShapes: 600 };
}
export function setPerfMode(m: PerfMode) { try { localStorage.setItem('arqora:perf', JSON.stringify(m)); } catch {} }
/** Downscale an image (File or HTMLImageElement src) to maxDim — keeps 2 GB phones fast & prevents huge memory spikes. Returns a data URL. */
export async function downscaleImageFile(file: File, maxDim: number): Promise<string> {
  // Low-RAM Chrome: decode+resize in the browser's image pipeline (createImageBitmap)
  // instead of a full-res <img> decode — avoids multi-hundred-MB pixel buffers on 2-4 GB phones.
  const lowMem = (()=>{ try{ const m=(navigator as any).deviceMemory; return typeof m==='number' ? m<=4 : false; }catch{ return false; } })();
  if (lowMem && typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { resizeWidth: Math.max(256, Math.min(maxDim, 2048)), resizeQuality: 'high' } as any);
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      bmp.close?.();
      return c.toDataURL('image/jpeg', 0.88);
    } catch { /* fall through to the <img> path */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    return drawDownscaled(img, maxDim);
  } finally { URL.revokeObjectURL(url); }
}
export function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
export function drawDownscaled(img: HTMLImageElement, maxDim: number): string {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  if (scale >= 1) {
    // still re-encode to strip huge embedded data? keep original via canvas at native size only if <= maxDim comfortably
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    return c.toDataURL('image/jpeg', 0.88);
  }
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}
export function friendlyTitleForMode(mode: string): string {
  return mode === 'beginner' ? 'Easy' : mode === 'advanced' ? 'Pro' : 'Standard';
}
