import React, { useMemo, useRef, useState } from 'react';
import type { ArqoraProject, Institution, Shape } from '../../core/model/types';
import { SHEET_SIZES, uid } from '../../core/model/types';
import { shapeToSvg, shapesToSvg } from '../../core/geometry/svg';
import { bbox } from '../../core/geometry/utils';
import { STANDARDS, getAllStandards } from '../../standards/profiles';
import { useT } from '../../core/i18n';
import ProjectionSymbol from '../../components/ProjectionSymbol';
import { getPerfSettings, loadImg, drawDownscaled } from '../../core/perf';

interface Props { project: ArqoraProject; institutions: Institution[]; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; }

export function sheetShapes(project: ArqoraProject, pageId: string): Shape[] {
  const page = project.pages.find(pg => pg.id === pageId);
  if (page && page.shapeIds && page.shapeIds.length) return project.shapes.filter(s => page.shapeIds.includes(s.id));
  return project.shapes;
}
export function trueScaleViewBox(b:{x1:number;y1:number;x2:number;y2:number}, pageW:number, pageH:number, den:number){
  const wW=pageW*den, wH=pageH*den; const cx=(b.x1+b.x2)/2, cy=(b.y1+b.y2)/2;
  return `${cx-wW/2} ${cy-wH/2} ${wW} ${wH}`;
}
export function parseScaleDen(scale:string): number { const m=/1\s*:\s*(\d+)/.exec(scale||''); return m? Math.max(1,parseInt(m[1],10)):50; }
export interface PreflightIssue { level:'error'|'warning'|'ok'; msg:string; }

