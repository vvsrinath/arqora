import React, { useEffect, useRef, useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';
import { uid } from '../../core/model/types';
import { exportReview, simpleHash } from '../../core/storage/arch';
import { shapeToSvg } from '../../core/geometry/svg';
import { bbox } from '../../core/geometry/utils';
import type { JuryCriterion } from '../../core/model/types';
export const DEFAULT_RUBRIC: JuryCriterion[] = [
  { name:'Concept & clarity', max:20, score:0 }, { name:'Drawing accuracy', max:20, score:0 },
  { name:'Orthographic correctness', max:20, score:0 }, { name:'Presentation sheet', max:20, score:0 },
  { name:'Viva answers', max:20, score:0 },
];
export function computeRubric(crit: JuryCriterion[]): { total:number; maxTotal:number; percent:number; grade:string } {
  const total = crit.reduce((a,c)=>a+Math.max(0,Math.min(c.max||0,c.score||0)),0);
  const maxTotal = crit.reduce((a,c)=>a+(c.max||0),0);
  const percent = maxTotal? Math.round(total/maxTotal*100):0;
  const grade = percent>=90?'O (Outstanding)':percent>=80?'A (Excellent)':percent>=70?'B (Good)':percent>=60?'C (Average)':percent>=50?'D (Pass)':'Needs improvement';
  return { total, maxTotal, percent, grade };
}
import { useT } from '../../core/i18n';

interface Props { project: ArqoraProject; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; }
const STAMPS=['Check scale','Check dimensions','Missing north arrow','Check line weights','Check title block','Review projection','Approved','Revision required'];

export default function ReviewStudio({project, update, notify}:Props){
  const tr=useT();
  const [text,setText]=useState(''); const [stamp,setStamp]=useState(STAMPS[0]!); const [x,setX]=useState(100); const [y,setY]=useState(80);
  const [importMsg,setImportMsg]=useState(''); const fileRef=useRef<HTMLInputElement>(null);
  const [presenting,setPresenting]=useState(false); const [slide,setSlide]=useState(0);
  const [timerMin,setTimerMin]=useState(10); const [timeLeft,setTimeLeft]=useState<number|null>(null); const [timerOn,setTimerOn]=useState(false);
  const jury = project.jury || { criteria: DEFAULT_RUBRIC.map(c=>({...c})), panelists:'', date:new Date().toISOString().slice(0,10), verdict:'' };
  const rubric = computeRubric(jury.criteria);
  const setJury=(patch:Partial<typeof jury>)=>update(p=>({...p, jury:{...(p.jury||jury),...patch}}));
  useEffect(()=>{ if(!timerOn||timeLeft===null) return; if(timeLeft<=0){ setTimerOn(false); return; } const t=setInterval(()=>setTimeLeft(v=> (v!==null&&v>0? v-1:0)),1000); return ()=>clearInterval(t); },[timerOn,timeLeft!==null]);
  useEffect(()=>{ if(!presenting) return; const h=(e:KeyboardEvent)=>{ if(e.key==='ArrowRight') setSlide(s=>Math.min(project.pages.length-1,s+1)); if(e.key==='ArrowLeft') setSlide(s=>Math.max(0,s-1)); if(e.key==='Escape') setPresenting(false); }; window.addEventListener('keydown',h); return ()=>window.removeEventListener('keydown',h); },[presenting,project.pages.length]);
  const currentHash=simpleHash(JSON.stringify(project.shapes));

  const add=()=>{ if(!text.trim()&&stamp!=='Approved'){} const note={id:uid(),pageId:project.activePageId,xMm:x,yMm:y,text:text.trim()||stamp,stamp,author:project.student.fullName||'Faculty',createdAt:new Date().toISOString(),status: stamp==='Approved'?'approved' as const: stamp==='Revision required'?'revision' as const:'open' as const}; if(!text.trim()) note.text=stamp; update(p=>({...p,reviews:[...p.reviews,note]})); setText(''); notify(`Review note added (${stamp}).`); };
  const downloadReview=async()=>{ const b=await exportReview(project); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${project.name.replace(/\s+/g,'-')}-review-r${project.revision}.json`; a.click(); notify('Portable review file exported (project id + revision hash + notes; no large drawings embedded).'); };
  const importReview=async(f:File)=>{ try{ const j=JSON.parse(await f.text()); if(j.projectId!==project.id) { setImportMsg(`⚠ This review belongs to a different project (${j.projectName||j.projectId}). It was NOT merged.`); return; } if(j.hash!==currentHash) setImportMsg(`⚠ Source revision changed since this review was made (review hash ${j.hash}, current ${currentHash}). Notes imported but flagged — re-check positions.`); else setImportMsg('✓ Review matches current revision hash.'); const notes=(j.reviews||[]).map((r:any)=>({...r,id:uid()})); update(p=>({...p,reviews:[...p.reviews,...notes]})); }catch{ setImportMsg('Could not read that review file.'); } };

  return <div><div className="card" style={{marginBottom:14}}>
    <h2 style={{marginTop:0}}>{tr('review.title')}</h2>
    <p className="muted">Current project revision <strong>r{project.revision}</strong> · source hash <span className="chip">{currentHash}</span> · {project.reviews.length} note(s). Export a portable review file for your faculty; opening it against a changed revision warns you.</p>
    <div className="grid2">
      <div>
        <label>Stamp</label><select value={stamp} onChange={e=>setStamp(e.target.value)}>{STAMPS.map(s=><option key={s}>{s}</option>)}</select>
        <label style={{marginTop:10}}>Comment</label><textarea rows={3} value={text} onChange={e=>setText(e.target.value)} placeholder="e.g. Dimension 3000 in front view disagrees with side view — see Orthographic Lab."/>
      </div>
      <div>
        <label>Position X (mm on sheet)</label><input type="number" value={x} onChange={e=>setX(+e.target.value)}/>
        <label style={{marginTop:10}}>Position Y (mm on sheet)</label><input type="number" value={y} onChange={e=>setY(+e.target.value)}/>
        <label style={{marginTop:10}}>Rubric / approval note</label><p className="muted small">Use stamps above as rubric items. Status auto-set: Approved → approved, Revision required → revision, others → open.</p>
        <button className="btn" onClick={add}>Add review note</button>
      </div>
    </div>
    <div className="row wrap" style={{marginTop:14}}>
      <button className="btn secondary" onClick={downloadReview}>Export review file (.json)</button>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) importReview(f); e.target.value='';}}/>
      <button className="btn secondary" onClick={()=>fileRef.current?.click()}>Import review file</button>
      <span className="muted small">Freehand redline strokes: draw them in Draw on the Annotations layer (red, 0.35 mm), then add a pinned note here referring to their location. Before/after: use Undo history / export SVG snapshots per revision.</span>
    </div>
    {importMsg && <p className="chip warn" style={{marginTop:10,display:'block'}}>{importMsg}</p>}
  </div>
  <div className="card" style={{marginTop:14}}>
    <h3 style={{marginTop:0}}>🎓 Jury mode — presentation, timer & rubric</h3>
    <p className="muted">Present your sheets full-screen to the jury, manage your time, and score yourself/your peers with a rubric. Scores save inside this project; export the jury report for your record.</p>
    <div className="row wrap">
      <button className="btn" onClick={()=>{ setPresenting(true); setSlide(0); }}>▶ Start jury presentation</button>
      <label style={{margin:0}}>Timer (min)<select value={timerMin} onChange={e=>{ setTimerMin(+e.target.value); setTimeLeft(+e.target.value*60); setTimerOn(false); }} style={{width:90,marginLeft:6}}><option value={5}>5</option><option value={10}>10</option><option value={15}>15</option><option value={20}>20</option></select></label>
      <span className="chip" role="timer" aria-label="Presentation timer">{timeLeft===null? `${timerMin}:00` : `${Math.floor(timeLeft/60)}:${String(timeLeft%60).padStart(2,'0')}`}</span>
      <button className="btn small secondary" onClick={()=>{ if(timeLeft===null) setTimeLeft(timerMin*60); setTimerOn(v=>!v); }}>{timerOn?'Pause timer':'Start timer'}</button>
      <button className="btn small secondary" onClick={()=>{ setTimeLeft(timerMin*60); setTimerOn(false); }}>Reset</button>
    </div>
    <div className="grid2" style={{marginTop:14}}>
      <div><label>Panelists (names)</label><input value={jury.panelists} onChange={e=>setJury({panelists:e.target.value})} placeholder="e.g. Prof. X, Ar. Y, Faculty Z"/></div>
      <div><label>Jury date</label><input type="date" value={jury.date} onChange={e=>setJury({date:e.target.value})}/></div>
    </div>
    <table style={{marginTop:12}} aria-label="Jury rubric"><thead><tr><th>Criterion</th><th>Max</th><th>Score</th></tr></thead><tbody>
      {jury.criteria.map((c,i)=><tr key={i}><td><input value={c.name} aria-label={`Criterion ${i+1} name`} onChange={e=>setJury({criteria:jury.criteria.map((x,j)=>j===i?{...x,name:e.target.value}:x)})} style={{border:'none'}}/></td>
      <td><input type="number" aria-label={`Max marks ${c.name}`} value={c.max} onChange={e=>setJury({criteria:jury.criteria.map((x,j)=>j===i?{...x,max:+e.target.value}:x)})} style={{width:80}}/></td>
      <td><input type="number" aria-label={`Score ${c.name}`} value={c.score} onChange={e=>setJury({criteria:jury.criteria.map((x,j)=>j===i?{...x,score:+e.target.value}:x)})} style={{width:80}}/></td></tr>)}
    </tbody></table>
    <div className="row wrap" style={{marginTop:8}}>
      <button className="btn small secondary" onClick={()=>setJury({criteria:[...jury.criteria,{name:'New criterion',max:10,score:0}]})}>+ Criterion</button>
      <span className="chip ok">Total {rubric.total}/{rubric.maxTotal} · {rubric.percent}% · {rubric.grade}</span>
    </div>
    <label style={{marginTop:10}}>Jury verdict / remarks</label>
    <textarea rows={2} value={jury.verdict} onChange={e=>setJury({verdict:e.target.value})} placeholder="Panel remarks, suggestions, result…"/>
    <button className="btn small" style={{marginTop:8}} onClick={()=>{
      const rows=jury.criteria.map(c=>`<tr><td>${c.name}</td><td>${c.score}/${c.max}</td></tr>`).join('');
      const html=`<!doctype html><html><head><meta charset="utf-8"><title>Jury Report</title><style>body{font-family:system-ui;max-width:180mm;margin:12mm auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px}h1{color:#0f766e}</style></head><body><h1>Jury Report — ${project.name}</h1><p>Student: ${project.student.fullName||'-'} · Register: ${project.student.registerNo||'-'} · Date: ${jury.date}</p><p>Panelists: ${jury.panelists||'-'}</p><table><tr><th>Criterion</th><th>Score</th></tr>${rows}<tr><td><strong>Total</strong></td><td><strong>${rubric.total}/${rubric.maxTotal} (${rubric.percent}%) — ${rubric.grade}</strong></td></tr></table><h2>Verdict</h2><p>${jury.verdict||'-'}</p><p>ARQORA · ${new Date().toLocaleString()}</p></body></html>`;
      const b=new Blob([html],{type:'text/html'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='jury-report.html'; a.click(); notify('Jury report downloaded — open and print/save as PDF.');
    }}>Download jury report (printable)</button>
  </div>

  {presenting && <div style={{position:'fixed',inset:0,zIndex:200,background:'#0b1220',color:'#fff',display:'flex',flexDirection:'column'}} role="dialog" aria-label="Jury presentation">
    <div className="row wrap" style={{padding:12,background:'rgba(255,255,255,0.08)'}}>
      <strong>{project.name} — Jury presentation</strong><span className="chip">{Math.min(slide+1,project.pages.length)} / {project.pages.length}</span>
      <span className="chip">{timeLeft===null? `${timerMin}:00` : `${Math.floor(timeLeft/60)}:${String(timeLeft%60).padStart(2,'0')}`}{timeLeft===0?' · Time up':''}</span>
      <span className="spacer"/>
      <button className="btn small secondary" onClick={()=>setSlide(s=>Math.max(0,s-1))}>‹ Prev (←)</button>
      <button className="btn small secondary" onClick={()=>setSlide(s=>Math.min(project.pages.length-1,s+1))}>Next (→) ›</button>
      <button className="btn small danger" onClick={()=>setPresenting(false)}>Exit (Esc)</button>
    </div>
    <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',padding:20,overflow:'auto'}}>
      {(()=>{ const pg=project.pages[Math.min(slide,project.pages.length-1)]!; if(!pg) return <p>No sheets yet.</p>; const pts=project.shapes.flatMap(s=>s.points); const b=pts.length? bbox(pts):{x1:0,y1:0,x2:pg.widthMm,y2:pg.heightMm}; const pad=100; const vb=`${b.x1-pad} ${b.y1-pad} ${(b.x2-b.x1)+pad*2} ${(b.y2-b.y1)+pad*2}`;
        return <div style={{maxWidth:'92vw'}}><div dangerouslySetInnerHTML={{__html:`<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet" style="width:88vw;max-height:72vh;background:#fff;border-radius:12px" xmlns="http://www.w3.org/2000/svg">${project.shapes.map(s=>shapeToSvg(s)).join('')}</svg>`}}/><p style={{textAlign:'center',marginTop:10}}>{pg.name} · {pg.size} {pg.orientation} · Scale {project.scale}</p><p style={{textAlign:'center',opacity:.75}}>{project.subjects.find(x=>x.id===project.activeSubjectId)?.drawingTitle||''} — {project.student.fullName||''}</p></div>; })()}
    </div>
    <div className="row" style={{justifyContent:'center',padding:10,gap:6}}>{project.pages.map((pg,i)=><button key={pg.id} aria-label={`Slide ${i+1}`} onClick={()=>setSlide(i)} style={{width:14,height:14,borderRadius:'50%',border:'2px solid #fff',background:i===slide?'#2dd4bf':'transparent',cursor:'pointer'}}/>)}</div>
  </div>}

  <div className="card"><h3>{tr('review.notes')}</h3>
    {project.reviews.length===0? <p className="muted">No review notes yet. Add one above — try the “Check scale” stamp before submission.</p>:
    <div style={{display:'flex',flexDirection:'column',gap:10}}>{project.reviews.map(r=>(
      <div key={r.id} className="row" style={{border:'1px solid var(--border)',borderRadius:10,padding:12}}>
        <span className={`chip ${r.status==='approved'?'ok':r.status==='revision'?'err':'warn'}`}>{r.stamp||r.status}</span>
        <div style={{flex:1}}><strong>{r.text}</strong><div className="muted small">{r.author} · {new Date(r.createdAt).toLocaleString()} · @ {r.xMm}, {r.yMm} mm · page {r.pageId.slice(0,6)}</div></div>
        <select aria-label="Note status" value={r.status} onChange={e=>update(p=>({...p,reviews:p.reviews.map(x=>x.id===r.id?{...x,status:e.target.value as any}:x)}))} style={{width:140}}><option value="open">Open</option><option value="approved">Approved</option><option value="revision">Revision required</option></select>
        <button className="btn small danger" onClick={()=>update(p=>({...p,reviews:p.reviews.filter(x=>x.id!==r.id)}))}>Delete</button>
      </div>))}</div>}
  </div></div>;
}
