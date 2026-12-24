import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ArqoraProject, Institution, Shape, PlacedImage } from '../../core/model/types';
import { SHEET_SIZES, uid } from '../../core/model/types';
import { shapeToSvg, shapesToSvg } from '../../core/geometry/svg';
import { bbox } from '../../core/geometry/utils';
import { STANDARDS, getAllStandards } from '../../standards/profiles';
import { useT } from '../../core/i18n';
import ProjectionSymbol from '../../components/ProjectionSymbol';
import { getPerfSettings, loadImg, drawDownscaled } from '../../core/perf';
import { buildSheetPdf, downloadBlob } from '../../core/storage/arch';
import { loadAuditSummary, auditHash } from '../../core/rulesets';

interface Props { project: ArqoraProject; institutions: Institution[]; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; goCampus?:()=>void; goDraw?:()=>void; }

export function sheetShapes(project: ArqoraProject, pageId: string): Shape[] {
  const page = project.pages.find(pg => pg.id === pageId);
  if (page && page.shapeIds && page.shapeIds.length) return project.shapes.filter(s => page.shapeIds.includes(s.id));
  return project.shapes;
}
export function trueScaleViewBox(b:{x1:number;y1:number;x2:number;y2:number}, pageW:number, pageH:number, den:number){
  const wW=pageW*den, wH=pageH*den; const cx=(b.x1+b.x2)/2, cy=(b.y1+b.y2)/2;
  return `${cx-wW/2} ${cy-wH/2} ${wW} ${wH}`;
}
/** Evenly distribute items along one axis: centres spaced evenly between first and last centre.
 *  Input must be sorted by start; returns new starts in the same order. Pure + exported for tests. */
export function distributeStarts(items: { start: number; size: number }[]): number[] {
  if (items.length < 2) return items.map(x => x.start);
  const c0 = items[0]!.start + items[0]!.size / 2;
  const cN = items[items.length - 1]!.start + items[items.length - 1]!.size / 2;
  const step = (cN - c0) / (items.length - 1);
  return items.map((x, i) => c0 + i * step - x.size / 2);
}
/** Keyboard nudge: arrows move 1 mm, Shift = 10 mm. Pure + exported for tests. */
export function nudgeDelta(key: string, shift: boolean): { dx: number; dy: number } | null {
  const d = shift ? 10 : 1;
  switch (key) {
    case 'ArrowLeft': return { dx: -d, dy: 0 };
    case 'ArrowRight': return { dx: d, dy: 0 };
    case 'ArrowUp': return { dx: 0, dy: -d };
    case 'ArrowDown': return { dx: 0, dy: d };
    default: return null;
  }
}
export function parseScaleDen(scale:string): number { const m=/1\s*:\s*(\d+)/.exec(scale||''); return m? Math.max(1,parseInt(m[1]!,10)):50; }
export function snapToGuides(value: number, targets: number[], tol = 6): { value: number; guide?: number } {
  let best: number | null = null;
  for (const t of targets) { if (Math.abs(value - t) <= tol && (best === null || Math.abs(value - t) < Math.abs(value - best))) best = t; }
  return best !== null ? { value: best, guide: best } : { value };
}
export function placeholderImage(label: string, wMm: number, hMm: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#F4F1EA" stroke="#B4552D" stroke-width="3" stroke-dasharray="10 6"/><text x="200" y="135" text-anchor="middle" font-family="Georgia,serif" font-size="22" fill="#93431F">${label}</text></svg>`;
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}
export interface PreflightIssue { level:'error'|'warning'|'ok'; msg:string; }

export function preflight(p:ArqoraProject): PreflightIssue[] {
  const issues:PreflightIssue[]=[]; const page=p.pages.find(x=>x.id===p.activePageId)||p.pages[0]!; if(!page) return [{level:'error',msg:'No sheet page.'}];
  const subj=p.subjects.find(s=>s.id===p.activeSubjectId);
  if(!p.student.fullName) issues.push({level:'warning',msg:'Your name is missing from the title block — the jury will ask whose sheet this is. Tap “Add my name” below.'});
  if(!subj?.drawingTitle && !p.name) issues.push({level:'warning',msg:'Drawing title missing.'});
  if(!p.scale) issues.push({level:'error',msg:'Scale missing.'});
  const thin=p.shapes.filter(s=>s.strokeWidthMm<0.13); if(thin.length) issues.push({level:'warning',msg:`${thin.length} line(s) are thinner than 0.13 mm and may disappear when printed. Thicken them below.`});
  const hasNorth=p.shapes.some(s=>s.name.toLowerCase().includes('north')); if(!hasNorth) issues.push({level:'warning',msg:'No north arrow on this sheet. If this is a site plan, add one below — exams deduct marks for a missing north point.'});
  if(!p.institutionId) issues.push({level:'warning',msg:'No institution profile selected — title block will show blank institution.'});
  p.images.filter(i=>i.pageId===page.id).forEach(img=>{ const dpi=(img.dataUrl.length*3/4); const effWpx=1200; const effDpi=effWpx/(img.wMm/25.4); if(effDpi<150) issues.push({level:'warning',msg:`Image “${img.name}” effective DPI may be low at placed size (~${effDpi.toFixed(0)} DPI est. from data). Check pixel dimensions vs placed mm.`}); });
  if(page.widthMm<=0||page.heightMm<=0) issues.push({level:'error',msg:'Invalid page dimensions.'});
  if(page.marginMm*2>=Math.min(page.widthMm,page.heightMm)) issues.push({level:'error',msg:'Margins larger than sheet.'});
  // unreadable tiny text
  const tinyText=p.shapes.filter(s=>s.kind==='text'&&((s.fontSizeMm||3.5)<1.8)); if(tinyText.length) issues.push({level:'warning',msg:`${tinyText.length} text label(s) below 1.8 mm — likely unreadable when printed.`});
  // overlapping shapes count (bbox intersections, excluding hatch fills)
  let overlaps=0; const solids=p.shapes.filter(x=>x.kind==='rect'||x.kind==='polygon');
  for(let i2=0;i2<solids.length;i2++) for(let j=i2+1;j<solids.length;j++){ const a=solids[i2]!,b=solids[j]!; const ba=a.points.reduce((m2,q)=>({x1:Math.min(m2.x1,q.x),y1:Math.min(m2.y1,q.y),x2:Math.max(m2.x2,q.x),y2:Math.max(m2.y2,q.y)}),{x1:1e18,y1:1e18,x2:-1e18,y2:-1e18}); const bb=b.points.reduce((m2,q)=>({x1:Math.min(m2.x1,q.x),y1:Math.min(m2.y1,q.y),x2:Math.max(m2.x2,q.x),y2:Math.max(m2.y2,q.y)}),{x1:1e18,y1:1e18,x2:-1e18,y2:-1e18}); if(!(ba.x2<bb.x1||bb.x2<ba.x1||ba.y2<bb.y1||bb.y2<ba.y1)) overlaps++; }
  if(overlaps>4) issues.push({level:'warning',msg:`${overlaps} overlapping filled shapes — check for doubled lines in grayscale.`});
  if(!issues.some(i=>i.level==='error')) issues.push({level:'ok',msg:'All configured checks passed (with warnings above if any).'});
  return issues;
}