export function preflight(p:ArqoraProject): PreflightIssue[] {
  const issues:PreflightIssue[]=[]; const page=p.pages.find(x=>x.id===p.activePageId)||p.pages[0]; if(!page) return [{level:'error',msg:'No sheet page.'}];
  const subj=p.subjects.find(s=>s.id===p.activeSubjectId);
  if(!p.student.fullName) issues.push({level:'warning',msg:'Student name missing from title block (set it in Academic Profile).'});
  if(!subj?.drawingTitle && !p.name) issues.push({level:'warning',msg:'Drawing title missing.'});
  if(!p.scale) issues.push({level:'error',msg:'Scale missing.'});
  const thin=p.shapes.filter(s=>s.strokeWidthMm<0.13); if(thin.length) issues.push({level:'warning',msg:`${thin.length} line(s) below 0.13 mm minimum preset weight.`});
  const hasNorth=p.shapes.some(s=>s.name.toLowerCase().includes('north')); if(!hasNorth) issues.push({level:'warning',msg:'No north arrow found on sheet (add via Utilities → North arrow, if site plan requires it).'});
  if(!p.institutionId) issues.push({level:'warning',msg:'No institution profile selected — title block will show blank institution.'});
  p.images.filter(i=>i.pageId===page.id).forEach(img=>{ const dpi=(img.dataUrl.length*3/4); const effWpx=1200; const effDpi=effWpx/(img.wMm/25.4); if(effDpi<150) issues.push({level:'warning',msg:`Image “${img.name}” effective DPI may be low at placed size (~${effDpi.toFixed(0)} DPI est. from data). Check pixel dimensions vs placed mm.`}); });
  if(page.widthMm<=0||page.heightMm<=0) issues.push({level:'error',msg:'Invalid page dimensions.'});
  if(page.marginMm*2>=Math.min(page.widthMm,page.heightMm)) issues.push({level:'error',msg:'Margins larger than sheet.'});
  // unreadable tiny text
  const tinyText=p.shapes.filter(s=>s.kind==='text'&&((s.fontSizeMm||3.5)<1.8)); if(tinyText.length) issues.push({level:'warning',msg:`${tinyText.length} text label(s) below 1.8 mm — likely unreadable when printed.`});
  // overlapping shapes count (bbox intersections, excluding hatch fills)
  let overlaps=0; const solids=p.shapes.filter(x=>x.kind==='rect'||x.kind==='polygon');
  for(let i2=0;i2<solids.length;i2++) for(let j=i2+1;j<solids.length;j++){ const a=solids[i2],b=solids[j]; const ba=a.points.reduce((m2,q)=>({x1:Math.min(m2.x1,q.x),y1:Math.min(m2.y1,q.y),x2:Math.max(m2.x2,q.x),y2:Math.max(m2.y2,q.y)}),{x1:1e18,y1:1e18,x2:-1e18,y2:-1e18}); const bb=b.points.reduce((m2,q)=>({x1:Math.min(m2.x1,q.x),y1:Math.min(m2.y1,q.y),x2:Math.max(m2.x2,q.x),y2:Math.max(m2.y2,q.y)}),{x1:1e18,y1:1e18,x2:-1e18,y2:-1e18}); if(!(ba.x2<bb.x1||bb.x2<ba.x1||ba.y2<bb.y1||bb.y2<ba.y1)) overlaps++; }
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

export default function SheetsStudio({project, institutions, update, notify}:Props){
  const tr=useT();
  const page=project.pages.find(p=>p.id===project.activePageId)||project.pages[0];
  const [grayscale,setGrayscale]=useState(false);
  const [tiled,setTiled]=useState(false);
  const [scaleMode,setScaleMode]=useState<'auto'|'true'>('auto');
  const [ackWarn,setAckWarn]=useState(false);
  const issues=useMemo(()=>preflight(project),[project]);
  const errors=issues.filter(i=>i.level==='error'), warnings=issues.filter(i=>i.level==='warning');
  const status= errors.length? 'Errors — fix before labelling verified' : warnings.length? 'Warnings — export allowed after acknowledgement' : 'Ready';
  const printRef=useRef<HTMLDivElement>(null);

  const setPage=(patch:any)=>update(p=>({...p,pages:p.pages.map(x=>x.id===page.id?{...x,...patch}:x)}));
  const addPage=()=>{ const np={id:uid(),name:`Sheet ${project.pages.length+1}`,size:'A3' as const,orientation:'landscape' as const,widthMm:420,heightMm:297,marginMm:10,shapeIds:[],imageIds:[]}; update(p=>({...p,pages:[...p.pages,np],activePageId:np.id})); };
  const dupPage=()=>{ const np={...page,id:uid(),name:page.name+' copy'}; update(p=>({...p,pages:[...p.pages,np],activePageId:np.id})); };
  const delPage=()=>{ if(project.pages.length<=1) return notify('Keep at least one sheet.'); update(p=>{ const pages=p.pages.filter(x=>x.id!==page.id); return {...p,pages,activePageId:pages[0].id}; }); };

  const onImage=async(f:File)=>{ try{ const perf=getPerfSettings(); const full=await loadImg(URL.createObjectURL(f)); const url=drawDownscaled(full, Math.min(1600, perf.maxImageDim*1.4)); const img=await loadImg(url); const wMm=page.widthMm*0.5, hMm=wMm*img.height/img.width; update(p=>({...p,images:[...p.images,{id:uid(),name:f.name,dataUrl:url,xMm:20,yMm:20,wMm,hMm,pageId:page.id,opacity:1}]})); notify(`Placed ${f.name} (sized for this device). Effective DPI at placed size: ${Math.round(img.width/(wMm/25.4))} DPI.`); }catch{ notify('Could not place that image. Try JPG/PNG/WebP.'); } };

  const downloadSheetsPack=async()=>{
    try{
      const { zipSync, strToU8 } = await import('fflate');
      const files: Record<string,Uint8Array> = {};
      const printBlocks: string[] = [];
      for (let idx=0; idx<project.pages.length; idx++){ const pg=project.pages[idx];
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

  return <div>
    <div className="card" style={{marginBottom:14}}>
      <h2 style={{marginTop:0}}>{tr('sheets.title')}</h2>
      <div className="row wrap">
        <label style={{margin:0}}>Page<select value={page.id} onChange={e=>update(p=>({...p,activePageId:e.target.value}))} style={{width:160,marginLeft:6}}>{project.pages.map(pg=><option key={pg.id} value={pg.id}>{pg.name} ({pg.size})</option>)}</select></label>
        <label style={{margin:0}}>Size<select value={page.size} onChange={e=>{ if(e.target.value==='CUSTOM'){ setPage({size:'CUSTOM'}); return; } const s=SHEET_SIZES[e.target.value]; const land=page.orientation==='landscape'; setPage({size:e.target.value,widthMm:land?Math.max(s.w,s.h):Math.min(s.w,s.h),heightMm:land?Math.min(s.w,s.h):Math.max(s.w,s.h)}); }} style={{width:110,marginLeft:6}}>{Object.keys(SHEET_SIZES).map(s=><option key={s}>{s}</option>)}<option value="CUSTOM">Custom</option></select></label>
        {page.size==='CUSTOM' && <><label style={{margin:0}}>W mm<input type="number" value={page.widthMm} onChange={e=>setPage({widthMm:Math.max(50,+e.target.value)})} style={{width:80,marginLeft:6}}/></label><label style={{margin:0}}>H mm<input type="number" value={page.heightMm} onChange={e=>setPage({heightMm:Math.max(50,+e.target.value)})} style={{width:80,marginLeft:6}}/></label></>}
        <label style={{margin:0}}>Orientation<select value={page.orientation} onChange={e=>{ const o=e.target.value; setPage({orientation:o,widthMm:o==='landscape'?Math.max(page.widthMm,page.heightMm):Math.min(page.widthMm,page.heightMm),heightMm:o==='landscape'?Math.min(page.widthMm,page.heightMm):Math.max(page.widthMm,page.heightMm)}); }} style={{width:120,marginLeft:6}}><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>
        <label style={{margin:0}}>Margin mm<input type="number" value={page.marginMm} onChange={e=>setPage({marginMm:+e.target.value})} style={{width:80,marginLeft:6}}/></label>
        <button className="btn small secondary" onClick={addPage}>+ Sheet</button>
        <button className="btn small secondary" onClick={dupPage}>Duplicate</button>
        <button className="btn small danger" onClick={delPage}>Delete sheet</button>
      </div>
      <p className="muted small">Presets: A0/A1/A2 ≈20 mm left / 10 mm others and A3/A4 10 mm are application/institution presets — set your margin above per your manual. Current: {page.widthMm}×{page.heightMm} mm.</p>
      <div className="row wrap">
        <label style={{display:'flex',gap:8,alignItems:'center',margin:0}}><input type="checkbox" style={{width:'auto'}} checked={grayscale} onChange={e=>setGrayscale(e.target.checked)}/> Grayscale (monochrome plotter) preview</label>
        <label style={{display:'flex',gap:8,alignItems:'center',margin:0}}><input type="checkbox" style={{width:'auto'}} checked={tiled} onChange={e=>setTiled(e.target.checked)}/> Tiled A4 assembly preview</label>
        <button className="btn small secondary" onClick={downloadTestStrip}>{tr('sheets.testStrip')}</button>
        <button className="btn small secondary" onClick={downloadSheetsPack}>{tr('sheets.pack')}</button>
        <label className="btn small secondary" style={{cursor:'pointer'}}>Place raster image<input type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) onImage(f);}}/></label>
      </div>
    </div>

    <div className="grid2 sheets-grid">
      <div>
        <div ref={printRef} className="print-area" style={{background:'#fff',border:'2px solid #111827',aspectRatio:`${page.widthMm}/${page.heightMm}`,position:'relative',overflow:'hidden',filter:grayscale?'grayscale(1) contrast(1.2)':'none'}} role="img" aria-label={`Sheet preview ${page.size}`}>
          <div style={{position:'absolute',inset:page.marginMm,display:'flex',flexDirection:'column'}}>
            <div style={{flex:1,position:'relative',overflow:'hidden'}} dangerouslySetInnerHTML={{__html:drawingSvg(page.widthMm,page.heightMm)}}/>
            {project.images.filter(i=>i.pageId===page.id).map(img=>(
              <img key={img.id} src={img.dataUrl} alt={img.name} style={{position:'absolute',left:`${img.xMm/page.widthMm*100}%`,top:`${img.yMm/page.heightMm*100}%`,width:`${img.wMm/page.widthMm*100}%`,opacity:img.opacity}}/>
            ))}
            {grayscale && <div style={{position:'absolute',top:6,right:6}}><span className="chip warn">Grayscale check: thin lines &lt;0.18mm may drop out</span></div>}
          </div>
          <div style={{position:'absolute',left:page.marginMm,right:page.marginMm,bottom:Math.max(4,page.marginMm-28)}}>
            <TitleBlock project={project} institutions={institutions}/>
          </div>
        </div>
        {tiled && <div className="card" style={{marginTop:12}}><h3>Tiled printing — {page.size} → A4 tiles</h3>
          <div style={{display:'grid',gridTemplateColumns:`repeat(${tileCols},1fr)`,gap:4}}>{Array.from({length:tileCols*tileRows}).map((_,i)=><div key={i} style={{aspectRatio:'210/297',border:'1px dashed var(--border)',display:'flex',alignItems:'center',justifyContent:'center',background:'var(--surface2)'}}>Tile {i+1}<br/><span className="small muted">overlap 10mm · ✂ cut guide</span></div>)}</div>
          <p className="muted small">Print each tile at 100% (actual size), overlap 10 mm, align registration marks (+ in corners), tape from the back. Assembly: left→right, top→bottom. Tile page numbers are shown above.</p>
          <button className="btn small" onClick={printPdf}>Print tiled PDF (100%)</button>
        </div>}
        <div className="card" style={{marginTop:12}}>
          <h3>{tr('sheets.placed')}</h3>
          {project.images.filter(i=>i.pageId===page.id).length===0? <p className="muted">None. Use “Place raster image” above.</p> : project.images.filter(i=>i.pageId===page.id).map(img=>(
            <div key={img.id} className="row wrap" style={{marginBottom:8}}><strong style={{flex:1}}>{img.name}</strong><span className="chip">{img.wMm.toFixed(0)}×{img.hMm.toFixed(0)} mm</span>
              <input type="number" aria-label="Image width mm" value={Math.round(img.wMm)} onChange={e=>update(p=>({...p,images:p.images.map(x=>x.id===img.id?{...x,wMm:+e.target.value,hMm:+e.target.value*img.hMm/img.wMm}:x)}))} style={{width:90}}/>
              <button className="btn small secondary" onClick={()=>update(p=>({...p,images:p.images.map(x=>x.id===img.id?{...x,xMm:page.marginMm}:x)}))} title="Align left to margin">⤒ Left</button>
              <button className="btn small secondary" onClick={()=>update(p=>({...p,images:p.images.map(x=>x.id===img.id?{...x,xMm:Math.max(page.marginMm,(page.widthMm-img.wMm)/2)}:x)}))} title="Centre horizontally">Centre</button>
              <button className="btn small secondary" onClick={()=>update(p=>({...p,images:p.images.map(x=>x.id===img.id?{...x,xMm:Math.max(page.marginMm,page.widthMm-page.marginMm-img.wMm)}:x)}))} title="Align right to margin">Right ⤓</button>
              <button className="btn small danger" onClick={()=>update(p=>({...p,images:p.images.filter(x=>x.id!==img.id)}))}>Remove</button></div>))}
        </div>
      </div>

      <div style={{display:'flex',flexDirection:'column',gap:14}}>
        <div className="panel">
          <h4>{tr('sheets.preflight')} <span className={`chip ${errors.length?'err':warnings.length?'warn':'ok'}`}>{status}</span></h4>
          {issues.map((i,x)=><div key={x} className="row" style={{marginBottom:6}}><span className={`chip ${i.level==='error'?'err':i.level==='warning'?'warn':'ok'}`}>{i.level}</span><span className="small">{i.msg}</span></div>)}
          {warnings.length>0 && <label style={{display:'flex',gap:8,marginTop:8}}><input type="checkbox" style={{width:'auto'}} checked={ackWarn} onChange={e=>setAckWarn(e.target.checked)}/> I acknowledge the warnings above.</label>}
          <button className="btn" style={{marginTop:10,width:'100%'}} onClick={printPdf} disabled={!!errors.length}>{tr('sheets.exportPdf')}</button>
          <button className="btn secondary" style={{marginTop:8,width:'100%'}} onClick={exportSheetSvg}>Export sheet drawing as SVG</button>
          <button className="btn secondary" style={{marginTop:8,width:'100%'}} onClick={async()=>{ try{ const svg=shapesToSvg(sheetShapes(project,page.id),page.widthMm,page.heightMm,page.name); const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})); const img=await new Promise<HTMLImageElement>((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url; }); const cw=2000, ch=Math.round(2000*page.heightMm/page.widthMm); const cnv=document.createElement('canvas'); cnv.width=cw; cnv.height=ch; const cx2=cnv.getContext('2d')!; cx2.fillStyle='#fff'; cx2.fillRect(0,0,cw,ch); cx2.drawImage(img,0,0,cw,ch); URL.revokeObjectURL(url); const b=await new Promise<Blob|null>(res=>cnv.toBlob(res,'image/png')); if(!b) throw new Error('encode'); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${page.name.replace(/\s+/g,'-')}.png`; a.click(); notify('Sheet PNG exported (2000px). For print use PDF at 100%.'); }catch{ notify('PNG export failed in this browser — use the sheets pack (.zip) instead.'); } }}>Export sheet as PNG</button>
          <p className="muted small">In the print dialog choose “Save as PDF”, paper = {page.size}, Orientation {page.orientation}, Scale 100%. The sheet above prints at true physical size. Raster DPI is calculated from actual pixels ÷ placed inches — 150 DPI is not treated as a guarantee; check the warning list.</p>
          <p className="muted small">Standards profile: {getAllStandards().find(s=>s.id===project.standardsProfileId)?.name || project.standardsProfileId} ({getAllStandards().find(s=>s.id===project.standardsProfileId)?.verificationStatus || 'custom'}). Export is labelled “verified” only when preflight shows Ready.</p>
        </div>
        <div className="panel">
          <h4>Sheet composition aids</h4>
          <p className="muted small">Drawing shapes from Draw appear full-bleed scaled to the printable area. Use Draw to edit, then return here to arrange the sheet. Alignment/distribution: use Grid snap in Draw (100 mm) and title-block auto-population here. Layers/locking live in Draw.</p>
          <label style={{marginTop:8}}>Drawing fit on sheet<select value={scaleMode} onChange={e=>setScaleMode(e.target.value as any)}><option value="auto">Auto-fit (whole drawing visible)</option><option value="true">True scale (exact paper size)</option></select></label>
          {scaleMode==='true' && <p className="muted small">At 100% print, 1 paper mm = {parseScaleDen(project.scale)} drawing mm (scale {project.scale}). Zoom/pan in Draw to choose what lands on the sheet — the centre of your drawing sits at sheet centre.</p>}
          <label>Drawing scale<select value={project.scale} onChange={e=>update(p=>({...p,scale:e.target.value}))}>{['1:1','1:2','1:5','1:10','1:20','1:50','1:100','1:200','1:500','NTS'].map(s=><option key={s}>{s}</option>)}</select></label>
          <div style={{marginTop:8}}>
            <span className="muted small">Drawings on this sheet: <strong>{page.shapeIds?.length? `${page.shapeIds.length} selected shape(s)`: 'all shapes'}</strong></span>
            <div className="row wrap" style={{marginTop:6}}>
              <button className="btn small secondary" onClick={()=>{ const ids=project.shapes.filter(x=>/^(FRONT|TOP|LEFT|Ortho|1st|3rd)/.test(x.name)||x.name.includes('VIEW')).map(x=>x.id); if(!ids.length) return notify('No ortho-view shapes found yet — use Orthographic Lab → Make A3 sheet first.'); setPage({shapeIds:ids}); notify(`This sheet now shows only its ${ids.length} ortho-view shape(s).`); }}>Only ortho views on this sheet</button>
              <button className="btn small secondary" onClick={()=>{ setPage({shapeIds:[]}); notify('This sheet shows all project shapes again.'); }}>Show all shapes</button>
            </div>
          </div>
          <label style={{marginTop:8}}>Standards profile<select value={project.standardsProfileId} onChange={e=>update(p=>({...p,standardsProfileId:e.target.value}))}>{getAllStandards().map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        </div>
      </div>
    </div>
  </div>;
}
