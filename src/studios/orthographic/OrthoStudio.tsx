import React, { useEffect, useMemo, useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';
import { uid, makeShape } from '../../core/model/types';
import { useT } from '../../core/i18n';
import { frontViews, topViews, sideViews, bottomViews, rearViews, rightViews, validateBoxes, boxEdges, ambiguityNotes, projectedEdges, sectionRects, sectionNotes, planSectionRects, planBBox, elevationItems, type ProjEdge } from '../../core/geometry/ortho';

interface Props { project: ArqoraProject; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; goSheets?:()=>void; }
const WebGLView = React.lazy(()=>import('./WebGLView'));
import ProjectionSymbol from '../../components/ProjectionSymbol';
/** Exam questions aligned 1:1 with the 5 construction-tutor steps. Pure + exported for tests. */
export interface ExamQuestion { step: number; question: string; options: string[]; correct: number; explain: string; }
export function examQuestions(projection: 'first' | 'third'): ExamQuestion[] {
  const first = projection === 'first';
  return [
    { step: 1, question: 'Step 1 — the bounding box. The overall extents of a solid are measured as are measured as…', options: ['Width × Height × Depth', 'Width × Width × Height', 'Depth × Depth × Height'], correct: 0, explain: 'The bounding box wraps the whole solid: width (x), height (z) and depth (y) extents.' },
    { step: 2, question: 'Step 2 — the front view is the datum. It shows which pair of dimensions?', options: ['Width × Depth', 'Width × Height', 'Depth × Height'], correct: 1, explain: 'Front view = width (horizontal) × height (vertical). Depth goes into top/side views.' },
    { step: 3, question: first ? 'Step 3 — FIRST-angle: the TOP view is placed…' : 'Step 3 — THIRD-angle: the TOP view is placed…', options: first ? ['Below the front view', 'Above the front view', 'Right of the front view'] : ['Above the front view', 'Below the front view', 'Right of the front view'], correct: 0, explain: first ? 'First-angle: the object sits between observer and plane, so the top view lands BELOW the front view.' : 'Third-angle: the plane sits between observer and object, so the top view lands ABOVE the front view.' },
    { step: 4, question: 'Step 4 — depth transfers from the top view into the side view via…', options: ['A vertical projector', 'The front-view height', 'The 45° miter line'], correct: 2, explain: 'Depth is swung around the 45° miter line from the top view into the side view.' },
    { step: 5, question: 'Step 5 — hidden lines. Edges behind nearer faces are drawn as…', options: ['Dashed grey lines', 'Omitted entirely, always', 'The thickest solid lines'], correct: 0, explain: 'Hidden edges stay visible to the reader as dashed lines — never solid, never silently dropped.' },
  ];
}
/** Grade bands mirror the Jury rubric (ReviewStudio computeRubric). */
export function examGrade(pct: number): string {
  return pct >= 90 ? 'O (Outstanding)' : pct >= 80 ? 'A (Excellent)' : pct >= 70 ? 'B (Good)' : pct >= 60 ? 'C (Average)' : pct >= 50 ? 'D (Pass)' : 'Needs improvement';
}
function webglOK(){ try{ const c=document.createElement('canvas'); return !!(c.getContext('webgl2')||c.getContext('webgl')); }catch{ return false; } }

function ViewSvg({title, rects, heightMm, projSymbol, edges}:{title:string; rects:{x:number;y:number;w:number;h:number;name:string;boxId:string}[]; heightMm:number; projSymbol:string; edges?:ProjEdge[]}){
  const xs=rects.flatMap(r=>[r.x,r.x+r.w]), ys=rects.flatMap(r=>[r.y,r.y+r.h]);
  const minX=Math.min(0,...xs.map(v=>Math.min(v,0))), maxX=Math.max(1000,...xs), minY=Math.min(0,...ys), maxY=Math.max(1000,...ys);
  const W=maxX-minX||1000, H=maxY-minY||1000; const pad=300;
  const vx=minX-pad, vy=minY-pad, vw=W+pad*2, vh=H+pad*2;
  return <div>
    <div className="row"><strong>{title}</strong><span className="chip" style={{display:'inline-flex',alignItems:'center',gap:6}}><ProjectionSymbol kind={projSymbol.startsWith('1st') ? 'first' : 'third'} width={44}/>{projSymbol}</span></div>
    <svg viewBox={`${vx} ${vy} ${vw} ${vh}`} width="100%" height={260} style={{background:'var(--surface2)',borderRadius:10,border:'1px solid var(--border)'}} role="img" aria-label={title}>
      {/* alignment guides */}
      <line x1={minX} y1={minY-150} x2={minX} y2={maxY+150} stroke="#94a3b8" strokeDasharray="30 20"/>
      <line x1={minX-150} y1={maxY} x2={maxX+150} y2={maxY} stroke="#94a3b8" strokeDasharray="30 20"/>
      {rects.map((r,i)=><g key={r.boxId+i}><rect x={r.x} y={r.y} width={r.w} height={r.h} fill="rgba(15,118,110,0.12)" stroke="#0f172a" strokeWidth={Math.max(6,W/600)}/><text x={r.x+r.w/2} y={r.y+r.h/2} textAnchor="middle" fontSize={W/28} fill="#0f172a">{r.name}{r.w.toFixed(0)}×{Math.abs(r.h).toFixed(0)}</text></g>)}
      {edges && edges.map((e,i)=> e.hidden
        ? <line key={'h'+i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#94a3b8" strokeWidth={Math.max(3,W/700)} strokeDasharray={`${W/60} ${W/120}`}/>
        : <line key={'v'+i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#0f172a" strokeWidth={Math.max(5,W/550)}/>)}
    </svg>
  </div>;
}

export default function OrthoStudio({project, update, notify, goSheets}:Props){
  const tr=useT();
  const snapshotToSheets=()=>{
    const page=project.pages.find(pg=>pg.id===project.activePageId)||project.pages[0]!; if(!page) return notify('Create a sheet first (Sheets).');
    const canvas=document.querySelector('canvas[data-testid="webgl-canvas"]!') as HTMLCanvasElement|null;
    const svgEl=document.querySelector('svg[data-testid="iso-svg"]!') as SVGSVGElement|null;
    let url=''; let iw=760, ih=460;
    if(canvas){ try{ url=canvas.toDataURL('image/png'); iw=canvas.width; ih=canvas.height; }catch{} }
    if(!url && svgEl){ const xml=new XMLSerializer().serializeToString(svgEl); url='data:image/svg+xml;base64,'+btoa(unescape(encodeURIComponent(xml))); const vb=svgEl.viewBox.baseVal; iw=vb.width||800; ih=vb.height||600; }
    if(!url) return notify('No 3D view to snapshot yet — open the 3D view tab first.');
    const wMm=Math.min(page.widthMm*0.7, 400); const hMm=wMm*ih/Math.max(1,iw);
    update(p=>({...p,images:[...p.images,{id:uid(),name:'3D snapshot',dataUrl:url,xMm:Math.max(10,(page.widthMm-wMm)/2),yMm:15,wMm,hMm:Math.min(hMm,page.heightMm*0.6),pageId:page.id,opacity:1}]}));
    notify(`3D snapshot placed on “${page.name}”. Opening Sheets…`); goSheets?.();
  };
  const [tab,setTab]=useState<'views'|'iso'|'2to3'|'section'>('views');
  const [cutX,setCutX]=useState(1500);
  const [planCut,setPlanCut]=useState<number|null>(null); const [wallH,setWallH]=useState(3000);
  const [step,setStep]=useState(5);
  // Exam Mode state
  const [examOn,setExamOn]=useState(false); const [examFinished,setExamFinished]=useState(false);
  const [examDur,setExamDur]=useState(10); const [examDeadline,setExamDeadline]=useState(0); const [examStart,setExamStart]=useState(0);
  const [examQ,setExamQ]=useState(0); const [examSel,setExamSel]=useState<number|null>(null); const [examChecked,setExamChecked]=useState(false);
  const [examAnswers,setExamAnswers]=useState<boolean[]>([]); const [examNow,setExamNow]=useState(()=>Date.now());
  const examQs=useMemo(()=>examQuestions(project.projection),[project.projection]);
  useEffect(()=>{ if(!examOn||examFinished) return; const iv=setInterval(()=>setNowSafe(),400); function setNowSafe(){ const n=Date.now(); setExamNow(n); if(n>=examDeadline){ finishExam(true); } } return ()=>clearInterval(iv); },[examOn,examFinished,examDeadline]); // eslint-disable-line react-hooks/exhaustive-deps
  const examRemaining = examOn&&!examFinished? Math.max(0, Math.ceil((examDeadline-examNow)/1000)) : 0;
  const examScore = examAnswers.filter(Boolean).length;
  const examPct = examQs.length? Math.round(examScore/examQs.length*100) : 0;
  const startExam=()=>{ const now=Date.now(); setExamOn(true); setExamFinished(false); setExamQ(0); setExamSel(null); setExamChecked(false); setExamAnswers([]); setExamStart(now); setExamNow(now); setExamDeadline(now+examDur*60*1000); setStep(1); setTab('views'); notify(`Exam Mode started: ${examDur} minutes, ${project.projection}-angle, 5 questions. Good luck — no peeking at step 5!`); };
  const finishExam=(timedOut:boolean)=>{ setExamFinished(true); setStep(5); const sc=examAnswers.filter(Boolean).length; notify(timedOut? `Time’s up! Exam finished: ${sc}/${examQs.length} (${examGrade(examQs.length?Math.round(sc/examQs.length*100):0)}).` : `Exam finished: ${sc}/${examQs.length} (${examGrade(examQs.length?Math.round(sc/examQs.length*100):0)}). See your result slip below.`); };
  const checkExam=()=>{ if(examSel===null||examChecked) return; const q=examQs[examQ]!; setExamAnswers(a=>[...a, examSel===q.correct]); setExamChecked(true); };
  const nextExam=()=>{ if(examQ>=examQs.length-1){ finishExam(false); return; } const nq=examQ+1; setExamQ(nq); setExamSel(null); setExamChecked(false); setStep(nq+1); };
  const exitExam=()=>{ setExamOn(false); setExamFinished(false); setStep(5); };
  const printExamSlip=()=>{ const rows=examQs.map((q,i)=>{ const a=examAnswers[i]; return `<tr><td>${i+1}. ${q.question.replace(/^Step \d — /, '')}</td><td>${a===undefined?'Not answered':a?'✓ Correct':'✗ Wrong — '+q.options[q.correct]}</td></tr>`; }).join('');
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>ARQORA Exam Result</title><style>body{font-family:system-ui;max-width:180mm;margin:12mm auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px}h1{color:#0f766e}</style></head><body><h1>Orthographic Exam Result — ${project.name}</h1><p>Student: ${project.student.fullName||'-'} · Register: ${project.student.registerNo||'-'} · Projection: ${project.projection}-angle · Date: ${new Date().toLocaleString()}</p><p><strong>Score: ${examScore}/${examQs.length} (${examPct}%) — ${examGrade(examPct)}</strong></p><table><tr><th>Question</th><th>Result</th></tr>${rows}</table><p>ARQORA · Practice again anytime in Orthographic Lab → Exam Mode.</p></body></html>`;
    const b=new Blob([html],{type:'text/html'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-exam-result.html'; a.click(); notify('Result slip downloaded — print it or hand it in with your practice sheet.'); };
  const [manual,setManual]=useState<{frontH:string;sideH:string;frontW:string;topW:string;depthD:string;topD:string}>({frontH:'',sideH:'',frontW:'',topW:'',depthD:'',topD:''});
  const [ext,setExt]=useState({fw:3000,fh:3000,tw:3000,td:2000});
  const issues=useMemo(()=> validateBoxes(project.orthoBoxes, {
    frontH: manual.frontH?+manual.frontH:undefined, sideH: manual.sideH?+manual.sideH:undefined,
    frontW: manual.frontW?+manual.frontW:undefined, topW: manual.topW?+manual.topW:undefined,
    depthD: manual.depthD?+manual.depthD:undefined, topD: manual.topD?+manual.topD:undefined,
  }),[project.orthoBoxes,manual]);
  const front=frontViews(project.orthoBoxes), top=topViews(project.orthoBoxes), side=sideViews(project.orthoBoxes, project.projection==='first'?'left':'right'), bottom=bottomViews(project.orthoBoxes), rear=rearViews(project.orthoBoxes), right=rightViews(project.orthoBoxes);
  const amb=ambiguityNotes(project.orthoBoxes);
  const maxH=Math.max(1000,...project.orthoBoxes.map(b=>b.h+b.z));

  const setBox=(id:string,field:string,val:number)=> update(p=>({...p,orthoBoxes:p.orthoBoxes.map(b=>b.id===id?{...b,[field]:val}:b)}));
  const addBox=()=>update(p=>({...p,orthoBoxes:[...p.orthoBoxes,{id:uid(),name:`Block ${p.orthoBoxes.length+1}`,x:0,y:0,z:0,w:2000,d:1500,h:2500}]}));

  // isometric svg
  const isoEdges=project.orthoBoxes.flatMap(b=>boxEdges(b));
  let isoMinX=0,isoMinY=0,isoMaxX=0,isoMaxY=0; isoEdges.forEach(([a,b])=>{ [a,b].forEach(p=>{ isoMinX=Math.min(isoMinX,p.x); isoMaxX=Math.max(isoMaxX,p.x); isoMinY=Math.min(isoMinY,p.y); isoMaxY=Math.max(isoMaxY,p.y); }); });
  const isoW=(isoMaxX-isoMinX)||1000, isoH=(isoMaxY-isoMinY)||1000;

  const extrude=()=>{ if(Math.abs(ext.fw-ext.tw)>1) return notify(`Width mismatch: Front = ${ext.fw} mm; Top = ${ext.tw} mm. Fix before extruding — geometry was NOT changed.`); update(p=>({...p,orthoBoxes:[...p.orthoBoxes,{id:uid(),name:'Extruded solid',x:0,y:0,z:0,w:ext.fw,d:ext.td,h:ext.fh}]})); notify(`Extruded ${ext.fw}×${ext.td}×${ext.fh} mm solid added.`); };
  const to2D=()=>{ notify(`3D → 2D: ${project.orthoBoxes.length} solid(s) projected into Front / Top / ${project.projection==='first'?'Left-side (right of front)':'Left-side (left of front)'} views below. Hidden lines shown as dashed in the concept note — full hidden-line removal is a Phase 6 kernel task; visible outlines are exact projections.`); setTab('views'); };

  const makeOrthoSheet=()=>{
    if(!project.orthoBoxes.length) return notify('Add at least one solid box first.');
    const maxDim=Math.max(1000,...project.orthoBoxes.flatMap(b=>[b.w,b.d,b.h+b.z]));
    const sc=640/maxDim;
    const ox=(r:{x:number})=>r.x*sc, oy=(r:{y:number})=>r.y*sc;
    const cells:{label:string; rects:{x:number;y:number;w:number;h:number;name:string}[]; ox:number; oy:number}[]=[];
    const mk=(label:string, rects:any[], oxv:number, oyv:number)=>cells.push({label,rects,ox:oxv,oy:oyv});
    const fH=Math.max(...project.orthoBoxes.map(b=>b.h+b.z))*sc, fW=Math.max(...project.orthoBoxes.map(b=>b.x+b.w))*sc;
    const tD=Math.max(...project.orthoBoxes.map(b=>b.y+b.d))*sc;
    const first=project.projection==='first';
    mk('FRONT VIEW', front, 120, 120);
    mk('TOP VIEW (PLAN)', top, 120, first? 120+fH+170 : Math.max(120, 120-Math.max(0,(tD>fH? tD-fH:0))-0) );
    // third-angle top above front: place at y=120 (shift front down instead)
    if(!first){ cells[0]!.oy=120+tD+170; cells[1]!.oy=120; }
    mk(first?'LEFT SIDE VIEW':'LEFT SIDE VIEW', side, first? 220+fW : 120, first?120:120+tD+170);
    if(!first){ cells[2]!.ox=120; cells[0]!.ox=340; cells[1]!.ox=340; }
    const shapes:any[]=[];
    for(const c of cells){
      shapes.push(makeShape({kind:'text',layerId:'text',name:c.label+' label',points:[{x:c.ox,y:c.oy-24},{x:c.ox+300,y:c.oy-24}],text:c.label,fontSizeMm:26,stroke:'#111827'}));
      for(const r of c.rects){ shapes.push(makeShape({kind:'rect',layerId:'walls',name:`${c.label.split(' ')[0]!}: ${r.name}`,points:[{x:c.ox+ox(r),y:c.oy+oy(r)},{x:c.ox+ox(r)+r.w*sc,y:c.oy+oy(r)+r.h*sc}],stroke:'#111827',strokeWidthMm:0.7})); }
    }
    shapes.push(makeShape({kind:'text',layerId:'text',name:'Projection label',points:[{x:120,y:1250},{x:900,y:1250}],text:project.projection==='first'?'First-angle projection':'Third-angle projection',fontSizeMm:24,stroke:'#111827'}));
    const np={id:uid(),name:'Ortho Sheet (auto)',size:'A3' as const,orientation:'landscape' as const,widthMm:420,heightMm:297,marginMm:10,shapeIds:shapes.map((x:any)=>x.id),imageIds:[]};
    update(p=>({...p,shapes:[...p.shapes,...shapes],pages:[...p.pages,np],activePageId:np.id}));
    notify(`A3 sheet “Ortho Sheet (auto)” created with Front/Top/Side views (${project.projection}-angle). Opening Sheets — check preflight, then print.`); goSheets?.();
  };
  const boundingRect=(rects:{x:number;y:number;w:number;h:number;name:string;boxId:string}[])=>{ if(!rects.length) return rects; const x1=Math.min(...rects.map(r=>r.x)), y1=Math.min(...rects.map(r=>r.y)), x2=Math.max(...rects.map(r=>r.x+r.w)), y2=Math.max(...rects.map(r=>r.y+r.h)); return [{boxId:'bounding',name:'Overall (W×H)',x:x1,y:y1,w:x2-x1,h:y2-y1}]; };
  const edgesFor=(e:ProjEdge[])=> step>=5? e : e.filter(x=>!x.hidden);
  const projSymbol = project.projection==='first' ? '1st-angle ⌀⊙' : '3rd-angle ⌀⊙↔';

  return <div>
    <div className="card" style={{marginBottom:14}}>
      <h2 style={{marginTop:0}}>{tr('ortho.title')}</h2>
      <div className="row wrap">
        <label style={{margin:0}}>Projection
          <select value={project.projection} onChange={e=>update(p=>({...p,projection:e.target.value as any}))} style={{width:200,marginLeft:8}}><option value="first">First-angle (top below front, left side right of front)</option><option value="third">Third-angle (top above front, left side left of front)</option></select>
        </label>
        <span className="chip" style={{display:'inline-flex',alignItems:'center',gap:6}}><ProjectionSymbol kind={project.projection} width={44}/>{projSymbol}</span>
        <span className="muted small">Symbol in title block is a text marker in M1 — official truncated-cone symbol artwork must be verified against the institution manual before claiming compliance.</span>
      </div>
      <div className="row wrap" style={{marginTop:12}}>
        {(['views','iso','2to3','section'] as const).map(t=><button key={t} className={`btn small ${tab===t?'':'secondary'}`} onClick={()=>setTab(t)}>{t==='views'?tr('ortho.views'):t==='iso'?tr('ortho.3d'):t==='section'?tr('ortho.section'):tr('ortho.2to3')}</button>)}
        <button className="btn small secondary" onClick={to2D}>3D → 2D projections</button>
        <span className="mode-toggle" role="group" aria-label="2D or 3D view"><button className={tab!=='iso'?'active':''} aria-pressed={tab!=='iso'} onClick={()=>setTab('views')}>2D</button><button className={tab==='iso'?'active':''} aria-pressed={tab==='iso'} onClick={()=>setTab('iso')}>3D</button></span>
        <button className="btn small" onClick={makeOrthoSheet}>⎙ Make A3 sheet from these views</button>
      </div>
    </div>

    {tab==='views' && <div className="card" style={{marginBottom:14}}>
      <div className="row wrap"><strong>🎓 Exam construction tutor</strong><span className="chip">Step {step} of 5</span>
        <button className="btn small secondary" onClick={()=>setStep(s2=>Math.max(1,s2-1))} disabled={step<=1||examOn&&!examFinished}>‹ Prev step</button>
        <input type="range" min={1} max={5} step={1} value={step} onChange={e=>setStep(+e.target.value)} aria-label="Construction step" style={{flex:1,minWidth:160}} disabled={examOn&&!examFinished}/>
        <button className="btn small secondary" onClick={()=>setStep(s2=>Math.min(5,s2+1))} disabled={step>=5||examOn&&!examFinished}>Next step ›</button>
        <button className="btn small secondary" onClick={()=>setStep(5)} disabled={examOn&&!examFinished}>Show all (answer)</button>
        {!examOn && <><label style={{margin:0}}>Exam time<select aria-label="Exam duration minutes" value={examDur} onChange={e=>setExamDur(+e.target.value)} style={{width:86,marginLeft:6}}>{[5,10,15,30].map(m=><option key={m} value={m}>{m} min</option>)}</select></label><button className="btn small btn-primary-cta" onClick={startExam}>⏱ Start Exam Mode</button></>}
      </div>
      {examOn && !examFinished && <div className="panel" style={{marginTop:10,borderColor:'var(--accent)'}} role="region" aria-label="Exam in progress">
        <div className="row wrap"><strong>Exam Mode — {project.projection}-angle</strong><span className={`chip mono ${examRemaining<60?'err':''}`} aria-live="polite">⏱ {Math.floor(examRemaining/60)}:{String(examRemaining%60).padStart(2,'0')} left</span><span className="chip">Question {examQ+1} of {examQs.length} · Score {examScore}</span><span className="spacer"/><button className="btn small secondary" onClick={()=>finishExam(false)}>Finish now</button></div>
        <p style={{marginTop:10}}><strong>{examQs[examQ]!.question}</strong></p>
        <div style={{display:'flex',flexDirection:'column',gap:6}} role="radiogroup" aria-label="Answer options">
          {examQs[examQ]!.options.map((op,i)=>{ const isCorrect=i===examQs[examQ]!.correct; const isPicked=i===examSel; return <button key={i} role="radio" aria-checked={isPicked} className={`btn small ${examChecked? (isCorrect?'':isPicked?'danger':'secondary') : isPicked?'':'secondary'}`} style={{textAlign:'left',justifyContent:'flex-start'}} disabled={examChecked} onClick={()=>setExamSel(i)}>{String.fromCharCode(65+i)}. {op}{examChecked&&isCorrect?' ✓':''}{examChecked&&isPicked&&!isCorrect?' ✗':''}</button>; })}
        </div>
        {examChecked
          ? <><p style={{marginTop:10}}>{examSel===examQs[examQ]!.correct? '✓ Correct — +1 point. ' : '✗ Not quite. '}{examQs[examQ]!.explain}</p><button className="btn btn-primary-cta" onClick={nextExam}>{examQ>=examQs.length-1?'Finish exam →':'Next question →'}</button></>
          : <button className="btn btn-primary-cta" style={{marginTop:10}} disabled={examSel===null} onClick={checkExam}>Check answer</button>}
        <p className="muted small" style={{marginTop:8}}>The views below reveal step-by-step as you advance — exactly like your exam paper. The slider is locked until you finish.</p>
      </div>}
      {examOn && examFinished && <div className="panel" style={{marginTop:10,borderColor:'var(--ok)'}} role="region" aria-label="Exam result">
        <div className="row wrap"><strong>🏁 Exam result: {examScore}/{examQs.length} ({examPct}%) — {examGrade(examPct)}</strong><span className="chip mono">Time used {Math.max(0,Math.round((examNow-examStart)/1000))}s of {examDur} min</span><span className="spacer"/><button className="btn small" onClick={printExamSlip}>🖨 Print result slip</button><button className="btn small secondary" onClick={startExam}>↻ Retake</button><button className="btn small secondary" onClick={exitExam}>Exit Exam Mode</button></div>
        <div style={{marginTop:8}}>{examQs.map((q,i)=>{ const a=examAnswers[i]; return <p key={i} className="small" style={{margin:'4px 0'}}>{a===undefined?'○':a?'✓':'✗'} <strong>Q{i+1}.</strong> {q.question} — <span className="muted">{a===undefined?'not answered':a?'correct':'correct answer: '+q.options[q.correct]!.split('—')[0]}</span></p>; })}</div>
        <p className="muted small">Grades mirror the Jury rubric bands (O ≥90 · A ≥80 · B ≥70 · C ≥60 · D ≥50). The full 5-step answer is now revealed below — study the misses, then retake.</p>
      </div>}
      <p className="muted small" style={{marginTop:8}}>{['1 · Bounding box — mark the overall width × height × depth extents in every view. Nothing else yet.', '2 · Front view — project width & height first; this is your datum view.', '3 · Top view — transfer the width down from the front view (vertical projectors).', '4 · 45° miter transfer — depth goes from top view, around the 45° miter line, into the side view.', '5 · Hidden lines — dashed: edges behind nearer faces. The finished answer.'][step-1]!}</p>
      <div className="row wrap" aria-hidden>{[1,2,3,4,5].map(n=><span key={n} className={`chip ${step>=n?'ok':''}`}>{n}</span>)}</div>
    </div>}
    {tab==='views' && <>
      <div className="grid2">
        <ViewSvg title={tr('ortho.front')} rects={step>=2? front: boundingRect(front)} heightMm={maxH} projSymbol={projSymbol} edges={step>=2? edgesFor(projectedEdges(project.orthoBoxes,'front')): undefined}/>
        <ViewSvg title={tr('ortho.top')} rects={step>=3? top: boundingRect(top)} heightMm={maxH} projSymbol={projSymbol} edges={step>=3? edgesFor(projectedEdges(project.orthoBoxes,'top')): undefined}/>
      </div>
      <div className="grid2" style={{marginTop:14}}>
        <ViewSvg title={project.projection==='first'?'Left-side view (placed right of front)':'Left-side view (placed left of front)'} rects={step>=4? side: boundingRect(side)} heightMm={maxH} projSymbol={projSymbol} edges={step>=4? edgesFor(projectedEdges(project.orthoBoxes,'side')): undefined}/>
        <div className="panel">
          <h4>45° miter &amp; alignment</h4>
          <svg viewBox="0 0 400 200" width="100%" height={150} style={{background:'var(--surface2)',borderRadius:10}} role="img" aria-label="45 degree miter guide">
            <line x1="40" y1="160" x2="240" y2="160" stroke="#0f172a"/>
            <line x1="40" y1="160" x2="340" y2="30" stroke="#dc2626" strokeDasharray="8 5"/>
            <text x="48" y="150" fontSize="12">45° miter reference — depth transfers front→side via this line.</text>
            <line x1="240" y1="160" x2="240" y2="40" stroke="#94a3b8" strokeDasharray="6 4"/>
            <line x1="240" y1="40" x2="340" y2="40" stroke="#94a3b8" strokeDasharray="6 4"/>
          </svg>
          <p className="muted small">Solid edges are visible; <strong>dashed grey edges are hidden</strong> behind nearer solids (occlusion-sampled per box) — confirm them before treating geometry as verified.</p><p className="muted small">Front↔top share width (vertical projectors). Front↔side share height (horizontal projectors). Top↔side share depth via the 45° miter. Bottom/Rear views are generated on demand in the full kernel; in M1 Front/Top/Side + Isometric cover the guided workflow.</p>
          <h4 style={{marginTop:12}}>Manual dimension check</h4>
          <p className="muted small">Type dimensions you measured on paper — mismatches are flagged, geometry is never auto-changed.</p>
          <div className="grid2" style={{gap:8}}>
            <div><label>Front height mm</label><input type="number" value={manual.frontH} onChange={e=>setManual(m=>({...m,frontH:e.target.value}))}/></div>
            <div><label>Side height mm</label><input type="number" value={manual.sideH} onChange={e=>setManual(m=>({...m,sideH:e.target.value}))}/></div>
            <div><label>Front width mm</label><input type="number" value={manual.frontW} onChange={e=>setManual(m=>({...m,frontW:e.target.value}))}/></div>
            <div><label>Top width mm</label><input type="number" value={manual.topW} onChange={e=>setManual(m=>({...m,topW:e.target.value}))}/></div>
            <div><label>Side depth mm</label><input type="number" value={manual.depthD} onChange={e=>setManual(m=>({...m,depthD:e.target.value}))}/></div>
            <div><label>Top depth mm</label><input type="number" value={manual.topD} onChange={e=>setManual(m=>({...m,topD:e.target.value}))}/></div>
          </div>
        </div>
      </div>
    </>}

    {tab==='views' && <div className="grid2" style={{marginTop:14}}>
        <ViewSvg title="Bottom view (looking up)" rects={step>=5? bottom: boundingRect(bottom)} heightMm={maxH} projSymbol={projSymbol} edges={step>=5? edgesFor(projectedEdges(project.orthoBoxes,'bottom')): undefined}/>
        <ViewSvg title="Rear view (from behind)" rects={step>=5? rear: boundingRect(rear)} heightMm={maxH} projSymbol={projSymbol} edges={step>=5? edgesFor(projectedEdges(project.orthoBoxes,'rear')): boundingRect(rear).map(r=>r) && undefined}/>
        <ViewSvg title="Right-side view" rects={step>=5? right: boundingRect(right)} heightMm={maxH} projSymbol={projSymbol} edges={step>=5? edgesFor(projectedEdges(project.orthoBoxes,'right')): undefined}/>
        <div className="panel"><h4>All six directions</h4><p className="muted small">Front, back (rear), left, right, top and bottom are all generated from the same boxes with hidden lines dashed. In first-angle the left-side view is placed right of front (and vice versa for third) — the Views tab layout follows your projection setting; use “Make A3 sheet” to lay them out on paper.</p></div>
      </div>}
    {tab==='iso' && <div className="card">
      <h3>3D view {webglOK()? '— WebGL solid model (lazy-loaded)':'— 2D isometric wireframe fallback (WebGL unavailable on this device)'}</h3>
      {webglOK() && project.orthoBoxes.length>0 && <React.Suspense fallback={<div className="skeleton" style={{minHeight:320}}/>}><WebGLView boxes={project.orthoBoxes}/></React.Suspense>}
      <button className="btn" style={{margin:'10px 0'}} onClick={snapshotToSheets}>📸 Send this 3D view to my Sheet</button>
      {project.orthoBoxes.length===0? <p className="muted">Add a box below to see it.</p> :
      <svg viewBox={`${isoMinX-200} ${isoMinY-200} ${isoW+400} ${isoH+400}`} width="100%" height={420} style={{background:'var(--surface2)',borderRadius:12,border:'1px solid var(--border)'}} role="img" aria-label="Isometric wireframe" data-testid="iso-svg">
        {isoEdges.map(([a,b],i)=><line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0f172a" strokeWidth={Math.max(4,isoW/500)}/>)}
      </svg>}
      <p className="muted small">Below is the 2D isometric wireframe (always available, even without WebGL). Hidden edges are drawn solid in this schematic fallback — treat occluded edges as inferred (see Ambiguity below). A WebGL viewer will replace this without changing the box model.</p>
    </div>}

    {tab==='section' && (()=>{ const srects=sectionRects(project.orthoBoxes,cutX); const maxX=Math.max(1000,...project.orthoBoxes.map(b=>b.x+b.w)); const maxY=Math.max(1000,...project.orthoBoxes.map(b=>b.y+b.d)); const maxZ=Math.max(1000,...project.orthoBoxes.map(b=>b.z+b.h)); return <div className="card">
      <h3>Section A–A — cut plane x = {cutX.toFixed(0)} mm</h3>
      <label style={{maxWidth:520}}>Cut position along X (mm) — slide through the solids
        <input type="range" min={0} max={maxX} step={10} value={Math.min(cutX,maxX)} onChange={e=>setCutX(+e.target.value)} aria-label="Section cut X position"/>
      </label>
      <label style={{maxWidth:220}}>Exact X (mm)<input type="number" value={Math.round(cutX)} onChange={e=>setCutX(+e.target.value)}/></label>
      <svg viewBox={`0 ${-(maxZ+300)} ${maxY+400} ${maxZ+600}`} width="100%" height={330} style={{background:'var(--surface2)',borderRadius:12,border:'1px solid var(--border)',marginTop:10}} role="img" aria-label="Section view">
        <defs><pattern id="secpoche" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M0 0L18 18 M18 0L0 18" stroke="#374151" strokeWidth="1.5"/></pattern></defs>
        {srects.map(r=><g key={r.boxId}><rect x={r.y} y={-r.z-r.h} width={r.d} height={r.h} fill="url(#secpoche)" stroke="#0f172a" strokeWidth={Math.max(6,maxY/500)}/><text x={r.y+r.d/2} y={-r.z-r.h/2} textAnchor="middle" fontSize={maxY/26} fill="#0f172a" fontWeight="700">{r.name} (cut)</text></g>)}
        {project.orthoBoxes.filter(b=>!srects.some(r=>r.boxId===b.id)).map(b=><rect key={b.id} x={b.y} y={-b.z-b.h} width={b.d} height={b.h} fill="none" stroke="#94a3b8" strokeWidth={Math.max(3,maxY/600)} strokeDasharray="24 14"/>)}
        <text x={10} y={-(maxZ+120)} fontSize={maxY/24} fill="#0f172a">A——A′ looking along −X · hatched = cut material</text>
      </svg>
      <ul className="muted small" style={{lineHeight:1.7}}>{sectionNotes(project.orthoBoxes,cutX).map((n,i)=><li key={i}>{n}</li>)}</ul>
      <p className="muted small">Dashed outlines = solids beyond the plane (visible edges only, not cut). This is a conceptual architectural section from boxes — real wall poche comes from your drawn plan geometry in Draw/Sheets.</p>
    </div>; })()}

    {tab==='section' && (()=>{ const bb=planBBox(project.shapes); const hasPlan=project.shapes.length>0 && (bb.x2-bb.x1)>0; const pc=planCut ?? (bb.x1+bb.x2)/2; const prects=hasPlan? planSectionRects(project.shapes, project.layers, pc, wallH):[]; const spanY=Math.max(1000,(bb.y2-bb.y1)||1000); return <div className="card" style={{marginTop:14}}>
      <h3>Section from your drawn plan (Draw shapes)</h3>
      {!hasPlan ? <p className="muted">No drawn shapes yet — draw a plan in Draw (rectangles/polygons on any layer), then come back. The cut line will slice through your plan shapes.</p> : <>
      <p className="muted small">Cut line at x = {pc.toFixed(0)} mm in plan coordinates. Walls-layer shapes are drawn at the wall height below; other layers at half height — these are <strong>teaching assumptions you control</strong>, not measured heights (plans have no height data).</p>
      <div className="row wrap">
        <label style={{flex:1,minWidth:240}}>Cut position across plan<input type="range" min={bb.x1} max={bb.x2} step={10} value={pc} onChange={e=>setPlanCut(+e.target.value)} aria-label="Plan section cut position"/></label>
        <label>Assumed wall height (mm)<input type="number" value={wallH} onChange={e=>setWallH(Math.max(100,+e.target.value))} style={{width:140}}/></label>
      </div>
      <svg viewBox={`${bb.y1-200} ${-(wallH+400)} ${spanY+400} ${wallH+700}`} width="100%" height={300} style={{background:'var(--surface2)',borderRadius:12,border:'1px solid var(--border)',marginTop:10}} role="img" aria-label="Plan section profile">
        <defs><pattern id="planpoche" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M0 0L18 18 M18 0L0 18" stroke="#374151" strokeWidth="1.5"/></pattern></defs>
        <line x1={bb.y1-100} y1={0} x2={bb.y2+100} y2={0} stroke="#0f172a" strokeWidth={Math.max(4,spanY/400)}/>
        {prects.map((r,i)=><g key={i}><rect x={r.y} y={-r.h} width={Math.max(20,r.w)} height={r.h} fill={r.isWall? 'url(#planpoche)':'rgba(100,116,139,0.25)'} stroke="#0f172a" strokeWidth={Math.max(4,spanY/500)}/><text x={r.y+r.w/2} y={-r.h-30} textAnchor="middle" fontSize={spanY/30} fill="#0f172a">{r.name}</text></g>)}
        {prects.length===0 && <text x={bb.y1} y={-wallH/2} fontSize={spanY/26} fill="#64748b">Cut line misses every plan shape — slide it across.</text>}
      </svg>
      <p className="muted small">Intersected: {prects.length? prects.map(r=>`${r.name} (${r.layer})`).join(', '):'none'}. Hatched = Walls layer at assumed {wallH} mm; pale = other layers at {wallH/2} mm.</p>
      </>}
    </div>; })()}

    {tab==='section' && (()=>{ const items=elevationItems(project.shapes, project.layers, wallH); const bb=planBBox(project.shapes); const maxH2=Math.max(wallH,...items.map(i=>i.h+(i.sill||0)))*1.15; const spanX=Math.max(1000,(bb.x2-bb.x1)||1000); return <div className="card" style={{marginTop:14}}>
      <h3>Elevation from plan — with true heights you enter</h3>
      <p className="muted small">Each plan shape stands up to its entered height (Draw → select shape → “True height for Elevation”), or the assumed height: Walls layer = {wallH} mm, other layers = {(wallH*0.6).toFixed(0)} mm. Set heights here too — they save into the same shapes. Far shapes (larger plan Y) draw first.</p>
      <label style={{maxWidth:220}}>Assumed wall height (mm)<input type="number" value={wallH} onChange={e=>setWallH(Math.max(100,+e.target.value))}/></label>
      {project.shapes.length===0 ? <p className="muted">Draw a plan first.</p> : <>
      <svg viewBox={`${bb.x1-200} ${-maxH2} ${spanX+400} ${maxH2+300}`} width="100%" height={320} style={{background:'var(--surface2)',borderRadius:12,border:'1px solid var(--border)',marginTop:10}} role="img" aria-label="Elevation from plan">
        <line x1={bb.x1-100} y1={0} x2={bb.x2+100} y2={0} stroke="#0f172a" strokeWidth={Math.max(4,spanX/400)}/>
        {items.map((it,i)=><g key={it.id+i}><rect x={it.x} y={-it.h-it.sill} width={it.w} height={it.h} fill={it.isWall? 'rgba(15,23,42,0.85)':'rgba(37,99,235,0.35)'} stroke="#0f172a" strokeWidth={Math.max(3,spanX/600)}/><text x={it.x+it.w/2} y={-it.h-it.sill-24} textAnchor="middle" fontSize={spanX/34} fill="#0f172a">{it.name} · {it.h.toFixed(0)}{it.explicit?' ✓':''}</text></g>)}
      </svg>
      <div style={{marginTop:10,display:'flex',flexDirection:'column',gap:6}}>
        {items.map(it=>{ const sh=project.shapes.find(x=>x.id===it.id)!; return <div key={it.id} className="row wrap"><span style={{flex:1,minWidth:180}}><strong>{it.name}</strong> <span className="muted small">({it.layer}) → {it.h.toFixed(0)} mm {it.explicit?<span className="chip ok">your height</span>:<span className="chip warn">assumed</span>}</span></span>
          <input type="number" aria-label={`Height for ${it.name}`} placeholder="true height mm" value={sh.heightMm??''} onChange={e=>update(p=>({...p,shapes:p.shapes.map(x=>x.id===it.id?{...x,heightMm:e.target.value?+e.target.value:undefined}:x)}))} style={{width:140}}/>
          <input type="number" aria-label={`Sill height for ${it.name}`} placeholder="sill mm (0=ground)" value={sh.sillMm??''} onChange={e=>update(p=>({...p,shapes:p.shapes.map(x=>x.id===it.id?{...x,sillMm:e.target.value?+e.target.value:undefined}:x)}))} style={{width:150}}/></div>; })}
      </div></>}
    </div>; })()}

    {tab==='2to3' && <div className="grid2">
      <div className="card"><h3>2D → 3D: extrude front + top</h3>
        <div className="grid2" style={{gap:8}}>
          <div><label>Front width</label><input type="number" value={ext.fw} onChange={e=>setExt(s=>({...s,fw:+e.target.value}))}/></div>
          <div><label>Top width</label><input type="number" value={ext.tw} onChange={e=>setExt(s=>({...s,tw:+e.target.value}))}/></div>
          <div><label>Front height</label><input type="number" value={ext.fh} onChange={e=>setExt(s=>({...s,fh:+e.target.value}))}/></div>
          <div><label>Top depth</label><input type="number" value={ext.td} onChange={e=>setExt(s=>({...s,td:+e.target.value}))}/></div>
        </div>
        {Math.abs(ext.fw-ext.tw)>1 && <p className="chip err" style={{marginTop:10}}>Width mismatch — cannot extrude until front = top width.</p>}
        <button className="btn" style={{marginTop:10}} onClick={extrude}>Extrude solid</button>
        <button className="btn small secondary" style={{marginTop:10,marginLeft:8}} onClick={()=>{
          const rects=project.shapes.filter(x=>x.kind==='rect');
          if(rects.length<1) return notify('No rectangles in Draw yet — draw or trace rectangles first, then link them here.');
          const sorted=[...rects].sort((a,b)=>{ const area=(s2:any)=>{ const x1=Math.min(...s2.points.map((q:any)=>q.x)),x2=Math.max(...s2.points.map((q:any)=>q.x)),y1=Math.min(...s2.points.map((q:any)=>q.y)),y2=Math.max(...s2.points.map((q:any)=>q.y)); return (x2-x1)*(y2-y1); }; return area(b)-area(a); });
          const bb=(s2:any)=>{ const xs=s2.points.map((q:any)=>q.x), ys=s2.points.map((q:any)=>q.y); return {w:Math.max(...xs)-Math.min(...xs), h:Math.max(...ys)-Math.min(...ys)}; };
          const front=bb(sorted[0]!); const top=sorted[1]!? bb(sorted[1]!) : bb(sorted[0]!);
          setExt({fw:Math.round(front.w), fh:Math.round(front.h), tw:Math.round(top.w), td:Math.round(top.h)});
          notify(`Linked from Draw: Front ${Math.round(front.w)}×${Math.round(front.h)} mm · Top ${Math.round(top.w)}×${Math.round(top.h)} mm. Adjust then Extrude.`);
        }}>⇄ Use my drawn rectangles (Trace/Draw → 3D)</button>
        <p className="muted small">Primitives, profiles, booleans and face/edge massing are Phase 6 kernel work (Rust/WASM). Extrusion from aligned front+top rectangles works now.</p>
      </div>
      <div className="card"><h3>3D → 2D</h3><p className="muted">Every box below instantly re-projects to Front / Top / Side. Edit a dimension and watch all views update together — that is the bidirectional link in M1.</p><button className="btn secondary" onClick={to2D}>Show projected views</button></div>
    </div>}

    <div className="grid2" style={{marginTop:14}}>
      <div className="panel">
        <h4>Solids (3D boxes, mm)</h4>
        {project.orthoBoxes.map(b=>(
          <div key={b.id} style={{border:'1px solid var(--border)',borderRadius:10,padding:10,marginBottom:8}}>
            <div className="row"><input value={b.name} aria-label="Box name" onChange={e=>update(p=>({...p,orthoBoxes:p.orthoBoxes.map(x=>x.id===b.id?{...x,name:e.target.value}:x)}))} style={{flex:1}}/><button className="btn small danger" onClick={()=>update(p=>({...p,orthoBoxes:p.orthoBoxes.filter(x=>x.id!==b.id)}))}>Remove</button></div>
            <div className="grid3" style={{gap:6,marginTop:8}}>
              {(['x','y','z','w','d','h'] as const).map(f=><div key={f}><label>{f} mm</label><input type="number" value={(b as any)[f]!} onChange={e=>setBox(b.id,f,+e.target.value)}/></div>)}
            </div>
          </div>
        ))}
        <button className="btn small" onClick={addBox}>+ Add box</button>
      </div>
      <div style={{display:'flex',flexDirection:'column',gap:14}}>
        <div className="panel">
          <h4>Validation {issues.length?`(${issues.length})`:''}</h4>
          {issues.length===0? <p className="muted">✓ No conflicts detected in current boxes/manual dimensions.</p> : issues.map((it,i)=>(
            <div key={i} style={{borderLeft:`4px solid ${it.severity==='error'?'var(--danger)':'var(--warn)'}`,padding:'8px 10px',marginBottom:8,background:'var(--surface2)',borderRadius:8}}>
              <strong>{it.message}</strong><div className="muted small">Suggestion: {it.suggestion}</div>
            </div>))}
        </div>
        <div className="panel">
          <h4>Ambiguity — inferred vs verified</h4>
          <ul className="muted small" style={{lineHeight:1.7}}>{amb.map((a,i)=><li key={i}>{a}</li>)}</ul>
          <p className="muted small">Orthographic views can under-determine a solid. Confirm hidden faces before calling any solid “verified” — ARQORA labels it inferred until you do.</p>
        </div>
      </div>
    </div>
  </div>;
}