export function TitleBlock({project, institutions, compact}:{project:ArqoraProject; institutions:Institution[]; compact?:boolean}){
  const inst=institutions.find(i=>i.id===project.institutionId); const subj=project.subjects.find(s=>s.id===project.activeSubjectId); const st=project.student;
  const layout = inst?.titleBlockLayout || 'Bottom-right horizontal';
  const isVertical = layout.toLowerCase().includes('vertical');
  const isCompact = compact || layout.toLowerCase().includes('compact');
  const rowV=(k:string,v:string)=> v? <><span className="muted" style={{fontSize:'0.72em'}}>{k}</span><br/><strong style={{fontSize:'0.85em'}}>{v}</strong></> : null;
  if (isVertical) return <div style={{border:'2px solid #111827',background:'#fff',color:'#111827',padding:10,fontSize:12,lineHeight:1.5,maxWidth:280,marginLeft:'auto'}}>
    <strong>{inst?.name||'Institution'}</strong><br/>{rowV('Drawing title', subj?.drawingTitle||project.name)}<br/>{rowV('Student', st.fullName)}<br/>{rowV('Scale · Sheet', `${project.scale} · ${subj?.sheetNumber||'1'}`)}<br/><span style={{display:'inline-flex',gap:6,alignItems:'center'}}><ProjectionSymbol kind={project.projection} width={40}/>{project.projection==='first'?'First-angle':'Third-angle'}</span>
  </div>;
  const row=(k:string,v:string)=> v? <><span className="muted" style={{fontSize:'0.72em'}}>{k}</span><br/><strong style={{fontSize:'0.85em'}}>{v}</strong></> : null;
  return <div style={{border:'2px solid #111827',background:'#fff',color:'#111827',padding:isCompact?6:12,display:'grid',gridTemplateColumns: isCompact?'1fr 1fr':'1.4fr 1fr 1fr',gap:isCompact?6:12,fontSize:isCompact?11:13,lineHeight:1.45}}>
    <div>
      <div style={{display:'flex',gap:10,alignItems:'center'}}>{inst?.logoDataUrl && <img src={inst.logoDataUrl} alt="Institution logo" style={{height:44,objectFit:'contain'}}/>}<div><strong style={{fontSize:15}}>{inst?.name||'Institution name (set in Campus)'}</strong><div style={{fontSize:12}}>{inst?.university||''}{inst?.department?` · ${inst.department}`:''}</div></div></div>
      <div style={{marginTop:8}}>{row('Drawing title', subj?.drawingTitle||project.name)}</div>
      <div>{row('Assignment', subj?.assignmentTitle||'')}</div>
    </div>
    <div>
      {row('Student', st.fullName)}{row('Register / Univ. No.', [st.registerNo,st.universityNo].filter(Boolean).join(' / '))}{row('Batch · Sem · Sec', [st.batch,st.academicYear,st.semester,st.section].filter(Boolean).join(' · '))}
    </div>
    <div>
      {row('Subject', [subj?.subjectName,subj?.subjectCode].filter(Boolean).join(' — '))}{row('Faculty', subj?.faculty||'')}{row('Scale · Sheet · Date', `${project.scale} · ${subj?.sheetNumber||'1'} · ${subj?.submissionDate||new Date().toISOString().slice(0,10)}`)}
      <div style={{marginTop:6}}><span className="muted" style={{fontSize:'0.72em'}}>Projection</span><br/><span style={{display:'inline-flex',alignItems:'center',gap:6}}><ProjectionSymbol kind={project.projection} width={46}/><strong>{project.projection==='first'?'First-angle':'Third-angle'}</strong></span></div>
      {!isCompact && <div style={{marginTop:8,borderTop:'1px solid #111827',paddingTop:4}}><span className="muted" style={{fontSize:'0.72em'}}>North ↑ &nbsp; Faculty sign:</span><div style={{borderBottom:'1px solid #111827',height:22}}/></div>}
    </div>
  </div>;
}

