import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import type { ArqoraProject, Manifest } from '../model/types';
import { shapeToSvg } from '../geometry/svg';
import { bbox } from '../geometry/utils';
import { opfsPut, opfsAll, opfsDelete, opfsAvailable } from './opfs';
import { migrateProject, stashCorrupt } from './migrate';

const DB_NAME='arqora-db'; const STORE='projects';
function openDB(): Promise<IDBDatabase> {
  return new Promise((res,rej)=>{ const r=indexedDB.open(DB_NAME,1); r.onupgradeneeded=()=>{ r.result.createObjectStore(STORE,{keyPath:'id'}); }; r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
}
async function idbPut(p:ArqoraProject){ const db=await openDB(); return new Promise<void>((res,rej)=>{ const tx=db.transaction(STORE,'readwrite'); tx.objectStore(STORE).put(p); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }
async function idbAll(): Promise<ArqoraProject[]>{ const db=await openDB(); return new Promise((res,rej)=>{ const rq=db.transaction(STORE).objectStore(STORE).getAll(); rq.onsuccess=()=>res(rq.result||[]); rq.onerror=()=>rej(rq.error); }); }
async function idbDel(id:string){ const db=await openDB(); return new Promise<void>((res,rej)=>{ const tx=db.transaction(STORE,'readwrite'); tx.objectStore(STORE).delete(id); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }

const LS_KEY='arqora:projects:v1';
export function lsLoad(): ArqoraProject[] { try{ const raw=localStorage.getItem(LS_KEY); if(raw) return JSON.parse(raw); const raw2=localStorage.getItem('arqora:projects'); if(raw2) return JSON.parse(raw2); }catch{} return []; }
export function lsSave(list:ArqoraProject[]){ try{ localStorage.setItem(LS_KEY, JSON.stringify(list)); }catch(e){ console.warn('localStorage quota, falling back to IndexedDB only', e); } }

export async function saveProjectLocal(p:ArqoraProject, list:ArqoraProject[]): Promise<ArqoraProject[]>{
  const updated={...p, updatedAt:new Date().toISOString(), revision:p.revision+1};
  const next=[updated, ...list.filter(x=>x.id!==p.id)];
  lsSave(next); try{ await idbPut(updated); }catch{} if(opfsAvailable()){ void opfsPut(updated); }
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
export async function deleteProject(id:string, list:ArqoraProject[]){ const next=list.filter(x=>x.id!==id); lsSave(next); try{ await idbDel(id);}catch{} if(opfsAvailable()){ void opfsDelete(id); } return next; }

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
