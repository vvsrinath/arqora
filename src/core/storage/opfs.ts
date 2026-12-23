import type { ArqoraProject } from '../model/types';

/**
 * OPFS (Origin Private File System) backend — larger, faster local storage than
 * localStorage/IndexedDB on supported browsers. Fully optional: every caller
 * feature-detects and falls back gracefully. Data never leaves the device.
 */
export function opfsAvailable(): boolean {
  try { return typeof navigator !== 'undefined' && 'storage' in navigator && typeof (navigator.storage as any).getDirectory === 'function'; } catch { return false; }
}
export function sanitizeId(id: string): string | null {
  // project ids are uid()s; refuse anything path-like
  return /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}
async function projectsDir(): Promise<FileSystemDirectoryHandle | null> {
  if (!opfsAvailable()) return null;
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('arqora-projects', { create: true });
}
export async function opfsPut(p: ArqoraProject): Promise<boolean> {
  try {
    const dir = await projectsDir(); const id = sanitizeId(p.id); if (!dir || !id) return false;
    const fh = await dir.getFileHandle(`${id}.json`, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(p)); await w.close();
    return true;
  } catch { return false; }
}
export async function opfsAll(): Promise<ArqoraProject[]> {
  try {
    const dir = await projectsDir(); if (!dir) return [];
    const out: ArqoraProject[] = [];
    // @ts-ignore async iterator over OPFS entries
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
      try { const f = await entry.getFile(); const j = JSON.parse(await f.text()); if (j?.id && Array.isArray(j.shapes)) out.push(j); } catch {}
    }
    return out;
  } catch { return []; }
}
export async function opfsDelete(id: string): Promise<void> {
  try { const dir = await projectsDir(); const sid = sanitizeId(id); if (!dir || !sid) return; await dir.removeEntry(`${sid}.json`).catch(() => {}); } catch {}
}
export async function storageEstimate(): Promise<{ usedMB: number; quotaMB: number } | null> {
  try { const e = await navigator.storage.estimate(); return { usedMB: (e.usage || 0) / 1e6, quotaMB: (e.quota || 0) / 1e6 }; } catch { return null; }
}