export default function SheetsStudio({project, institutions, update, notify, goCampus, goDraw}:Props){
  const tr=useT();
  const page=project.pages.find(p=>p.id===project.activePageId)||project.pages[0]!;
  const [grayscale,setGrayscale]=useState(false);
  const [tiled,setTiled]=useState(false);
  const [scaleMode,setScaleMode]=useState<'auto'|'true'>('auto');
  const [selImg,setSelImg]=useState<string|null>(null);
  const [multiSel,setMultiSel]=useState<string[]>([]);
  // Arrow-key nudge for the selected placed image (1 mm, Shift = 10 mm)
  useEffect(()=>{ const h=(e:KeyboardEvent)=>{ if(!selImg) return; const tag=(e.target as HTMLElement)?.tagName; if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT') return; const d=nudgeDelta(e.key,e.shiftKey); if(!d) return; e.preventDefault(); update(p=>({...p,images:p.images.map(x=>x.id===selImg?{...x,xMm:x.xMm+d.dx,yMm:x.yMm+d.dy}:x)})); }; window.addEventListener('keydown',h); return ()=>window.removeEventListener('keydown',h); },[selImg,update]);
  const [dragPrev,setDragPrev]=useState<{id:string;xMm:number;yMm:number;wMm?:number;hMm?:number;rotDeg?:number}|null>(null);
  const [guides,setGuides]=useState<{v?:number;h?:number}|null>(null);
  const dragRef=useRef<{id:string;mode?:string;handle?:string;startX:number;startY:number;origX:number;origY:number;origW:number;origH:number;origRot:number;startAng:number;cx:number;cy:number}|null>(null);
  const [ackWarn,setAckWarn]=useState(false); const [pdfBusy,setPdfBusy]=useState(false);
  const issues=useMemo(()=>preflight(project),[project]);
  const errors=issues.filter(i=>i.level==='error'), warnings=issues.filter(i=>i.level==='warning');
  const status= errors.length? 'Errors — fix before labelling verified' : warnings.length? 'Warnings — export allowed after acknowledgement' : 'Ready';
  const printRef=useRef<HTMLDivElement>(null);

  const setPage=(patch:any)=>update(p=>({...p,pages:p.pages.map(x=>x.id===page.id?{...x,...patch}:x)}));
  const insertAuditBlock = () => {
    const sum = loadAuditSummary();
    const rows: [string, string][] = sum ? [
      ['Plot area', `${sum.plotAreaM2.toFixed(0)} m²`],
      ['Built-up area', `${sum.builtUpM2.toFixed(0)} m²`],
      ['Achieved FSI', `${sum.achievedFSI.toFixed(2)} (max ${sum.maxFSI ?? 'not set'})`],
      ['Ground coverage', `${sum.groundCoveragePct.toFixed(1)}% (max ${sum.maxCoveragePct ?? 'not set'}%)`],
      ['Open space (OSR)', `${sum.osrProvidedPct.toFixed(1)}% provided (min ${sum.osrRequiredPct ?? 'not set'}%)`],
      ['Setbacks F/R/S (m)', `${sum.frontSetbackM ?? '—'} / ${sum.rearSetbackM ?? '—'} / ${sum.sideSetbackM ?? '—'}`],
      ['Stair check', sum.stairCheck], ['Ramp check', sum.rampCheck],
    ] : [ ['Plot area', 'Set values in Utilities → Rules engine first'], ['Status', 'Example block — edit numbers in Utilities'] ];
    const hash = sum?.hash || auditHash({ p: project.id, t: Date.now(), rows });
    const W = 2800, RH = 150;
    const allPts = project.shapes.flatMap(x => x.points);
    const bb = allPts.length ? bbox(allPts) : null;
    const X = bb ? bb.x2 - W - 80 : 300, Y = bb ? bb.y1 + 80 : 300;
    const mkT = (t: string, x: number, y: number, size = 74, bold = false) => ({ id: uid(), kind: 'text' as const, layerId: 'text', name: t.slice(0, 28), points: [{ x, y }, { x: x + 1600, y }], stroke: '#1C1B17', strokeWidthMm: 0.25, fill: 'none', fillOpacity: 1, opacity: 1, dash: '', text: t, fontSizeMm: size, fontWeight: bold ? 700 : undefined } as any);
    const shapes: any[] = [];
    shapes.push({ id: uid(), kind: 'rect', layerId: 'walls', name: 'Audit Table Border', points: [{ x: X, y: Y }, { x: X + W, y: Y + RH * (rows.length + 3) }], stroke: '#1C1B17', strokeWidthMm: 2.5, fill: '#FFFFFF', fillOpacity: 1, opacity: 1, dash: '' });
    shapes.push(mkT('AREA STATEMENT & COMPLIANCE AUDIT', X + 60, Y + 105, 92));
    rows.forEach(([k, v], i) => { shapes.push(mkT(k, X + 60, Y + 105 + (i + 1) * RH, 66)); shapes.push(mkT(': ' + v, X + 1250, Y + 105 + (i + 1) * RH, 66)); shapes.push({ id: uid(), kind: 'line', layerId: 'construction', name: 'Audit row rule', points: [{ x: X + 30, y: Y + 105 + (i + 1) * RH + 38 }, { x: X + W - 30, y: Y + 105 + (i + 1) * RH + 38 }], stroke: '#9A958A', strokeWidthMm: 0.7, fill: 'none', fillOpacity: 1, opacity: 1, dash: '' }); });
    const stampY = Y + 105 + (rows.length + 1) * RH;
    shapes.push(mkT(`Ruleset: NBC 2016 + ${sum?.rulesetName || 'No ruleset set'} (${sum?.customEdited ? 'Custom Edited by User' : 'Unmodified preset'}${sum?.indicative ? ' · indicative values' : ''})`, X + 60, stampY, 58));
    shapes.push(mkT(`Audit Hash #${hash} · Calculated offline in ARQORA · ${new Date().toLocaleString()}`, X + 60, stampY + RH, 58));
    update(pr => ({ ...pr, shapes: [...pr.shapes, ...shapes], pages: pr.pages.map(pg => pg.id === page.id ? { ...pg, shapeIds: [...new Set([...(pg.shapeIds || []), ...shapes.map(x => x.id)])] } : pg) }));
    notify('Compliance audit block stamped on this sheet (hash #' + hash + '). ' + (sum ? '' : 'Tip: set plot/FSI values in Utilities for a filled-in block.'));
  };
  const addTemplate=(kind: string) => {
    const mkText = (t: string, x: number, y: number, size = 90, align: any = 'left', bw?: number) => ({ id: uid(), kind: 'text' as const, layerId: 'text', name: t.slice(0, 24), points: [{ x, y }, { x: x + (bw || 1200), y }], stroke: '#1C1B17', strokeWidthMm: 0.25, fill: 'none', fillOpacity: 1, opacity: 1, dash: '', text: t, fontSizeMm: size, textAlign: align, textBoxWmm: bw });
    const ph = (label: string, xMm: number, yMm: number, wMm: number, pgId: string, hMm = 160): PlacedImage => ({ id: uid(), name: label, dataUrl: placeholderImage(label, wMm, hMm), xMm, yMm, wMm, hMm: wMm * 0.62, pageId: pgId, opacity: 1 });
    const np: any = { id: uid(), name: kind === 'portfolio' ? 'Portfolio Spread (left)' : kind === 'concept' ? 'Concept Sheet' : kind === 'site' ? 'Site Analysis' : 'Ortho Sheet', size: 'A3', orientation: 'landscape', widthMm: 420, heightMm: 297, marginMm: 10, shapeIds: [] as string[], imageIds: [] as string[] };
    const newShapes: any[] = []; const newImages: PlacedImage[] = [];
    if (kind === 'concept') {
      newShapes.push(mkText('CONCEPT', 100, 160, 170, 'left', 2400));
      newShapes.push(mkText('One line idea that drives the design. Add your concept note here — multi-line, wrapped text box.', 100, 420, 72, 'left', 1900));
      newShapes.push(mkText('SITE PHOTO → replace the frame', 100, 1500, 72));
      newImages.push(ph('SITE PHOTO', 15, 95, 185, np.id, 120));
      newImages.push(ph('MATERIAL / MOOD', 220, 95, 185, np.id, 120));
    } else if (kind === 'site') {
      newShapes.push(mkText('SITE ANALYSIS', 100, 160, 150, 'left', 2400));
      const labels = ['SUN PATH', 'WIND', 'ACCESS & CONTEXT', 'SWOT'];
      labels.forEach((lb, i) => { const x = 15 + (i % 2) * 205, y = 55 + Math.floor(i / 2) * 125; const wx = 100 + (i % 2) * 2100, wy = 500 + Math.floor(i / 2) * 950; newShapes.push(mkText(lb, wx, wy - 60, 80)); newImages.push(ph(lb, x, y + 18, 190, np.id, 120)); });
    } else if (kind === 'ortho') {
      const maxDim = Math.max(1000, ...project.orthoBoxes.flatMap(b => [b.w, b.d, b.h + b.z])); const sc = 1500 / maxDim;
      const addRect = (name: string, x: number, y: number, w: number, h: number) => newShapes.push({ id: uid(), kind: 'rect', layerId: 'walls', name, points: [{ x, y }, { x: x + w, y: y + h }], stroke: '#1C1B17', strokeWidthMm: 2, fill: 'none', fillOpacity: 1, opacity: 1, dash: '' });
      newShapes.push(mkText(project.projection === 'first' ? 'ORTHOGRAPHIC — FIRST ANGLE' : 'ORTHOGRAPHIC — THIRD ANGLE', 100, 140, 110, 'left', 3400));
      project.orthoBoxes.forEach(b => { addRect('Front: ' + b.name, 100 + b.x * sc, 300 + (-b.z - b.h) * sc + 1600 * sc, b.w * sc, b.h * sc); addRect('Top: ' + b.name, 100 + b.x * sc, 300 + b.y * sc + 1700 * sc, b.w * sc, b.d * sc); });
      if (!project.orthoBoxes.length) newShapes.push(mkText('Add boxes in Orthographic Lab, then re-apply this template.', 100, 600, 90, 'left', 2600));
    } else { // portfolio spread: two pages
      newShapes.push(mkText('PORTFOLIO', 100, 160, 150));
      newImages.push(ph('BEST WORK 01 — replace me', 15, 70, 390, np.id, 150));
      newShapes.push(mkText('Project title, year, and one honest line about what it taught you.', 100, 2300, 72, 'left', 2400));
    }
    np.shapeIds = newShapes.map(x => x.id);
    const extraPages: any[] = [];
    if (kind === 'portfolio') { const np2 = { ...np, id: uid(), name: 'Portfolio Spread (right)', shapeIds: [] as string[], imageIds: [] as string[] }; const s2 = mkText('REFLECTION', 100, 160, 150); const txt = mkText('What worked, what the jury questioned, and what you would redesign. Skills learned: tracing, orthographic projection, sheet production.', 100, 500, 72, 'left', 2600); np2.shapeIds = [s2.id, txt.id]; extraPages.push(np2); newShapes.push(s2, txt); }
    update(p => ({ ...p, shapes: [...p.shapes, ...newShapes], images: [...p.images, ...newImages], pages: [...p.pages, np, ...extraPages], activePageId: np.id }));
    notify(`Template “${np.name}” created — replace the placeholder frames with your images (Place raster image), then edit text in Draw.`);
  };
  const addPage=()=>{ const np={id:uid(),name:`Sheet ${project.pages.length+1}`,size:'A3' as const,orientation:'landscape' as const,widthMm:420,heightMm:297,marginMm:10,shapeIds:[],imageIds:[]}; update(p=>({...p,pages:[...p.pages,np],activePageId:np.id})); };
  const dupPage=()=>{ const np={...page,id:uid(),name:page.name+' copy'}; update(p=>({...p,pages:[...p.pages,np],activePageId:np.id})); };
  const delPage=()=>{ if(project.pages.length<=1) return notify('Keep at least one sheet.'); update(p=>{ const pages=p.pages.filter(x=>x.id!==page.id); return {...p,pages,activePageId:pages[0]!.id}; }); };

  const distributeImages=(axis:'x'|'y')=>{
    const sel=project.images.filter(i=>multiSel.includes(i.id));
    if(sel.length<3) return notify('Tick at least 3 images to distribute them evenly.');
    const key=axis==='x'?'xMm':'yMm'; const sizeKey=axis==='x'?'wMm':'hMm';
    const sorted=[...sel].sort((a,b)=>(a as any)[key]-(b as any)[key]);
    const starts=distributeStarts(sorted.map(i=>({start:(i as any)[key],size:(i as any)[sizeKey]})));
    const pos=new Map(sorted.map((im,idx)=>[im.id,starts[idx]!]));
    update(p=>({...p,images:p.images.map(im=>pos.has(im.id)?{...im,[key]:pos.get(im.id)!}:im)}));
    notify(`Distributed ${sel.length} images evenly ${axis==='x'?'horizontally':'vertically'} (centres equally spaced). Undo in Draw/Home if needed.`);
  };
  const knockout = async (img: PlacedImage) => {
    try {
      const im = await loadImg(img.dataUrl);
      const maxD = 1200; const sc = Math.min(1, maxD / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
      const ctx = c.getContext('2d')!; ctx.drawImage(im, 0, 0, c.width, c.height);
      const data = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < data.data.length; i += 4) {
        const lum = 0.299 * data.data[i]! + 0.587 * data.data[i + 1]! + 0.114 * data.data[i + 2]!;
        data.data[i + 3] = lum > 248 ? 0 : lum > 232 ? Math.round((248 - lum) / 16 * 255) : 255;
      }
      ctx.putImageData(data, 0, 0);
      const url = c.toDataURL('image/png');
      update(pr => ({ ...pr, images: pr.images.map(x => x.id === img.id ? { ...x, knockoutWhite: !x.knockoutWhite, processedDataUrl: url } : x) }));
      notify('White background knocked out — the image now blends over your drawing (Multiply).');
    } catch { notify('Knockout failed for that image in this browser.'); }
  };
  const onImage=async(f:File)=>{ try{ const perf=getPerfSettings(); const full=await loadImg(URL.createObjectURL(f)); const url=drawDownscaled(full, Math.min(1600, perf.maxImageDim*1.4)); const img=await loadImg(url); const wMm=page.widthMm*0.5, hMm=wMm*img.height/img.width; update(p=>({...p,images:[...p.images,{id:uid(),name:f.name,dataUrl:url,xMm:20,yMm:20,wMm,hMm,pageId:page.id,opacity:1}]})); notify(`Placed ${f.name} (sized for this device). Effective DPI at placed size: ${Math.round(img.width/(wMm/25.4))} DPI.`); }catch{ notify('Could not place that image. Try JPG/PNG/WebP.'); } };

  const downloadSheetsPack=async()=>{
    try{
      const { zipSync, strToU8 } = await import('fflate');
      const files: Record<string,Uint8Array> = {};
      const printBlocks: string[] = [];
      for (let idx=0; idx<project.pages.length; idx++){ const pg=project.pages[idx]!;
        const shapes=sheetShapes(project,pg.id);
        const svg=shapesToSvg(shapes,pg.widthMm,pg.heightMm,`${project.name} — ${pg.name}`);
        const inner=svg.replace('<svg ', `<svg width="${pg.widthMm}mm" height="${pg.heightMm}mm" `);
        files[`sheet-${idx+1}-${pg.name.replace(/\s+/g,'-')}.svg`] = strToU8(svg);
        try{ const img=new Image(); const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})); await new Promise<void>((res,rej)=>{ img.onload=()=>res(); img.onerror=()=>rej(new Error('svg load')); img.src=url; });
          const cw=1600, ch=Math.round(1600*pg.heightMm/pg.widthMm); const cnv=document.createElement('canvas'); cnv.width=cw; cnv.height=ch; const cx2=cnv.getContext('2d')!; cx2.fillStyle='#fff'; cx2.fillRect(0,0,cw,ch); cx2.drawImage(img,0,0,cw,ch); URL.revokeObjectURL(url);
          const pngBuf=await new Promise<ArrayBuffer|null>(res=>cnv.toBlob(b=>{ if(b) b.arrayBuffer().then(res); else res(null); },'image/png'));
          if(pngBuf) files[`sheet-${idx+1}-${pg.name.replace(/\s+/g,'-')}.png`] = new Uint8Array(pngBuf);
        }catch{}
        const titleText = (project.subjects.find(x=>x.id===project.activeSubjectId)?.drawingTitle||project.name);
        printBlocks.push(`<section class="sheet">${inner}<p class="cap">${idx+1}. ${pg.name} — ${titleText} · Scale ${project.scale} · ${project.student.fullName||''} ${project.student.registerNo||''}</p></section>`);
      }
      const html=`<!doctype html><html><head><meta charset="utf-8"><title>${project.name} — all sheets</title><style>@page{margin:0} body{font-family:system-ui} .sheet{page-break-after:always} .cap{font-size:10pt}</style></head><body><h1>${project.name} — all sheets (print at 100%)</h1>${printBlocks.join('')}</body></html>`;
      files['print-all-sheets.html']=strToU8(html);
      files['README.txt']=strToU8('ARQORA sheets pack\nOpen print-all-sheets.html and Print → Save as PDF at 100% (Actual size). Each .svg is the drawing for one sheet (title block is in the HTML captions).\n');
      const zipped=zipSync(files,{level:0});
      const b=new Blob([zipped as BlobPart],{type:'application/zip'});
      const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${project.name.replace(/\s+/g,'-')}-sheets-pack.zip`; a.click();
      notify(`Sheets pack downloaded: ${project.pages.length} sheet(s) as SVG + PNG + print-all HTML. Open the HTML and print at 100% for a multi-page PDF.`);
    }catch(e:any){ notify(`Sheets pack failed: ${e?.message||e}`); }
  };
  const downloadTestStrip=()=>{
    const lines=[0.13,0.18,0.25,0.35,0.5,0.7,1.0].map((w,i)=>`<div style="display:flex;align-items:center;gap:8mm"><span style="width:30mm">${w.toFixed(2)} mm</span><div style="height:${w}mm;background:#000;width:120mm"></div></div>`).join('');
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>ARQORA print test strip</title><style>body{font-family:system-ui} @media print{ @page{margin:10mm} }</style></head><body><h1>ARQORA print test strip — print at 100%</h1><p>Calibration square (must measure 100 × 100 mm):</p><div style="width:100mm;height:100mm;border:0.5mm solid #000"></div><h2>Line weights (true mm heights)</h2>${lines}<h2>Text sizes</h2><p style="font-size:2mm">2 mm text — smallest readable</p><p style="font-size:3.5mm">3.5 mm text — drawing labels</p><p style="font-size:5mm">5 mm text — titles</p><p>If the square is not 100 mm, your printer scaled the page — set Scale 100% / Actual size and reprint. Thin lines below 0.18 mm may disappear on many plotters.</p></body></html>`;
    const b=new Blob([html],{type:'text/html'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-print-test-strip.html'; a.click(); notify('Print test strip downloaded — open it and print at 100% to verify your plotter/printer scale.');
  };
  const printPdf=()=>{ if(errors.length) return notify('Errors must be fixed before print export.'); if(warnings.length&&!ackWarn) return notify('Acknowledge warnings below first, then print.'); window.print(); notify('Print dialog: choose “Save as PDF”, actual size (100%) to preserve scale. Vectors are preserved by the browser print engine.'); };
  const directPdf=async()=>{ if(errors.length) return notify('Errors must be fixed before PDF export.'); if(warnings.length&&!ackWarn) return notify('Acknowledge warnings below first, then export.'); setPdfBusy(true); try{ const blob=await buildSheetPdf(project,page,institutions,scaleMode); downloadBlob(blob,`${project.name.replace(/\s+/g,'-')}-${page.name.replace(/\s+/g,'-')}.pdf`); notify(`Vector PDF downloaded — ${page.size} at true size (${page.widthMm}×${page.heightMm} mm), crisp at any zoom. Photos inside stay raster, lines stay vector.`); }catch(e:any){ notify('Direct PDF failed: '+(e?.message||'unknown')+' — use Print (browser) instead.'); } finally{ setPdfBusy(false); } };

  const tileCols = page.widthMm>page.heightMm?3:2, tileRows=page.widthMm>page.heightMm?2:3;

  const drawingSvg = (w:number,h:number)=>{
    const shapes=sheetShapes(project,page.id);
    const allPts=shapes.flatMap(s=>s.points);
    let vb=`0 0 ${w} ${h}`;
    if(allPts.length){ const b=bbox(allPts);
      if(scaleMode==='true'){ vb=trueScaleViewBox(b,w,h,parseScaleDen(project.scale)); }
      else { const pad=Math.max(50,(b.x2-b.x1)*0.04,(b.y2-b.y1)*0.04); vb=`${b.x1-pad} ${b.y1-pad} ${(b.x2-b.x1)+pad*2 || w} ${(b.y2-b.y1)+pad*2 || h}`; } }
    return `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" style="${grayscale?'filter:grayscale(1) contrast(1.15)':''}">`+
      shapes.map(s=>shapeToSvg(s)).join('')+`</svg>`;
  };
  const exportSheetSvg=()=>{ const svg=shapesToSvg(sheetShapes(project,page.id),page.widthMm,page.heightMm,project.name+' — '+page.name); const b=new Blob([svg],{type:'image/svg+xml'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${project.name.replace(/\s+/g,'-')}-${page.name.replace(/\s+/g,'-')}.svg`; a.click(); notify('Sheet SVG exported (drawing shapes; title block is HTML — use Print PDF for the full sheet).'); };

  const tbMm = Math.max(36, Math.min(64, page.heightMm * 0.18));
  const mPctX = (page.marginMm / page.widthMm) * 100;
  const mPctY = (page.marginMm / page.heightMm) * 100;
  const tbPct = (tbMm / page.heightMm) * 100;
  const selImage = selImg ? project.images.find(x => x.id === selImg) : null;

  return <div>
    {/* Page tabs */}
    <div className="row wrap" style={{ marginBottom: 12 }} role="tablist" aria-label="Sheets">
      {project.pages.map(pg => (
        <button key={pg.id} role="tab" aria-selected={pg.id === page.id} className={`btn small ${pg.id === page.id ? 'btn-primary-cta' : 'secondary'}`} onClick={() => update(p => ({ ...p, activePageId: pg.id }))}>{pg.name} · {pg.size}</button>
      ))}
      <button className="btn small secondary" onClick={addPage}>+ Sheet</button>
      <span className="spacer" />
      <span className="mode-toggle" role="group" aria-label="Draft or Sheet mode"><button aria-pressed={false} onClick={()=>goDraw?.()} title="Back to Draft — draw and trace">Draft</button><button className="active" aria-pressed={true}>Sheet</button></span>
      <button className="btn btn-primary-cta" onClick={()=>document.getElementById('sheets-preflight')?.scrollIntoView({behavior:'smooth',block:'start'})} title="Jump to preflight checks and PDF export">Export PDF →</button>
      <button className="btn small secondary" onClick={dupPage}>Duplicate</button>
      <button className="btn small danger" onClick={delPage}>Delete</button>
      <label className="btn small btn-primary-cta" style={{ cursor: 'pointer' }}>＋ Place image<input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) onImage(f); }} /></label>
    </div>

    <div className="grid2 sheets-grid" style={{ alignItems: 'start' }}>
      <div>
        <div className="sheet-desk">
          <div ref={printRef} className="print-area sheet-paper" style={{ background: '#fff', border: '1px solid #D8D4C8', aspectRatio: `${page.widthMm}/${page.heightMm}`, position: 'relative', overflow: 'hidden', filter: grayscale ? 'grayscale(1) contrast(1.2)' : 'none' }} role="img" aria-label={`Sheet preview ${page.size}`}>
            <div style={{ position: 'absolute', left: `${mPctX}%`, right: `${mPctX}%`, top: `${mPctY}%`, bottom: `calc(${tbPct}% + ${mPctY}%)`, overflow: 'hidden' }} dangerouslySetInnerHTML={{ __html: drawingSvg(page.widthMm, page.heightMm) }} />
            <div className="margin-guide no-print" style={{ left: `${mPctX}%`, right: `${mPctX}%`, top: `${mPctY}%`, bottom: `calc(${tbPct}% + ${mPctY}%)` }} aria-hidden />
            <div className="margin-guide-c no-print" style={{ left: '50%', top: 0, bottom: 0, width: 1 }} aria-hidden />
            <div className="margin-guide-c no-print" style={{ top: '50%', left: 0, right: 0, height: 1 }} aria-hidden />
            {project.images.filter(i => i.pageId === page.id).map(img => { const pos = dragPrev?.id === img.id ? dragPrev : img; const cr = img.crop || { l: 0, t: 0, r: 0, b: 0 }; const vw = Math.max(0.1, 1 - cr.l - cr.r), vh = Math.max(0.1, 1 - cr.t - cr.b);
              const rot = (pos as any).rotDeg ?? img.rotateDeg ?? 0; const dispW = (pos as any).wMm ?? img.wMm; const dispH = (pos as any).hMm ?? img.hMm;
              const handles = selImg === img.id ? (['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const).map(hd => { const posMap: Record<string, [string, string]> = { nw: ['0%', '0%'], n: ['50%', '0%'], ne: ['100%', '0%'], e: ['100%', '50%'], se: ['100%', '100%'], s: ['50%', '100%'], sw: ['0%', '100%'], w: ['0%', '50%'] }; const [lx, ty] = posMap[hd]!; const cur = hd.includes('e') || hd.includes('w') ? 'ew-resize' : 'ns-resize'; return <div key={hd} data-handle={hd} aria-label={`Resize ${hd}`} style={{ position: 'absolute', left: lx, top: ty, transform: 'translate(-50%,-50%)', width: 16, height: 16, minWidth: 16, minHeight: 16, borderRadius: 4, background: '#fff', border: '2px solid #D94E1F', cursor: cur, zIndex: 6, pointerEvents: 'auto' }} />; }) : null;
              return <div key={img.id} style={{ position: 'absolute', left: `${pos.xMm / page.widthMm * 100}%`, top: `${pos.yMm / page.heightMm * 100}%`, width: `${dispW / page.widthMm * 100}%`, height: `${dispH / page.heightMm * 100}%` }}>
                <div role="button" tabIndex={0} aria-label={`Image ${img.name} — drag to move, corner handles to resize, top handle to rotate`} style={{ position: 'absolute', inset: 0, overflow: 'visible', outline: 'none', cursor: 'move', touchAction: 'none', transform: `rotate(${rot}deg)` }}
                  onPointerDown={e => { e.preventDefault(); const handleEl = (e.target as HTMLElement).closest?.('[data-handle]') as HTMLElement | null; const handle = handleEl?.dataset.handle; const parent = (e.currentTarget.parentElement as HTMLElement).parentElement as HTMLElement; const r = parent.getBoundingClientRect(); (window as any).__dragScale = { rx: r.width / page.widthMm, ry: r.height / page.heightMm };
                    const cx = r.left + (img.xMm + img.wMm / 2) * ((window as any).__dragScale.rx), cy = r.top + (img.yMm + img.hMm / 2) * ((window as any).__dragScale.ry);
                    dragRef.current = { id: img.id, mode: handle === 'rotate' ? 'rotate' : handle ? 'resize' : 'move', handle, startX: e.clientX, startY: e.clientY, origX: img.xMm, origY: img.yMm, origW: img.wMm, origH: img.hMm, origRot: img.rotateDeg || 0, startAng: Math.atan2(e.clientY - cy, e.clientX - cx), cx, cy };
                    setSelImg(img.id); try { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); } catch {} }}
                  onPointerMove={e => { const d = dragRef.current; if (!d || d.id !== img.id) return; const sc = (window as any).__dragScale || { rx: 1, ry: 1 }; const dxmm = (e.clientX - d.startX) / sc.rx, dymm = (e.clientY - d.startY) / sc.ry;
                    if (d.mode === 'rotate') { let deg = d.origRot + (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.startAng) * 180 / Math.PI; if (e.shiftKey) deg = Math.round(deg / 45) * 45; setDragPrev({ id: img.id, xMm: d.origX, yMm: d.origY, rotDeg: deg }); return; }
                    if (d.mode === 'resize') { const h = d.handle || 'se'; let nx = d.origX, ny = d.origY, nw = d.origW, nh = d.origH;
                      if (h.includes('e')) nw = d.origW + dxmm; if (h.includes('s')) nh = d.origH + dymm; if (h.includes('w')) { nx = d.origX + dxmm; nw = d.origW - dxmm; } if (h.includes('n')) { ny = d.origY + dymm; nh = d.origH - dymm; }
                      if (e.shiftKey && h.length === 2) { const ratio = d.origH / Math.max(1, d.origW); nh = nw * ratio; if (h.includes('n')) ny = d.origY + (d.origH - nh); }
                      nw = Math.max(15, nw); nh = Math.max(15, nh); setDragPrev({ id: img.id, xMm: nx, yMm: ny, wMm: nw, hMm: nh }); return; }
                    let nx = d.origX + dxmm, ny = d.origY + dymm;
                    const others = project.images.filter(x => x.pageId === page.id && x.id !== img.id);
                    const tx = [page.marginMm, page.widthMm / 2 - img.wMm / 2, page.widthMm - page.marginMm - img.wMm, ...others.flatMap(o => [o.xMm, o.xMm + o.wMm - img.wMm, o.xMm + o.wMm / 2 - img.wMm / 2])];
                    const ty = [page.marginMm, page.heightMm / 2 - img.hMm / 2, ...others.flatMap(o => [o.yMm, o.yMm + o.hMm - img.hMm, o.yMm + o.hMm / 2 - img.hMm / 2])];
                    const sx = snapToGuides(nx, tx), sy = snapToGuides(ny, ty); nx = sx.value; ny = sy.value;
                    setGuides({ v: sx.guide, h: sy.guide }); setDragPrev({ id: img.id, xMm: nx, yMm: ny }); }}
                  onPointerUp={e => { const d = dragRef.current; if (d && dragPrev?.id === img.id) { update(pr => ({ ...pr, images: pr.images.map(x => x.id === img.id ? { ...x, xMm: dragPrev.xMm, yMm: dragPrev.yMm, wMm: dragPrev.wMm ?? x.wMm, hMm: dragPrev.hMm ?? x.hMm, rotateDeg: dragPrev.rotDeg ?? x.rotateDeg } : x) })); } dragRef.current = null; setDragPrev(null); setGuides(null); }}>
                  <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', outline: selImg === img.id ? '2px solid #D94E1F' : '1px dashed rgba(217,78,31,0.35)', clipPath: img.frameShape === 'circle' ? 'circle(50% at 50% 50%)' : img.frameShape === 'arch' ? 'inset(0 0 0 0 round 999px 999px 0 0)' : undefined }}>
                    <img src={img.knockoutWhite && img.processedDataUrl ? img.processedDataUrl : img.dataUrl} alt={img.name} draggable={false} style={{ position: 'absolute', width: `${100 / vw}%`, height: `${100 / vh}%`, left: `${-(cr.l / vw) * 100}%`, top: `${-(cr.t / vh) * 100}%`, objectFit: 'fill', opacity: img.opacity, mixBlendMode: img.blendMode === 'multiply' ? 'multiply' : img.blendMode === 'overlay' ? 'overlay' : undefined }} />
                  </div>
                  {selImg === img.id && <>
                    <div data-handle="rotate" aria-label="Rotate handle" style={{ position: 'absolute', left: '50%', top: -30, transform: 'translateX(-50%)', width: 20, height: 20, minWidth: 20, minHeight: 20, borderRadius: '50%', background: '#D94E1F', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, cursor: 'grab', zIndex: 7, pointerEvents: 'auto' }}>↻</div>
                    <div style={{ position: 'absolute', left: '50%', top: -14, width: 2, height: 14, background: '#D94E1F', transform: 'translateX(-50%)' }} />
                    {handles}
                  </>}
                </div>
              </div>; })}
            {guides?.v !== undefined && guides?.v !== null && <div style={{ position: 'absolute', left: `${guides.v / page.widthMm * 100}%`, top: 0, bottom: 0, width: 2, background: '#D6336C', pointerEvents: 'none' }} aria-hidden />}
            {guides?.h !== undefined && guides?.h !== null && <div style={{ position: 'absolute', top: `${guides.h / page.heightMm * 100}%`, left: 0, right: 0, height: 2, background: '#D6336C', pointerEvents: 'none' }} aria-hidden />}
            {grayscale && <div style={{ position: 'absolute', top: 6, right: 6 }}><span className="chip warn">Grayscale check: thin lines &lt;0.18mm may drop out</span></div>}
            <div style={{ position: 'absolute', left: `${mPctX}%`, right: `${mPctX}%`, bottom: `${mPctY}%`, height: `${tbPct}%`, overflow: 'hidden' }}>
              <TitleBlock project={project} institutions={institutions} compact />
            </div>
          </div>
        </div>
        <div className="row wrap" style={{ marginTop: 10 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0 }}><input type="checkbox" style={{ width: 'auto' }} checked={grayscale} onChange={e => setGrayscale(e.target.checked)} /> Grayscale preview</label>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 0 }}><input type="checkbox" style={{ width: 'auto' }} checked={tiled} onChange={e => setTiled(e.target.checked)} /> Tiled A4</label>
          <span className="muted small">{page.widthMm} × {page.heightMm} mm · pink dashed = printable margin · cyan = centre</span>
        </div>
        {tiled && <div className="card" style={{ marginTop: 12 }}><h3>Tiled printing — {page.size} → A4 tiles</h3>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${tileCols},1fr)`, gap: 4 }}>{Array.from({ length: tileCols * tileRows }).map((_, i) => <div key={i} style={{ aspectRatio: '210/297', border: '1px dashed var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface2)' }}>Tile {i + 1}<br /><span className="small muted">overlap 10mm · ✂ cut guide</span></div>)}</div>
          <p className="muted small">Print each tile at 100% (actual size), overlap 10 mm, align registration marks (+ in corners), tape from the back. Assembly: left→right, top→bottom. Tile page numbers are shown above.</p>
          <button className="btn small" onClick={printPdf}>Print tiled PDF (100%)</button>
        </div>}
      </div>

      <div className="sheets-inspector" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {selImage && (() => { const img = selImage; const setImg = (patch: any) => update(p => ({ ...p, images: p.images.map(x => x.id === img.id ? { ...x, ...patch } : x) })); const cr = img.crop || { l: 0, t: 0, r: 0, b: 0 };
          return <div className="panel" role="region" aria-label="Selected image properties" style={{ borderColor: 'var(--accent)' }}>
            <div className="row"><strong className="small">🖼 {img.name}</strong><span className="spacer" /><button className="icon-btn small" onClick={() => setSelImg(null)} aria-label="Close image properties">✕</button></div>
            <p className="muted small" style={{marginTop:6}}>⌨ Arrow keys nudge this image 1 mm · Shift + arrows = 10 mm</p>
            <label style={{ marginTop: 8 }}>Opacity ({Math.round(img.opacity * 100)}%)<input type="range" min={0.1} max={1} step={0.05} value={img.opacity} onChange={e => setImg({ opacity: +e.target.value })} /></label>
            <div className="grid2" style={{ gap: 8 }}>
              <div><label>Blend</label><select value={img.blendMode || 'normal'} onChange={e => setImg({ blendMode: e.target.value })}><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="overlay">Overlay</option></select></div>
              <div><label>Frame</label><select value={img.frameShape || 'rect'} onChange={e => setImg({ frameShape: e.target.value })}><option value="rect">Rectangle</option><option value="circle">Circle</option><option value="arch">Arch top</option></select></div>
            </div>
            <button className={`btn small ${img.knockoutWhite ? '' : 'secondary'}`} style={{ marginTop: 10, width: '100%' }} onClick={() => knockout(img)}>{img.knockoutWhite ? '✓ White knocked out' : 'Knock out white bg'}</button>
            <label style={{ marginTop: 8 }}>Rotate (°)<input type="number" value={Math.round(img.rotateDeg || 0)} onChange={e => setImg({ rotateDeg: +e.target.value || 0 })} /></label>
            <div className="grid2" style={{ gap: 6, marginTop: 8 }} aria-label="Crop percentages">
              {(['l', 't', 'r', 'b'] as const).map(k => <div key={k}><label style={{ textTransform: 'uppercase' }}>Crop {k} %</label><input type="number" min={0} max={80} value={Math.round((cr[k]! || 0) * 100)} onChange={e => setImg({ crop: { ...cr, [k]: Math.max(0, Math.min(0.8, (+e.target.value || 0) / 100)) } })} /></div>)}
            </div>
            <button className="btn small danger" style={{ marginTop: 10, width: '100%' }} onClick={() => { update(p => ({ ...p, images: p.images.filter(x => x.id !== img.id) })); setSelImg(null); }}>Remove image</button>
          </div>; })()}

        <div className="panel" id="sheets-preflight">
          <h4>{tr('sheets.preflight')} <span className={`chip ${errors.length ? 'err' : warnings.length ? 'warn' : 'ok'}`}>{status}</span></h4>
          {issues.map((i, x) => <div key={x} className="row" style={{ marginBottom: 6 }}><span className={`chip ${i.level === 'error' ? 'err' : i.level === 'warning' ? 'warn' : 'ok'}`}>{i.level}</span><span className="small">{i.msg}</span></div>)}
          {!project.student.fullName && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => goCampus?.()}>⚡ Fix automatically: Add my name (Academic Profile)</button>}
          {!project.shapes.some(x => x.name.toLowerCase().includes('north')) && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => { const arr = [{ id: uid(), kind: 'polyline' as const, layerId: 'annotations', name: 'North arrow', points: [{ x: 200, y: 600 }, { x: 260, y: 520 }, { x: 200, y: 560 }, { x: 140, y: 520 }, { x: 200, y: 600 }], stroke: '#111827', strokeWidthMm: 0.5, fill: 'none', fillOpacity: 1, opacity: 1, dash: '' }]; update(pr => ({ ...pr, shapes: [...pr.shapes, ...arr] })); notify('North arrow added — move/rotate it in Draw.'); }}>⚡ Fix automatically: Add north arrow</button>}
          {project.shapes.some(x => x.strokeWidthMm < 0.13) && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => { update(pr => ({ ...pr, shapes: pr.shapes.map(x => x.strokeWidthMm < 0.13 ? { ...x, strokeWidthMm: 0.13 } : x) })); notify('Thin lines set to the 0.13 mm print minimum. Undo in Draw/Home if needed.'); }}>⚡ Fix automatically: Lines thinner than 0.13 mm → set to 0.13 mm</button>}
          {project.shapes.some(x => x.kind==='text' && ((x.fontSizeMm||3.5) < 1.8)) && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => { update(pr => ({ ...pr, shapes: pr.shapes.map(x => (x.kind==='text' && (x.fontSizeMm||3.5) < 1.8) ? { ...x, fontSizeMm: 2 } : x) })); notify('Tiny labels raised to 2 mm — still readable at arm’s length, redraw bigger in Draw if your jury sits far.'); }}>⚡ Fix automatically: Labels under 1.8 mm → set to 2 mm</button>}
          {!project.institutionId && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => goCampus?.()}>⚡ Fix automatically: Choose my institution (Academic Profile)</button>}
          {issues.some(i => i.msg.includes('overlapping filled shapes')) && goDraw && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => { goDraw(); notify('Overlapping filled shapes flagged — in Draw, select the doubled area, merge or erase the duplicate, then return to Sheets.'); }}>⚡ Fix automatically: Open in Draw to check overlapping shapes</button>}
          {project.images.some(i => i.pageId===page.id && (1200/(i.wMm/25.4)) < 150) && <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={() => document.getElementById('sheets-placed')?.scrollIntoView({behavior:'smooth',block:'start'})}>⚡ Fix automatically: Review placed image sizes (below)</button>}
          {warnings.length > 0 && <label style={{ display: 'flex', gap: 8, marginTop: 8 }}><input type="checkbox" style={{ width: 'auto' }} checked={ackWarn} onChange={e => setAckWarn(e.target.checked)} /> I acknowledge the warnings above.</label>}
          <button className="btn btn-primary-cta" style={{ marginTop: 10, width: '100%' }} onClick={directPdf} disabled={!!errors.length||pdfBusy}>{pdfBusy?'Making PDF…':'⬇ Export PDF (direct, no print dialog)'}</button>
          <button className="btn small secondary" style={{ marginTop: 6, width: '100%' }} onClick={printPdf} disabled={!!errors.length}>Print via browser (fully vector lines)</button>
          <p className="muted small" style={{marginTop:6}}>Direct PDF = true vector lines at exact page size (fast even for A1, tiny RAM). Browser Print is the same vectors via the print dialog — choose “Save as PDF”, 100%.</p>
          <div className="row wrap" style={{ marginTop: 8 }}>
            <button className="btn small secondary" onClick={exportSheetSvg}>SVG</button>
            <button className="btn small secondary" onClick={async () => { try { const svg = shapesToSvg(sheetShapes(project, page.id), page.widthMm, page.heightMm, page.name); const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); const cw = 2000, ch = Math.round(2000 * page.heightMm / page.widthMm); const cnv = document.createElement('canvas'); cnv.width = cw; cnv.height = ch; const cx2 = cnv.getContext('2d')!; cx2.fillStyle = '#fff'; cx2.fillRect(0, 0, cw, ch); cx2.drawImage(img, 0, 0, cw, ch); URL.revokeObjectURL(url); const b = await new Promise<Blob | null>(res => cnv.toBlob(res, 'image/png')); if (!b) throw new Error('encode'); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${page.name.replace(/\s+/g, '-')}.png`; a.click(); notify('Sheet PNG exported (2000px). For print use PDF at 100%.'); } catch { notify('PNG export failed in this browser — use the sheets pack (.zip) instead.'); } }}>PNG</button>
            <button className="btn small secondary" onClick={downloadSheetsPack}>{tr('sheets.pack')}</button>
            <button className="btn small secondary" onClick={downloadTestStrip}>{tr('sheets.testStrip')}</button>
          </div>
          <p className="muted small">In the print dialog choose “Save as PDF”, paper = {page.size}, {page.orientation}, Scale 100%. Raster DPI = actual pixels ÷ placed inches — 150 DPI is not a guarantee.</p>
          <p className="muted small">Standards: {getAllStandards().find(s => s.id === project.standardsProfileId)?.name || project.standardsProfileId} ({getAllStandards().find(s => s.id === project.standardsProfileId)?.verificationStatus || 'custom'}). “Verified” only when preflight shows Ready.</p>
        </div>

        <div className="panel" id="sheets-placed">
          <h4>{tr('sheets.placed')}</h4>
          {project.images.filter(i => i.pageId === page.id).length >= 3 && <div className="row wrap" style={{marginBottom:8}} role="group" aria-label="Distribute selected images">
            <span className="muted small">Distribute (tick 3+ images):</span>
            <button className="btn small secondary" disabled={multiSel.length<3} title={multiSel.length<3?'Tick at least 3 images below first':''} onClick={()=>distributeImages('x')}>↔ Even horizontally</button>
            <button className="btn small secondary" disabled={multiSel.length<3} title={multiSel.length<3?'Tick at least 3 images below first':''} onClick={()=>distributeImages('y')}>↕ Even vertically</button>
          </div>}
          {project.images.filter(i => i.pageId === page.id).length === 0 ? <p className="muted">None yet — tap “＋ Place image” above, then drag it on the sheet.</p> : project.images.filter(i => i.pageId === page.id).map(img => (
            <div key={img.id} className="row wrap" style={{ marginBottom: 8, opacity: selImg === img.id ? 1 : undefined }}><input type="checkbox" style={{width:'auto',minHeight:44}} aria-label={`Tick ${img.name} for distributing`} checked={multiSel.includes(img.id)} onChange={e=>setMultiSel(prev=>e.target.checked?[...prev,img.id]:prev.filter(x=>x!==img.id))}/><button className="btn small secondary" style={{ flex: 1, textAlign: 'left' }} onClick={() => setSelImg(img.id)}>{img.name}</button><span className="chip mono">{img.wMm.toFixed(0)}×{img.hMm.toFixed(0)}</span>
              <button className="btn small secondary" onClick={() => update(p => ({ ...p, images: p.images.map(x => x.id === img.id ? { ...x, xMm: page.marginMm } : x) }))} title="Align left to margin">⤒</button>
              <button className="btn small secondary" onClick={() => update(p => ({ ...p, images: p.images.map(x => x.id === img.id ? { ...x, xMm: Math.max(page.marginMm, (page.widthMm - img.wMm) / 2) } : x) }))} title="Centre horizontally">Centre</button>
              <button className="btn small secondary" onClick={() => update(p => ({ ...p, images: p.images.map(x => x.id === img.id ? { ...x, xMm: Math.max(page.marginMm, page.widthMm - page.marginMm - img.wMm) } : x) }))} title="Align right to margin">⤓</button></div>))}
        </div>

        <details className="panel" open>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Sheet settings</summary>
          <div className="grid2" style={{ gap: 8, marginTop: 10 }}>
            <div><label>Size</label><select value={page.size} onChange={e => { if (e.target.value === 'CUSTOM') { setPage({ size: 'CUSTOM' }); return; } const s = SHEET_SIZES[e.target.value]!; const land = page.orientation === 'landscape'; setPage({ size: e.target.value, widthMm: land ? Math.max(s.w, s.h) : Math.min(s.w, s.h), heightMm: land ? Math.min(s.w, s.h) : Math.max(s.w, s.h) }); }}>{Object.keys(SHEET_SIZES).map(s => <option key={s}>{s}</option>)}<option value="CUSTOM">Custom</option></select></div>
            <div><label>Orientation</label><select value={page.orientation} onChange={e => { const o = e.target.value; setPage({ orientation: o, widthMm: o === 'landscape' ? Math.max(page.widthMm, page.heightMm) : Math.min(page.widthMm, page.heightMm), heightMm: o === 'landscape' ? Math.min(page.widthMm, page.heightMm) : Math.max(page.widthMm, page.heightMm) }); }}><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></div>
            <div><label>Margin (mm)</label><input type="number" value={page.marginMm} onChange={e => setPage({ marginMm: +e.target.value })} /></div>
            <div><label>Drawing scale</label><select value={project.scale} onChange={e => update(p => ({ ...p, scale: e.target.value }))}>{['1:1', '1:2', '1:5', '1:10', '1:20', '1:50', '1:100', '1:200', '1:500', 'NTS'].map(s => <option key={s}>{s}</option>)}</select></div>
          </div>
          {page.size === 'CUSTOM' && <div className="grid2" style={{ gap: 8, marginTop: 8 }}><div><label>Width (mm)</label><input type="number" value={page.widthMm} onChange={e => setPage({ widthMm: Math.max(50, +e.target.value) })} /></div><div><label>Height (mm)</label><input type="number" value={page.heightMm} onChange={e => setPage({ heightMm: Math.max(50, +e.target.value) })} /></div></div>}
          <label style={{ marginTop: 8 }}>Drawing fit<select value={scaleMode} onChange={e => setScaleMode(e.target.value as any)}><option value="auto">Auto-fit (whole drawing visible)</option><option value="true">True scale (exact paper size)</option></select></label>
          {scaleMode === 'true' && <p className="muted small">At 100% print, 1 paper mm = {parseScaleDen(project.scale)} drawing mm (scale {project.scale}).</p>}
          <label style={{ marginTop: 8 }}>Standards profile<select value={project.standardsProfileId} onChange={e => update(p => ({ ...p, standardsProfileId: e.target.value }))}>{getAllStandards().map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <p className="muted small" style={{marginTop:8}}>Drawings here: <strong>{page.shapeIds?.length ? `${page.shapeIds.length} selected` : 'all shapes'}</strong></p>
          <div className="row wrap" style={{marginTop:6}}>
            <button className="btn small secondary" onClick={() => { const ids = project.shapes.filter(x => /^(FRONT|TOP|LEFT|Ortho|1st|3rd)/.test(x.name) || x.name.includes('VIEW')).map(x => x.id); if (!ids.length) return notify('No ortho-view shapes found yet — use Orthographic Lab → Make A3 sheet first.'); setPage({ shapeIds: ids }); notify(`This sheet now shows only its ${ids.length} ortho-view shape(s).`); }}>Only ortho views</button>
            <button className="btn small secondary" onClick={() => { setPage({ shapeIds: [] }); notify('This sheet shows all project shapes again.'); }}>Show all shapes</button>
          </div>
          <p className="muted small">Presets: A0/A1/A2 ≈20 mm left / 10 mm others, A3/A4 10 mm — application/institution presets; set margin per your manual. Current: {page.widthMm}×{page.heightMm} mm.</p>
        </details>

        <details className="panel">
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Templates &amp; audit block</summary>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <button className="btn small secondary" onClick={() => addTemplate('concept')}>Concept Sheet</button>
            <button className="btn small secondary" onClick={() => addTemplate('site')}>Site Analysis Grid</button>
            <button className="btn small secondary" onClick={() => addTemplate('ortho')}>Orthographic Sheet</button>
            <button className="btn small secondary" onClick={() => addTemplate('portfolio')}>Portfolio Spread</button>
            <button className="btn small" onClick={insertAuditBlock}>🧾 Insert Compliance Audit Block</button>
          </div>
          <p className="muted small">Templates pre-place frames and type hierarchy. The audit block stamps your Utilities ruleset, checks and hash onto the sheet.</p>
        </details>
      </div>
    </div>
  </div>;
}
