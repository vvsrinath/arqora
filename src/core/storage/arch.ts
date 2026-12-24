import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import type { ArqoraProject, Manifest, SheetPage, Institution } from '../model/types';
import { shapeToSvg, hatchDefs, gradientDef, shadowFilterDef, wrapText } from '../geometry/svg';
import { bbox } from '../geometry/utils';
import { opfsPut, opfsAll, opfsDelete, opfsAvailable } from './opfs';
import { migrateProject, stashCorrupt } from './migrate';

const DB_NAME='arqora-db'; const STORE='projects'; const BACKUP_STORE='backup';
function openDB(): Promise<IDBDatabase> {
  return new Promise((res,rej)=>{ const r=indexedDB.open(DB_NAME,2); r.onupgradeneeded=()=>{ const db=r.result; if(!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE,{keyPath:'id'}); if(!db.objectStoreNames.contains(BACKUP_STORE)) db.createObjectStore(BACKUP_STORE,{keyPath:'id'}); }; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
}
async function idbPut(p:ArqoraProject, store:string=STORE){ const db=await openDB(); return new Promise<void>((res,rej)=>{ const tx=db.transaction(store,'readwrite'); tx.objectStore(store).put(p); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }
async function idbAll(store:string=STORE): Promise<ArqoraProject[]>{ const db=await openDB(); return new Promise((res,rej)=>{ const rq=db.transaction(store).objectStore(store).getAll(); rq.onsuccess=()=>res(rq.result||[]); rq.onerror=()=>rej(rq.error); }); }
async function idbGet(id:string, store:string=STORE): Promise<ArqoraProject|null>{ const db=await openDB(); return new Promise((res,rej)=>{ const rq=db.transaction(store).objectStore(store).get(id); rq.onsuccess=()=>res(rq.result||null); rq.onerror=()=>rej(rq.error); }); }
async function idbDel(id:string, store:string=STORE){ const db=await openDB(); return new Promise<void>((res,rej)=>{ const tx=db.transaction(store,'readwrite'); tx.objectStore(store).delete(id); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }
/** Previous-version safety copies: before a save overwrites the primary IndexedDB
 *  record, the old record is kept here so a torn/corrupt primary can be recovered. */
export async function loadBackupProjects(): Promise<ArqoraProject[]>{
  try{ const raw=await idbAll(BACKUP_STORE); const out:ArqoraProject[]=[]; for(const r of raw){ const p=migrateProject(r); if(p) out.push(p); } return out; }catch{ return []; }
}
/** Backups that are missing from (or newer than) the primary list = recoverable autosaves. */
export async function findRecoveredProjects(primary: ArqoraProject[]): Promise<ArqoraProject[]>{
  const backups=await loadBackupProjects();
  const byId=new Map(primary.map(p=>[p.id,p]));
  return backups.filter(b=>{ const ex=byId.get(b.id); return !ex || String(b.updatedAt)>String(ex.updatedAt); });
}

const LS_KEY='arqora:projects:v1';
export function lsLoad(): ArqoraProject[] { try{ const raw=localStorage.getItem(LS_KEY); if(raw) return JSON.parse(raw); const raw2=localStorage.getItem('arqora:projects'); if(raw2) return JSON.parse(raw2); }catch(e){ try{ stashCorrupt(localStorage.getItem(LS_KEY),'localStorage-torn'); }catch{} } return []; }
export function lsSave(list:ArqoraProject[]): boolean{ try{ localStorage.setItem(LS_KEY, JSON.stringify(list)); return true; }catch(e){ console.warn('localStorage quota, falling back to IndexedDB only', e); return false; } }

export interface SaveHealth { lsOk: boolean; idbOk: boolean; opfsOk: boolean | null; at: string; }
let lastSaveHealth: SaveHealth | null = null;
export function getLastSaveHealth(): SaveHealth | null { return lastSaveHealth; }

let persistRequested=false;
/** Ask Chrome to exempt this origin from automatic storage eviction (called once, on first save — incl. project creation). */
export function ensureStoragePersisted(): void {
  if (persistRequested) return; persistRequested=true;
  try{ const st=(navigator as any).storage; if(st?.persist) void st.persist().catch(()=>{}); }catch{}
}
/** Synchronous-first flush: lsSave runs before any await, so calling this right before
 *  opening the camera intent keeps the latest project on disk even if Android kills the tab. */
export function flushProjectNow(p:ArqoraProject, list:ArqoraProject[]): ArqoraProject[] {
  const updated={...p, updatedAt:new Date().toISOString(), revision:p.revision+1};
  const next=[updated, ...list.filter(x=>x.id!==p.id)];
  lsSave(next);
  void (async()=>{ try{ const prev=await idbGet(p.id).catch(()=>null); if(prev && prev.revision!==updated.revision) await idbPut(prev, BACKUP_STORE).catch(()=>{}); await idbPut(updated); }catch{} if(opfsAvailable()){ try{ await opfsPut(updated); }catch{} } })();
  ensureStoragePersisted();
  return next;
}
export async function saveProjectLocal(p:ArqoraProject, list:ArqoraProject[]): Promise<ArqoraProject[]>{
  const updated={...p, updatedAt:new Date().toISOString(), revision:p.revision+1};
  const next=[updated, ...list.filter(x=>x.id!==p.id)];
  const lsOk=lsSave(next); // synchronous first: a flush before camera/navigation keeps data even if the tab dies next
  // Safety net: keep the previous primary record as the recoverable backup BEFORE overwriting it.
  try{ const prev=await idbGet(p.id).catch(()=>null); if(prev && prev.revision!==updated.revision) await idbPut(prev, BACKUP_STORE).catch(()=>{}); }catch{}
  ensureStoragePersisted();
  let idbOk=true; try{ await idbPut(updated); }catch{ idbOk=false; }
  let opfsOk: boolean|null=null; if(opfsAvailable()){ try{ opfsOk=await opfsPut(updated); }catch{ opfsOk=false; } }
  lastSaveHealth={ lsOk, idbOk, opfsOk, at:new Date().toISOString() };
  return next;
}
export async function loadAllProjects(): Promise<ArqoraProject[]>{
  const ls=lsLoad(); let idb:ArqoraProject[]=[]; let opfs:ArqoraProject[]=[];
  const withTimeout=async<T>(p:Promise<T>,ms:number,fb:T):Promise<T>=>{ try{ return await Promise.race([p,new Promise<T>(res=>setTimeout(()=>res(fb),ms))]); }catch{ return fb; } };
  idb=await withTimeout(idbAll(),2000,[]);
  if(opfsAvailable()){ opfs=await withTimeout(opfsAll(),2000,[]); }
  const map=new Map<string,ArqoraProject>();
  [...ls,...idb,...opfs].forEach(raw=>{ const p=migrateProject(raw); if(!p){ stashCorrupt(raw,'load'); return; } const ex=map.get(p.id); if(!ex||new Date(p.updatedAt)>new Date(ex.updatedAt)) map.set(p.id,p); });
  return [...map.values()].sort((a,b)=>+new Date(b.updatedAt)-+new Date(a.updatedAt));
}
export async function deleteProject(id:string, list:ArqoraProject[]){ const next=list.filter(x=>x.id!==id); lsSave(next); try{ await idbDel(id); await idbDel(id, BACKUP_STORE); }catch{} if(opfsAvailable()){ void opfsDelete(id); } return next; }

function safeZipPath(p:string){ return !p.startsWith('/') && !p.includes('..') && !p.includes('\\'); }

let zipWorkerP: Promise<Worker|null>|null=null;
async function workerZip(files: Record<string,Uint8Array>): Promise<ArrayBuffer|null> {
  try{
    if(!zipWorkerP) zipWorkerP=(async()=>{ try{ return new Worker(new URL('../../workers/compute.worker.ts', import.meta.url),{type:'module'}); }catch{ return null; } })();
    const w=await zipWorkerP; if(!w) return null;
    const entries=Object.entries(files).map(([name,buf])=>({name,buf:new Uint8Array(buf).buffer}));
    return await new Promise<ArrayBuffer|null>((resolve)=>{
      const timer=setTimeout(()=>resolve(null),10000);
      const onMsg=(e:MessageEvent)=>{ clearTimeout(timer); w.removeEventListener('message',onMsg); resolve(e.data?.zip||null); };
      w.addEventListener('message',onMsg);
      w.postMessage({type:'zip',entries}, entries.map(e=>e.buf));
    });
  }catch{ return null; }
}
export async function exportArch(p:ArqoraProject): Promise<Blob> {
  const manifest: Manifest={ formatVersion:'1.0.0', schemaVersion:2, appVersion:'0.1.0', projectId:p.id, createdAt:p.createdAt, updatedAt:new Date().toISOString(), units:p.units, scale:p.scale, assets:p.images.map(i=>`images/${i.id}.txt`) };
  const files: Record<string, Uint8Array> = {
    'manifest.json': strToU8(JSON.stringify(manifest,null,2)),
    'project.json': strToU8(JSON.stringify(p,null,2)),
    'metadata/README.txt': strToU8('ARQORA open .arch container v1.0.0. No scripts are executed on import.\n'),
  };
  p.images.forEach(img=>{ files[`images/${img.id}.json`]=strToU8(JSON.stringify({name:img.name,dataUrl:img.dataUrl})); });
  files['sheets/sheets.json']=strToU8(JSON.stringify(p.pages,null,2));
  files['geometry/geometry.json']=strToU8(JSON.stringify(p.shapes,null,2));
  try{ const wb=await workerZip(files); if(wb) return new Blob([wb],{type:'application/zip'}); }catch{}
  const zipped=zipSync(files,{level:0});
  return new Blob([zipped as BlobPart],{type:'application/zip'});
}
export async function exportAllArchZip(list:ArqoraProject[]): Promise<Blob> {
  const files: Record<string, Uint8Array> = {};
  for(const p of list){ const b=await exportArch(p); files[`${p.name.replace(/[^A-Za-z0-9-_]+/g,'-')}.arch`]=new Uint8Array(await b.arrayBuffer()); }
  try{ const wb=await workerZip(files); if(wb) return new Blob([wb],{type:'application/zip'}); }catch{}
  const zipped=zipSync(files,{level:0});
  return new Blob([zipped as BlobPart],{type:'application/zip'});
}
export async function importArch(file:File): Promise<ArqoraProject> {
  if(file.size>60*1024*1024) throw new Error('File too large (max 60 MB).');
  const buf=new Uint8Array(await file.arrayBuffer());
  let files: Record<string,Uint8Array>;
  try{ files=unzipSync(buf); }catch{ throw new Error('Not a valid .arch / ZIP file.'); }
  for(const path of Object.keys(files)){ if(!safeZipPath(path)) throw new Error(`Unsafe path in archive: ${path}`); if(files[path]!.length>40*1024*1024) throw new Error(`Entry too large: ${path}`); }
  if(!files['project.json']!) throw new Error('Missing project.json — not an ARQORA project.');
  let manifest:any=null; try{ if(files['manifest.json']!) manifest=JSON.parse(strFromU8(files['manifest.json']!)); }catch{}
  if(manifest?.formatVersion && !manifest.formatVersion.startsWith('1')) throw new Error(`Unsupported format version ${manifest.formatVersion}`);
  const proj: ArqoraProject=JSON.parse(strFromU8(files['project.json']!));
  if(!proj.id||!Array.isArray(proj.shapes)) throw new Error('project.json is malformed.');
  // rehydrate images from separate files if present
  for(const img of proj.images||[]){ const f=files[`images/${img.id}.json`]!; if(f){ try{ const j=JSON.parse(strFromU8(f)); img.dataUrl=j.dataUrl; }catch{} } }
  return proj;
}
export function downloadBlob(blob:Blob, name:string){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),2000); }
export async function exportReview(p:ArqoraProject): Promise<Blob>{
  const payload={ type:'arqora-review', version:'1.0.0', projectId:p.id, projectName:p.name, revision:p.revision, hash: simpleHash(JSON.stringify(p.shapes)), createdAt:new Date().toISOString(), reviews:p.reviews, student:p.student };
  return new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
}
export function simpleHash(s:string){ let h=5381; for(let i=0;i<s.length;i++) h=((h<<5)+h+s.charCodeAt(i))|0; return (h>>>0).toString(16); }

export function buildProjectSvg(p: ArqoraProject, targetW = 2000): string {
  const shapes = p.shapes.filter(x => { const l = p.layers.find(y => y.id === x.layerId); return !l || l.visible; });
  const pts = shapes.flatMap(x => x.points);
  if (!pts.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${targetW} ${Math.round(targetW*0.62)}" width="${targetW}" height="${Math.round(targetW*0.62)}"><rect width="100%" height="100%" fill="#ffffff"/><text x="50%" y="50%" text-anchor="middle" font-size="42" fill="#737373">No drawings yet</text></svg>`;
  const b = bbox(pts); const pad = Math.max(40, (b.x2-b.x1)*0.04);
  const w = (b.x2-b.x1)+pad*2, h = (b.y2-b.y1)+pad*2;
  const body = shapes.map(x => shapeToSvg(x)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x1-pad} ${b.y1-pad} ${w} ${h}" width="${targetW}" height="${Math.round(targetW*h/w)}" preserveAspectRatio="xMidYMid meet"><rect x="${b.x1-pad}" y="${b.y1-pad}" width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;
}
export function buildPrintHtml(p: ArqoraProject): string {
  const subj = p.subjects.find(x => x.id === p.activeSubjectId);
  const pages = p.pages.map((pg, i) => {
    const shapes = pg.shapeIds?.length ? p.shapes.filter(x => pg.shapeIds!.includes(x.id)) : p.shapes;
    const pts = shapes.flatMap(x => x.points);
    const b = pts.length ? bbox(pts) : { x1: 0, y1: 0, x2: pg.widthMm, y2: pg.heightMm };
    const pad = 60;
    const svg = `<svg viewBox="${b.x1-pad} ${b.y1-pad} ${(b.x2-b.x1)+pad*2} ${(b.y2-b.y1)+pad*2}" preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto">${shapes.map(x=>shapeToSvg(x)).join('')}</svg>`;
    return `<section style="page-break-after:always"><h2>${i+1}. ${pg.name} — ${pg.size} ${pg.orientation} (${pg.widthMm}×${pg.heightMm} mm) · Scale ${p.scale}</h2>${svg}<p>${subj?.drawingTitle||p.name} · ${p.student.fullName||''} ${p.student.registerNo||''}</p></section>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${p.name} — ARQORA sheets</title><style>@page{margin:10mm} body{font-family:system-ui} svg{background:#fff}</style></head><body><h1>${p.name}</h1>${pages}</body></html>`;
}
export async function exportProjectPng(p: ArqoraProject): Promise<Blob> {
  const svg = buildProjectSvg(p, 2000);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const c = document.createElement('canvas'); c.width = img.width || 2000; c.height = img.height || 1240;
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('PNG encode failed')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

/* ---------------- Direct PDF generation (no print dialog) ----------------
 * Composites the sheet exactly like the Sheets preview (drawing inset by
 * margins, title-block strip reserved at the bottom, placed images on top)
 * onto a 300-DPI-equivalent canvas, then embeds it as a full-page image in a
 * real PDF page sized in points. Honest trade-off: the drawing is rasterised
 * at print resolution (300 DPI cap 5200px wide) instead of staying vector —
 * the browser Print path remains available for vector fidelity. */

export function sheetShapesForPage(project: ArqoraProject, page: SheetPage): ArqoraProject['shapes'] {
  if (page.shapeIds && page.shapeIds.length) return project.shapes.filter(s => page.shapeIds!.includes(s.id));
  return project.shapes;
}
export function parseScaleDenLocal(scale: string): number { const m = /1\s*:\s*(\d+)/.exec(scale || ''); return m ? Math.max(1, parseInt(m[1]!, 10)) : 50; }
/** ViewBox matching the Sheets preview: auto-fit to the drawing bbox, or true-scale centred on it. */
export function sheetViewBoxFor(project: ArqoraProject, page: SheetPage, scaleMode: 'auto' | 'true' = 'auto'): string {
  const shapes = sheetShapesForPage(project, page);
  const pts = shapes.flatMap(s => s.points);
  if (!pts.length) return `0 0 ${page.widthMm} ${page.heightMm}`;
  const b = bbox(pts);
  if (scaleMode === 'true') {
    const den = parseScaleDenLocal(project.scale);
    const wW = page.widthMm * den, wH = page.heightMm * den;
    const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2;
    return `${cx - wW / 2} ${cy - wH / 2} ${wW} ${wH}`;
  }
  const pad = Math.max(50, (b.x2 - b.x1) * 0.04, (b.y2 - b.y1) * 0.04);
  return `${b.x1 - pad} ${b.y1 - pad} ${(b.x2 - b.x1) + pad * 2 || page.widthMm} ${(b.y2 - b.y1) + pad * 2 || page.heightMm}`;
}
/** Title-block label/value pairs for the PDF strip (same fields as the HTML TitleBlock). */
export function titleBlockLines(project: ArqoraProject, institutions: Institution[] = []): [string, string][] {
  const inst = institutions.find(i => i.id === project.institutionId);
  const subj = project.subjects.find(s => s.id === project.activeSubjectId);
  const st = project.student;
  const rows: [string, string][] = [
    ['Institution', inst?.name || 'Institution name (set in Campus)'],
    ['Drawing title', subj?.drawingTitle || project.name],
    ['Assignment', subj?.assignmentTitle || ''],
    ['Student', st.fullName || ''],
    ['Register / Univ. No.', [st.registerNo, st.universityNo].filter(Boolean).join(' / ')],
    ['Batch · Sem · Sec', [st.batch, st.academicYear, st.semester, st.section].filter(Boolean).join(' · ')],
    ['Subject', [subj?.subjectName, subj?.subjectCode].filter(Boolean).join(' — ')],
    ['Faculty', subj?.faculty || ''],
    ['Scale · Sheet · Date', `${project.scale} · ${subj?.sheetNumber || '1'} · ${subj?.submissionDate || new Date().toISOString().slice(0, 10)}`],
    ['Projection', project.projection === 'first' ? 'First-angle' : 'Third-angle'],
  ];
  return rows.filter(([, v]) => v);
}

async function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function svgImageUrl(svg: string): string { return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); }

async function buildSheetPdfCanvas(project: ArqoraProject, page: SheetPage, institutions: Institution[] = [], scaleMode: 'auto' | 'true' = 'auto'): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const ppm = 300 / 25.4; // 300 DPI
  let cw = Math.round(page.widthMm * ppm), ch = Math.round(page.heightMm * ppm);
  if (cw > 5200) { const f = 5200 / cw; cw = 5200; ch = Math.round(ch * f); }
  if (typeof document === 'undefined') throw new Error('Canvas is unavailable in this environment — use Print → Save as PDF instead.');
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable in this browser — use Print → Save as PDF instead.');
  const k = cw / page.widthMm; // px per mm for this render
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cw, ch);
  const margin = page.marginMm;
  const tbMm = Math.max(36, Math.min(64, page.heightMm * 0.18));
  // 1) Drawing layer, inset exactly like the preview (margins + reserved title strip)
  const dx = margin * k, dy = margin * k, dw = Math.max(10, (page.widthMm - margin * 2) * k), dh = Math.max(10, (page.heightMm - margin * 2 - tbMm) * k);
  const shapes = sheetShapesForPage(project, page);
  if (shapes.length) {
    const vb = sheetViewBoxFor(project, page, scaleMode);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${Math.round(dw)}" height="${Math.round(dh)}" preserveAspectRatio="xMidYMid meet"><defs>${hatchDefs()}${shapes.map(s => gradientDef(s)).join('')}${shapes.some(s => s.shadow) ? shadowFilterDef() : ''}</defs>${shapes.map(s => shapeToSvg(s)).join('')}</svg>`;
    const url = svgImageUrl(svg);
    try { const img = await loadHtmlImage(url); ctx.drawImage(img, dx, dy, dw, dh); } finally { URL.revokeObjectURL(url); }
  }
  // 2) Placed images (page-mm coordinates, like the preview)
  for (const im of project.images.filter(x => x.pageId === page.id)) {
    try {
      const src = im.knockoutWhite && im.processedDataUrl ? im.processedDataUrl : im.dataUrl;
      const img = await loadHtmlImage(src);
      const cr = im.crop || { l: 0, t: 0, r: 0, b: 0 };
      const sx = cr.l * img.width, sy = cr.t * img.height, sw = Math.max(1, (1 - cr.l - cr.r) * img.width), sh = Math.max(1, (1 - cr.t - cr.b) * img.height);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, im.opacity ?? 1));
      if (im.blendMode === 'multiply') ctx.globalCompositeOperation = 'multiply';
      else if (im.blendMode === 'overlay') ctx.globalCompositeOperation = 'overlay';
      ctx.translate((im.xMm + im.wMm / 2) * k, (im.yMm + im.hMm / 2) * k);
      if (im.rotateDeg) ctx.rotate(im.rotateDeg * Math.PI / 180);
      if (im.frameShape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, Math.min(im.wMm, im.hMm) * k / 2, 0, Math.PI * 2); ctx.clip(); }
      ctx.drawImage(img, sx, sy, sw, sh, -im.wMm * k / 2, -im.hMm * k / 2, im.wMm * k, im.hMm * k);
      ctx.restore();
    } catch { /* skip unreadable image, drawing still exports */ }
  }
  // 3) Title-block strip (bottom, reserved space) — 3 columns like the preview
  const tbX = margin * k, tbY = (page.heightMm - margin - tbMm) * k, tbW = (page.widthMm - margin * 2) * k, tbH = tbMm * k;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(tbX, tbY, tbW, tbH);
  ctx.strokeStyle = '#111827'; ctx.lineWidth = Math.max(2, 0.5 * k);
  ctx.strokeRect(tbX, tbY, tbW, tbH);
  const all = titleBlockLines(project, institutions);
  const colWs = [0.4, 0.3, 0.3];
  const flat: [string, string][][] = [all.slice(0, 3), all.slice(3, 7), all.slice(7)];
  let cxp = tbX;
  const wrap = (text: string, maxW: number): string[] => {
    const words = text.split(/\s+/).filter(Boolean); const lines: string[] = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines.length ? lines : [''];
  };
  flat.forEach((col, ci) => {
    const wpx = tbW * colWs[ci]!;
    let y = tbY + 3.2 * k;
    for (const [label, value] of col) {
      ctx.fillStyle = '#6b7280'; ctx.font = `${Math.round(2.4 * k)}px system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      for (const ln of wrap(label, wpx - 4 * k)) { if (y > tbY + tbH - 3 * k) break; ctx.fillText(ln, cxp + 2 * k, y); y += 2.9 * k; }
      ctx.fillStyle = '#111827'; ctx.font = `600 ${Math.round(3 * k)}px system-ui, sans-serif`;
      for (const ln of wrap(value, wpx - 4 * k)) { if (y > tbY + tbH - 3.4 * k) break; ctx.fillText(ln, cxp + 2 * k, y); y += 3.6 * k; }
      y += 0.8 * k;
    }
    cxp += wpx;
  });
  // 4) Embed into a true-size PDF page
  const pngBlob = await new Promise<Blob | null>(res => canvas.toBlob(b => res(b), 'image/png'));
  if (!pngBlob) throw new Error('PDF render failed (image encode). Try Print → Save as PDF.');
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const doc = await PDFDocument.create();
  doc.setTitle(`${project.name} — ${page.name}`);
  doc.setCreator('ARQORA');
  const pg = doc.addPage([page.widthMm * 72 / 25.4, page.heightMm * 72 / 25.4]);
  const embedded = await doc.embedPng(pngBytes);
  pg.drawImage(embedded, { x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight() });
  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/* ---------------- True-vector PDF (pdf-lib primitives, no full-page raster) ----------------
 * Lines/polylines/polygons/circles/ellipses/arcs map to pdf-lib vector ops
 * (drawSvgPath / drawCircle / drawEllipse) at infinite resolution; only embedded
 * raster photos are rasterised. Falls back to the 300-DPI canvas composite
 * (buildSheetPdfCanvas) if anything unexpected throws. */

type Pt2 = [number, number];
/** SVG path data (in PDF points) for the stroked/filled kinds. Text/dimension labels are drawn separately.
 *  Circle/ellipse return null here — the builder uses native drawCircle/drawEllipse for them. Pure + exported for tests. */
export function pdfPathForShape(s: ArqoraProject['shapes'][number], T: (x: number, y: number) => Pt2): string | null {
  const P = (x: number, y: number) => { const [a, b] = T(x, y); return `${a.toFixed(2)} ${b.toFixed(2)}`; };
  const pts = s.points;
  const poly = (list: { x: number; y: number }[], close: boolean) => list.length ? `M ${list.map(q => P(q.x, q.y)).join(' L ')}${close ? ' Z' : ''}` : null;
  switch (s.kind) {
    case 'line': return pts.length >= 2 ? poly([pts[0]!, pts[pts.length - 1]!], false) : null;
    case 'polyline': case 'path': case 'leader': return poly(pts, false);
    case 'rect': { const bb = bbox(pts); return poly([{ x: bb.x1, y: bb.y1 }, { x: bb.x2, y: bb.y1 }, { x: bb.x2, y: bb.y2 }, { x: bb.x1, y: bb.y2 }], true); }
    case 'polygon': case 'hatch': return poly(pts, true);
    case 'arc': {
      const c = pts[0]!, r = pts[1]?.x || 0, a1p = pts[2], a2p = pts[3];
      if (!a1p || !a2p || !r) return null;
      const a1 = Math.atan2(a1p.y - c.y, a1p.x - c.x); let d = Math.atan2(a2p.y - c.y, a2p.x - c.x) - a1;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      const seg: { x: number; y: number }[] = [];
      for (let i = 0; i <= 24; i++) { const a = a1 + d * (i / 24); seg.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
      return poly(seg, false);
    }
    case 'angular': {
      const v = pts[0]!, a = pts[1], b = pts[2];
      if (!a || !b) return null;
      const r = Math.min(Math.hypot(a.x - v.x, a.y - v.y), Math.hypot(b.x - v.x, b.y - v.y)) * 0.55 || 100;
      const a1 = Math.atan2(a.y - v.y, a.x - v.x); let d = Math.atan2(b.y - v.y, b.x - v.x) - a1;
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      const arc: { x: number; y: number }[] = [];
      for (let i = 0; i <= 16; i++) { const t = a1 + d * (i / 16); arc.push({ x: v.x + r * Math.cos(t), y: v.y + r * Math.sin(t) }); }
      return `${poly([v, a], false)} ${poly([v, b], false)} ${poly(arc, false)}`;
    }
    case 'dimension': return pts.length >= 2 ? poly([pts[0]!, pts[1]!], false) : null;
    default: return null; // circle/ellipse/text handled by caller
  }
}

function pdfSafeText(t: string): string {
  return t.replace(/↑|→/g, '->').replace(/↓|←/g, '<-').replace(/↔/g, '<->')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .split('').map(ch => ch.codePointAt(0)! <= 255 ? ch : '?').join('');
}

async function buildSheetPdfVector(project: ArqoraProject, page: SheetPage, institutions: Institution[] = [], scaleMode: 'auto' | 'true' = 'auto'): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib');
  const ptMm = 72 / 25.4;
  const pageWpt = page.widthMm * ptMm, pageHpt = page.heightMm * ptMm;
  const vb = sheetViewBoxFor(project, page, scaleMode).split(' ').map(Number);
  const [vx, vy, vw, vh] = [vb[0] || 0, vb[1] || 0, vb[2] || page.widthMm, vb[3] || page.heightMm];
  const margin = page.marginMm;
  const tbMm = Math.max(36, Math.min(64, page.heightMm * 0.18));
  const drawWMm = page.widthMm - margin * 2, drawHMm = page.heightMm - margin * 2 - tbMm;
  const sc = Math.min(drawWMm / vw, drawHMm / vh); // paper mm per world unit
  const offX = (drawWMm - vw * sc) / 2, offY = (drawHMm - vh * sc) / 2;
  const T = (x: number, y: number): Pt2 => {
    const mmX = margin + offX + (x - vx) * sc;
    const mmY = margin + offY + (y - vy) * sc;
    return [mmX * ptMm, pageHpt - mmY * ptMm];
  };
  const ptPerWorld = sc * ptMm;
  const hexRgb = (hex: string, fb = '#111827') => {
    let h = hex.startsWith('#') ? hex.slice(1) : hex;
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) h = fb.slice(1);
    const n = parseInt(h, 16);
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };
  const strokeCol = (s: ArqoraProject['shapes'][number]) => hexRgb(s.stroke.startsWith('#') ? s.stroke : '#111827');
  const dashArr = (dash: string): number[] | undefined => {
    const nums = (dash || '').trim().split(/\s+/).filter(Boolean).map(Number).filter(n => isFinite(n) && n > 0);
    return nums.length ? nums.map(n => n * ptPerWorld) : undefined;
  };
  const fillCol = (s: ArqoraProject['shapes'][number]) => {
    if (s.fill === 'gradient') return hexRgb(s.gradFrom || '#f59e0b');
    if (s.fill && s.fill.startsWith('#')) return hexRgb(s.fill);
    if (s.fill && s.fill.startsWith('url(#hatch')) return rgb(0.92, 0.9, 0.86); // pattern approximated as light poché tone in vector mode
    return undefined;
  };

  const doc = await PDFDocument.create();
  doc.setTitle(`${project.name} — ${page.name}`);
  doc.setCreator('ARQORA');
  const pg = doc.addPage([pageWpt, pageHpt]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const shapes = sheetShapesForPage(project, page);

  for (const s of shapes) {
    const bw = Math.max(0.25, s.strokeWidthMm * ptPerWorld);
    const baseOpts = { borderColor: strokeCol(s), borderWidth: bw, borderOpacity: s.opacity, opacity: s.opacity, borderDashArray: dashArr(s.dash) } as any;
    try {
      if (s.kind === 'circle') {
        const c = s.points[0]!, r = (s.points[1]?.x || 0) * ptPerWorld;
        const [cx, cy] = T(c.x, c.y);
        const fc = fillCol(s);
        pg.drawCircle({ x: cx, y: cy, size: r, ...baseOpts, ...(fc ? { color: fc, opacity: s.fillOpacity } : {}) });
        continue;
      }
      if (s.kind === 'ellipse') {
        const bb = bbox(s.points); const [cx, cy] = T((bb.x1 + bb.x2) / 2, (bb.y1 + bb.y2) / 2);
        const fc = fillCol(s);
        pg.drawEllipse({ x: cx, y: cy, xScale: Math.abs(bb.x2 - bb.x1) / 2 * ptPerWorld, yScale: Math.abs(bb.y2 - bb.y1) / 2 * ptPerWorld, ...baseOpts, ...(fc ? { color: fc, opacity: s.fillOpacity } : {}) });
        continue;
      }
      if (s.kind === 'text') {
        const p0 = s.points[0]!; if (!p0) continue;
        const size = Math.max(4, (s.fontSizeMm || 3.5) * ptPerWorld);
        const lh = (s.lineHeightMm || size * 1.35);
        const maxChars = s.textBoxWmm ? Math.max(4, Math.floor(s.textBoxWmm / ((s.fontSizeMm || 3.5) * 0.58))) : 10000;
        const lines = wrapText(s.text || 'Text', maxChars);
        const anchorX = s.textAlign === 'center' && s.textBoxWmm ? p0.x + s.textBoxWmm / 2 : s.textAlign === 'right' && s.textBoxWmm ? p0.x + s.textBoxWmm : p0.x;
        lines.forEach((ln, i) => {
          const [tx0, ty0] = T(anchorX, p0.y + i * (lh / ptPerWorld));
          const wTxt = font.widthOfTextAtSize(pdfSafeText(ln), size);
          const tx = s.textAlign === 'center' ? tx0 - wTxt / 2 : s.textAlign === 'right' ? tx0 - wTxt : tx0;
          pg.drawText(pdfSafeText(ln), { x: tx, y: ty0, size, font, color: strokeCol(s), opacity: s.opacity });
        });
        continue;
      }
      const path = pdfPathForShape(s, T);
      if (!path) continue;
      const fc = fillCol(s);
      pg.drawSvgPath(path, { ...baseOpts, ...(fc ? { color: fc, opacity: Math.min(s.opacity, s.fillOpacity) } : {}) });
      if (s.kind === 'dimension' && s.points[1]) {
        const a = s.points[0]!, b = s.points[1];
        const [ax, ay] = T(a.x, a.y), [bx, by] = T(b.x, b.y);
        const size = Math.max(5, (s.fontSizeMm || 3) * ptPerWorld);
        const label = pdfSafeText(s.text || `${Math.round(Math.hypot(b.x - a.x, b.y - a.y))}`);
        const wTxt = font.widthOfTextAtSize(label, size);
        pg.drawText(label, { x: (ax + bx) / 2 - wTxt / 2, y: (ay + by) / 2 + size * 0.7, size, font, color: strokeCol(s) });
      }
      if (s.kind === 'angular' && s.points[0] && s.points[1] && s.points[2]) {
        const v = s.points[0], a = s.points[1], b = s.points[2];
        const r = Math.min(Math.hypot(a.x - v.x, a.y - v.y), Math.hypot(b.x - v.x, b.y - v.y)) * 0.55 || 100;
        const a1 = Math.atan2(a.y - v.y, a.x - v.x); let d = Math.atan2(b.y - v.y, b.x - v.x) - a1;
        while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
        const deg = Math.abs(d * 180 / Math.PI);
        const [tx0, ty0] = T(v.x + r * 1.45 * Math.cos(a1 + d / 2), v.y + r * 1.45 * Math.sin(a1 + d / 2));
        const size = Math.max(4, (s.fontSizeMm || 3.5) * ptPerWorld);
        const label = pdfSafeText(s.text || `${deg.toFixed(0)}°`);
        pg.drawText(label, { x: tx0 - font.widthOfTextAtSize(label, size) / 2, y: ty0, size, font, color: strokeCol(s) });
      }
      if (s.kind === 'leader' && s.points.length) {
        const last = s.points[s.points.length - 1]!;
        const [tx0, ty0] = T(last.x, last.y);
        const size = Math.max(4, (s.fontSizeMm || 3) * ptPerWorld);
        pg.drawText(pdfSafeText(s.text || ''), { x: tx0 + size, y: ty0, size, font, color: strokeCol(s) });
      }
    } catch { /* skip malformed shape, keep exporting the sheet */ }
  }

  // Placed raster images (the only rasterised content)
  for (const im of project.images.filter(x => x.pageId === page.id)) {
    try {
      let dataUrl = im.knockoutWhite && im.processedDataUrl ? im.processedDataUrl : im.dataUrl;
      const cr = im.crop || { l: 0, t: 0, r: 0, b: 0 };
      if ((cr.l > 0 || cr.t > 0 || cr.r > 0 || cr.b > 0) && typeof document !== 'undefined') {
        const src = await loadHtmlImage(dataUrl);
        const cc = document.createElement('canvas'); cc.width = Math.max(2, Math.round(src.width * (1 - cr.l - cr.r))); cc.height = Math.max(2, Math.round(src.height * (1 - cr.t - cr.b)));
        cc.getContext('2d')!.drawImage(src, src.width * cr.l, src.height * cr.t, src.width * (1 - cr.l - cr.r), src.height * (1 - cr.t - cr.b), 0, 0, cc.width, cc.height);
        dataUrl = cc.toDataURL('image/png');
      }
      const bytes = Uint8Array.from(atob(dataUrl.split(',')[1] || ''), c => c.charCodeAt(0));
      const embedded = dataUrl.includes('image/png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      pg.drawImage(embedded, {
        x: im.xMm * ptMm, y: pageHpt - (im.yMm + im.hMm) * ptMm,
        width: im.wMm * ptMm, height: im.hMm * ptMm,
        opacity: Math.max(0, Math.min(1, im.opacity ?? 1)),
        ...(im.rotateDeg ? { rotate: degrees(-im.rotateDeg) } : {}),
      } as any);
    } catch { /* skip unreadable image */ }
  }

  // Title-block strip (vector rect + text; logo embedded when present)
  const tbX = margin * ptMm, tbW = (page.widthMm - margin * 2) * ptMm, tbH = tbMm * ptMm;
  const tbY = pageHpt - (page.heightMm - margin) * ptMm;
  pg.drawRectangle({ x: tbX, y: tbY, width: tbW, height: tbH, borderColor: rgb(0.07, 0.07, 0.09), borderWidth: Math.max(1, 0.5 * ptMm), color: rgb(1, 1, 1) });
  const inst = institutions.find(i => i.id === project.institutionId);
  if (inst?.logoDataUrl) {
    try {
      const lb = Uint8Array.from(atob(inst.logoDataUrl.split(',')[1] || ''), c => c.charCodeAt(0));
      const lembed = inst.logoDataUrl.includes('image/png') ? await doc.embedPng(lb) : await doc.embedJpg(lb);
      const lh = 11 * ptMm, lw = lh * (lembed.width / Math.max(1, lembed.height));
      pg.drawImage(lembed, { x: tbX + 3 * ptMm, y: tbY + tbH - lh - 2 * ptMm, width: Math.min(lw, 40 * ptMm), height: lh });
    } catch {}
  }
  const all = titleBlockLines(project, institutions);
  const flat: [string, string][][] = [all.slice(0, 3), all.slice(3, 7), all.slice(7)];
  const colWs = [0.4, 0.3, 0.3];
  let cxp = tbX;
  const wrapW = (text: string, maxW: number, fnt: any, size: number): string[] => {
    const words = pdfSafeText(text).split(/\s+/).filter(Boolean); const lines: string[] = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (fnt.widthOfTextAtSize(t, size) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur); return lines.length ? lines : [''];
  };
  flat.forEach((col, ci) => {
    const wpx = tbW * colWs[ci]!;
    let yTop = tbY + tbH - 4 * ptMm;
    for (const [label, value] of col) {
      const ls = 2.4 * ptMm, vs = 3 * ptMm;
      for (const ln of wrapW(label, wpx - 4 * ptMm, font, ls)) { yTop -= ls * 1.15; if (yTop < tbY + 2 * ptMm) break; pg.drawText(ln, { x: cxp + 2 * ptMm, y: yTop, size: ls, font, color: rgb(0.42, 0.42, 0.45) }); }
      for (const ln of wrapW(value, wpx - 4 * ptMm, fontBold, vs)) { yTop -= vs * 1.2; if (yTop < tbY + 2 * ptMm) break; pg.drawText(ln, { x: cxp + 2 * ptMm, y: yTop, size: vs, font: fontBold, color: rgb(0.07, 0.07, 0.09) }); }
      yTop -= 1.2 * ptMm;
    }
    cxp += wpx;
  });

  const bytes = await doc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

/** Direct PDF: true vectors first, 300-DPI canvas composite as automatic fallback. */
export async function buildSheetPdf(project: ArqoraProject, page: SheetPage, institutions: Institution[] = [], scaleMode: 'auto' | 'true' = 'auto'): Promise<Blob> {
  try { return await buildSheetPdfVector(project, page, institutions, scaleMode); }
  catch { return buildSheetPdfCanvas(project, page, institutions, scaleMode); }
}
