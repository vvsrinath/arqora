import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArqoraProject, Institution } from '../core/model/types';
import { newProject, ensureActivePage, uid, CURRENT_SCHEMA } from '../core/model/types';
import { loadAllProjects, saveProjectLocal, deleteProject, exportArch, importArch, downloadBlob, exportAllArchZip, exportProjectPng, buildPrintHtml, buildSheetPdf, findRecoveredProjects, getLastSaveHealth, flushProjectNow } from '../core/storage/arch';
import { shapesToDxf } from '../core/geometry/dxfExport';
const VectorStudio = React.lazy(()=>import('../studios/vector/VectorStudio'));
const TraceStudio = React.lazy(()=>import('../studios/trace/TraceStudio'));
const OrthoStudio = React.lazy(()=>import('../studios/orthographic/OrthoStudio'));
const SheetsStudio = React.lazy(()=>import('../studios/sheets/SheetsStudio'));
const CampusStudio = React.lazy(()=>import('../studios/campus/CampusStudio'));
const ReviewStudio = React.lazy(()=>import('../studios/review/ReviewStudio'));
const UtilitiesStudio = React.lazy(()=>import('../studios/utilities/UtilitiesStudio'));
const LearnStudio = React.lazy(()=>import('../studios/learn/LearnStudio'));
const PortfolioStudio = React.lazy(()=>import('../studios/portfolio/PortfolioStudio'));
import { getPerfSettings, setPerfMode, friendlyTitleForMode, type PerfMode } from '../core/perf';
import { LangProvider, useLang, useT, translate, storedLang, persistLang, LANGS, type Lang } from '../core/i18n';
import { detectPlatform, installSteps, isStandaloneNow } from '../core/install';
import { decodePreset, stashPendingPreset, takePendingPreset, applyPresetToProject, encodePreset, type ClassPreset } from '../core/preset';
import { buildDemoProject, buildSample, SAMPLES, type SampleKind } from '../core/demo';
import { storageEstimate, opfsAvailable } from '../core/storage/opfs';
import { runPrivacyAudit, type PrivacyCheck as PC } from '../core/privacy';
import { migrateProject } from '../core/storage/migrate';

type View='landing'|'home'|'projects'|'learn'|'trace'|'draw'|'ortho'|'sheets'|'campus'|'portfolio'|'review'|'utilities'|'settings';
const NAV:{id:View;label:string;icon:string}[]=[
  {id:'home',label:'Home',icon:'⌂'},{id:'learn',label:'Learn',icon:'★'},{id:'projects',label:'My Drawings',icon:'▦'},{id:'trace',label:'Trace',icon:'◐'},{id:'draw',label:'Draw',icon:'✎'},{id:'ortho',label:'Orthographic Lab',icon:'⧈'},{id:'sheets',label:'Sheets',icon:'⎙'},{id:'campus',label:'Academic Profile',icon:'§'},{id:'portfolio',label:'Arch Profile',icon:'▣'},{id:'review',label:'Review',icon:'✓'},{id:'utilities',label:'Utilities',icon:'⚙'},{id:'settings',label:'Settings',icon:'☰'},
];
const MOBILE:View[]=['home','draw','ortho']; // Home · Studio (Draw) · 3D Check (Ortho) + Kit drawer — Trace lives in the Kit/Home
const MOBILE_LABELS: Partial<Record<View,string>> = { home:'Home', draw:'Studio', ortho:'3D Check' };

type Theme='light'|'dark'|'butter'|'blueprint'|'system'|'highcontrast';
type Mode='beginner'|'standard'|'advanced';

function ls<T>(k:string,def:T):T{ try{ const v=localStorage.getItem(k); return v?JSON.parse(v):def; }catch{ return def; } }


class StudioErrorBoundary extends React.Component<{ children: React.ReactNode; resetKey: string; diagnostics?: { view: string; projectName?: string; shapes?: number } }, { err: string | null; copied: boolean }> {
  state = { err: null as string | null, copied: false };
  static getDerivedStateFromError(e: unknown) { return { err: e instanceof Error ? e.message : String(e) }; }
  componentDidCatch(e: unknown) { console.error('[ARQORA studio error]', e); }
  render() {
    if (this.state.err) { const isChunk=/dynamically imported module|module script failed|ChunkLoadError|Loading chunk/i.test(this.state.err); return <div className="card" role="alert">
      <h2 style={{marginTop:0}}>{isChunk? 'A new app version is ready — reload to finish updating' : 'That screen hit a problem — your work is safe'}</h2>
      <p className="muted">{isChunk? 'This happens right after an update while an old tab is still open. Your projects are saved on this device; reloading loads the new version safely.' : 'Your project autosaves locally and was not changed.'} Error: {this.state.err}</p>
      <div className="row wrap"><button className="btn" onClick={() => this.setState({ err: null })}>Try again</button>
      <button className="btn secondary" onClick={() => location.reload()}>Reload app</button>
      <button className="btn secondary" onClick={async () => { const payload = { error: this.state.err, view: this.props.diagnostics?.view, project: this.props.diagnostics?.projectName, shapes: this.props.diagnostics?.shapes, when: new Date().toISOString(), ua: navigator.userAgent }; try { await navigator.clipboard.writeText(JSON.stringify(payload, null, 2)); this.setState({ copied: true }); } catch { this.setState({ copied: true }); } }}>{this.state.copied ? '✓ Copied — paste anywhere to send it' : 'Copy Error + Project State'}</button></div>
      <p className="muted small">Tip: export a .arch backup from Projects before reloading if a drawing matters.</p></div>; }
    return this.props.children;
  }
}

function relSaved(ts: number | null, now: number): string {
  if (!ts) return 'Saved locally';
  const sec = Math.floor((now - ts) / 1000);
  if (sec < 20) return 'Just now';
  if (sec < 60) return sec + 's ago';
  const min = Math.floor(sec / 60);
  if (min < 60) return min + 'm ago';
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
export default function App(){
  const [projects,setProjects]=useState<ArqoraProject[]>([]);
  const [loadingProjects,setLoadingProjects]=useState(true);
  const [project,setProject]=useState<ArqoraProject|null>(null);
  const [view,setView]=useState<View>(()=>{ try{ const v=new URLSearchParams(location.search).get('view'); const valid:View[]=['home','projects','learn','trace','draw','ortho','sheets','campus','portfolio','review','utilities','settings']; const entered=localStorage.getItem('arqora:entered')==='1'||!!v; if(!entered) return 'landing'; return v&&valid.includes(v as View)? v as View:'home'; }catch{ return 'landing'; } });
  const enterApp=useCallback(()=>{ try{ localStorage.setItem('arqora:entered','1'); }catch{} setView('home'); },[]);
  const [installed,setInstalled]=useState(()=>isStandaloneNow());
  const [online,setOnline]=useState(()=>navigator.onLine);
  const [showInstallGuide,setShowInstallGuide]=useState(false);
  const platform=detectPlatform(navigator.userAgent);
  const [theme,setTheme]=useState<Theme>(()=>ls('arqora:theme','light'));
  const [mode,setMode]=useState<Mode>(()=>ls('arqora:mode','beginner'));
  const [textSize,setTextSize]=useState<number>(()=>ls('arqora:textsize',15));
  const [institutions,setInstitutionsState]=useState<Institution[]>(()=>ls('arqora:institutions',[]));
  const [toast,setToast]=useState(''); const [saveState,setSaveState]=useState<'saved'|'saving'|'error'>('saved');
  const [lastSavedAt,setLastSavedAt]=useState<number|null>(null); const [nowTick,setNowTick]=useState(()=>Date.now());
  const [moreDrawer,setMoreDrawer]=useState(false);
  const [backupDue,setBackupDue]=useState<boolean>(()=>{ try{ const t=+(JSON.parse(localStorage.getItem('arqora:last-export')||'0')); return !t || (Date.now()-t)>7*24*3600*1000; }catch{ return false; } });
  const [recovered,setRecovered]=useState<ArqoraProject[]>([]);
  const [storageWarn,setStorageWarn]=useState<{usedMB:number;quotaMB:number}|null>(null);
  const projectRef=useRef<ArqoraProject|null>(null);
  const [paletteOpen,setPaletteOpen]=useState(false); const [paletteQ,setPaletteQ]=useState('');
  const [showNew,setShowNew]=useState(false); const [newName,setNewName]=useState('');
  const [showShortcuts,setShowShortcuts]=useState(false);
  const [exportOpen,setExportOpen]=useState(false);
  const [perfMode,setPerfModeState]=useState<PerfMode>(()=>ls('arqora:perf','auto'));
  const perf=useMemo(()=>getPerfSettings(),[perfMode]);
  const [uiLang,setUiLang]=useState<Lang>(()=>storedLang()); const tt=(k:string)=>translate(uiLang,k);
  const [visited,setVisited]=useState<Record<string,boolean>>(()=>ls('arqora:visited',{}));
  const [installEvt,setInstallEvt]=useState<any>(null);
  const [installDismissed,setInstallDismissed]=useState<boolean>(()=>{ try{ const d=JSON.parse(localStorage.getItem('arqora:install-dismissed')||'0'); return !!d && (Date.now()-d)<7*24*3600*1000; }catch{ return false; } });
  useEffect(()=>{ const h=(e:any)=>{ e.preventDefault(); setInstallEvt(e); }; window.addEventListener('beforeinstallprompt',h);
    const h2=()=>{ if((window as any).__bip) setInstallEvt((window as any).__bip); }; window.addEventListener('arqora:bip',h2); h2();
    const ai=()=>{ setInstalled(true); notify('ARQORA installed ✓ It now opens like a native app.'); };
    window.addEventListener('appinstalled',ai);
    if(isStandaloneNow()){ document.documentElement.classList.add('standalone'); setInstalled(true); }
    const onL=()=>setOnline(true), onF=()=>setOnline(false); window.addEventListener('online',onL); window.addEventListener('offline',onF);
    return ()=>{ window.removeEventListener('beforeinstallprompt',h); window.removeEventListener('arqora:bip',h2); window.removeEventListener('appinstalled',ai); window.removeEventListener('online',onL); window.removeEventListener('offline',onF); }; },[]);
  const [updateReady,setUpdateReady]=useState(false);
  useEffect(()=>{ const h=()=>setUpdateReady(true); window.addEventListener('arqora:update-ready',h); return ()=>window.removeEventListener('arqora:update-ready',h); },[]);
  const doInstall=async()=>{
    if(installed){ notify('ARQORA is already installed on this device ✓'); return; }
    const evt = installEvt || (window as any).__bip;
    if(evt){ try{ evt.prompt(); const c=await evt.userChoice; if(c?.outcome==='accepted') notify('Installing ARQORA… ✓ Works offline after first load.'); setInstallEvt(null); return; }catch{} }
    // No programmatic prompt available (iPhone Safari, or Chrome hasn't offered it yet): open the 2-tap guide.
    setShowInstallGuide(true);
  };
  const dismissInstall=()=>{ setInstallDismissed(true); try{localStorage.setItem('arqora:install-dismissed',JSON.stringify(Date.now()));}catch{} };
  // Auto-hide header + bottom dock while drawing on small screens — canvas gets every pixel; chrome returns on finger lift.
  useEffect(()=>{ const dn=(e:PointerEvent)=>{ const t=e.target as HTMLElement|null; const onCanvasSvg = !!t?.closest?.('svg'); if(onCanvasSvg && t?.closest?.('.draw-canvas')) document.body.classList.add('drawing-active'); }; const up=()=>document.body.classList.remove('drawing-active'); window.addEventListener('pointerdown',dn,true); window.addEventListener('pointerup',up,true); window.addEventListener('pointercancel',up,true); return ()=>{ window.removeEventListener('pointerdown',dn,true); window.removeEventListener('pointerup',up,true); window.removeEventListener('pointercancel',up,true); document.body.classList.remove('drawing-active'); }; },[]);
  const goView=useCallback((v:View)=>{ setView(v); setVisited(prev=>{ if(prev[v]!) return prev; const n={...prev,[v]:true}; try{localStorage.setItem('arqora:visited',JSON.stringify(n));}catch{} return n; }); },[]);
  const undoStack=useRef<{proj:ArqoraProject;label:string}[]>([]); const redoStack=useRef<ArqoraProject[]>([]);
  const saveTimer=useRef<any>(null); const fileRef=useRef<HTMLInputElement>(null);
  const toastTimer=useRef<any>(null);

  const notify=useCallback((m:string)=>{ setToast(m); clearTimeout(toastTimer.current); toastTimer.current=setTimeout(()=>setToast(''),4200); },[]);

  useEffect(()=>{ (async()=>{ try{ const list=await loadAllProjects(); setProjects(list); if(list[0]!){ setProject(ensureActivePage(JSON.parse(JSON.stringify(list[0]!)))); }
    try{ const rec=await findRecoveredProjects(list); if(rec.length){ let dismissed:string[]=[]; try{ dismissed=JSON.parse(localStorage.getItem('arqora:recovery-dismissed')||'[]'); }catch{} const sig=(x:ArqoraProject)=>`${x.id}:${x.updatedAt}`; const fresh=rec.filter(x=>!dismissed.includes(sig(x))); if(fresh.length) setRecovered(fresh); } }catch{}
    try{ const est=await storageEstimate(); if(est && est.quotaMB>0 && est.usedMB/est.quotaMB>0.9) setStorageWarn(est); }catch{}
  }catch{} finally{ setLoadingProjects(false); } })(); },[]);
  useEffect(()=>{ projectRef.current=project; },[project]);
  // Flush the current project on tab close/hide so a mid-edit kill loses at most the last seconds.
  useEffect(()=>{ const flush=()=>{ const pj=projectRef.current; if(!pj) return; try{ clearTimeout(saveTimer.current); void saveProjectLocal(pj, projectsRef.current); }catch{} }; window.addEventListener('pagehide',flush); return ()=>window.removeEventListener('pagehide',flush); },[]);
  const dismissRecovered=(x:ArqoraProject)=>{ try{ const sig=`${x.id}:${x.updatedAt}`; const cur=JSON.parse(localStorage.getItem('arqora:recovery-dismissed')||'[]'); localStorage.setItem('arqora:recovery-dismissed',JSON.stringify([...new Set([...cur,sig])])); }catch{} setRecovered(prev=>prev.filter(y=>y.id!==x.id)); };
  const restoreRecovered=async(x:ArqoraProject)=>{ const np=ensureActivePage(JSON.parse(JSON.stringify(x))); const next=await saveProjectLocal(np,projectsRef.current); setProjects(next); projectsRef.current=next; setProject(np); setRecovered(prev=>prev.filter(y=>y.id!==x.id)); setView('draw'); notify(`Recovered autosave restored: “${np.name}”.`); };
  // Shared class preset (?preset=...): stash on load, apply once a project is ready
  useEffect(()=>{ try{ const q=new URLSearchParams(location.search).get('preset'); if(q){ const d=decodePreset(q); if(d) stashPendingPreset(d); const u=new URL(location.href); u.searchParams.delete('preset'); history.replaceState(null,'',u.toString()); } }catch{} },[]);
  useEffect(()=>{ if(!project||loadingProjects) return; const pend=takePendingPreset(); if(pend){ const np=applyPresetToProject(project,pend); setProject(np); setTimeout(()=>persist(np),400); notify('Class preset applied: college, subject, roll no., sheet and projection are set. Check Campus to customise.'); } },[project?.id,loadingProjects]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{ const iv=setInterval(()=>setNowTick(Date.now()),15000); return ()=>clearInterval(iv); },[]);
  useEffect(()=>{ document.documentElement.dataset.theme = theme; document.documentElement.style.fontSize=textSize+'px'; document.documentElement.dataset.mode = mode==='beginner' ? 'beginner' : mode; try{localStorage.setItem('arqora:theme',JSON.stringify(theme)); localStorage.setItem('arqora:mode',JSON.stringify(mode)); localStorage.setItem('arqora:textsize',JSON.stringify(textSize));}catch{} },[theme,mode,textSize]);

  const setInstitutions=(v:Institution[])=>{ setInstitutionsState(v); try{localStorage.setItem('arqora:institutions',JSON.stringify(v));}catch{} };

  const persist=useCallback(async(p:ArqoraProject)=>{ setSaveState('saving'); try{ const next=await saveProjectLocal(p, projectsRef.current); setProjects(next); projectsRef.current=next; const h=getLastSaveHealth(); const anyOk=!h||h.lsOk||h.idbOk||h.opfsOk===true; setSaveState(anyOk?'saved':'error'); if(anyOk) setLastSavedAt(Date.now()); if(h&&!h.lsOk&&anyOk){ /* saved via IndexedDB/OPFS fallback */ } }catch{ setSaveState('error'); } },[]);
  const projectsRef=useRef<ArqoraProject[]>([]); useEffect(()=>{ projectsRef.current=projects; },[projects]);

  const mutate=useCallback((fn:(p:ArqoraProject)=>ArqoraProject,label='edit')=>{
    setProject(prev=>{ if(!prev) return prev; undoStack.current.push({proj:JSON.parse(JSON.stringify(prev)),label}); const __lim=getPerfSettings().undoLimit; if(undoStack.current.length>__lim) undoStack.current.shift(); redoStack.current=[];
      const next=ensureActivePage(fn(JSON.parse(JSON.stringify(prev)))); next.updatedAt=new Date().toISOString();
      clearTimeout(saveTimer.current); saveTimer.current=setTimeout(()=>persist(next),700);
      return next; });
  },[persist]);

  const updateLive=useCallback((fn:(p:ArqoraProject)=>ArqoraProject)=>{
    setProject(prev=>{ if(!prev) return prev; const next=ensureActivePage(fn(JSON.parse(JSON.stringify(prev)))); return next; });
  },[]);
  const pushUndo=useCallback((label='change')=>{
    setProject(prev=>{ if(prev){ undoStack.current.push({proj:JSON.parse(JSON.stringify(prev)),label}); const __lim=getPerfSettings().undoLimit; while(undoStack.current.length>__lim) undoStack.current.shift(); redoStack.current=[]; } return prev; });
  },[]);
  const commitLive=useCallback((label='edit')=>{ setProject(prev=>{ if(!prev) return prev; clearTimeout(saveTimer.current); saveTimer.current=setTimeout(()=>persist(prev),500); return prev; }); },[persist]);
  const undo=()=>{ const top=undoStack.current.pop(); if(!top||!project) return notify('Nothing to undo.'); redoStack.current.push(JSON.parse(JSON.stringify(project))); setProject(top.proj); clearTimeout(saveTimer.current); saveTimer.current=setTimeout(()=>persist(top.proj),300); notify(`Undid: ${top.label}`); };
  const redo=()=>{ const prev=redoStack.current.pop(); if(!prev||!project) return notify('Nothing to redo.'); undoStack.current.push({proj:JSON.parse(JSON.stringify(project)),label:'redo'}); setProject(prev); clearTimeout(saveTimer.current); saveTimer.current=setTimeout(()=>persist(prev),300); };

  useEffect(()=>{ // Discourage casual inspection (client apps cannot fully prevent this; determined users can bypass — code is also public on GitHub)
    const blockInspector=(e:KeyboardEvent)=>{ const k=e.key.toLowerCase(); if(e.key==='F12'||((e.ctrlKey||e.metaKey)&&e.shiftKey&&['i','j','c'].includes(k))||((e.ctrlKey||e.metaKey)&&k==='u')){ e.preventDefault(); notify('Developer tools are disabled in ARQORA.'); } };
    const blockCtx=(e:MouseEvent)=>{ const t=e.target as HTMLElement; if(t.closest('.canvas-wrap')||t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t instanceof HTMLSelectElement) return; e.preventDefault(); };
    window.addEventListener('keydown',blockInspector,true); document.addEventListener('contextmenu',blockCtx,true);
    return ()=>{ window.removeEventListener('keydown',blockInspector,true); document.removeEventListener('contextmenu',blockCtx,true); };
  },[]);
  useEffect(()=>{ const h=(e:KeyboardEvent)=>{ const tag=(e.target as HTMLElement)?.tagName; const typing=tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT';
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){ e.preventDefault(); setPaletteOpen(v=>!v); }
    if(!typing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){ e.preventDefault(); e.shiftKey?redo():undo(); }
    if(!typing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){ e.preventDefault(); redo(); }
    if(!typing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){ e.preventDefault(); if(project) persist(project).then(()=>notify('Saved locally ✓')); }
  }; window.addEventListener('keydown',h); return ()=>window.removeEventListener('keydown',h); });

  const flushCurrent=useCallback(()=>{ const pj=projectRef.current; if(pj){ try{ const next=flushProjectNow(pj, projectsRef.current); projectsRef.current=next; }catch{} } },[]);
  const createProject=async(name:string)=>{ const p=newProject(name||'Untitled project'); ensureActivePage(p); const next=await saveProjectLocal(p,projects); setProjects(next); projectsRef.current=next; setProject(p); undoStack.current=[]; redoStack.current=[]; setShowNew(false); setView('draw'); notify(`Project “${p.name}” created. Draw something, then it autosaves.`); };
  const createSample=async(kind:SampleKind)=>{ const p=buildSample(kind); ensureActivePage(p); const next=await saveProjectLocal(p,projects); setProjects(next); projectsRef.current=next; setProject(p); undoStack.current=[]; redoStack.current=[]; setView(kind==='jury'? 'sheets':'draw'); notify(`Sample loaded: ${p.name} — pinch, toggle layers, export a PDF.`); };
  const createDemo=async()=>{ const p=buildDemoProject(); ensureActivePage(p); const next=await saveProjectLocal(p,projects); setProjects(next); projectsRef.current=next; setProject(p); undoStack.current=[]; redoStack.current=[]; setView('draw'); notify('Demo house loaded — explore Draw, Orthographic Lab and Sheets. Delete it anytime from Projects.'); };
  const openProject=(id:string)=>{ const p=projects.find(x=>x.id===id); if(p){ setProject(ensureActivePage(JSON.parse(JSON.stringify(p)))); undoStack.current=[]; redoStack.current=[]; setView('draw'); notify(`Opened “${p.name}”.`);} };
  const removeProject=async(id:string)=>{ if(!confirm('Delete this project permanently from this device? Export a .arch backup first if unsure.')) return; const next=await deleteProject(id,projects); setProjects(next); projectsRef.current=next; if(project?.id===id) setProject(next[0]!?ensureActivePage(JSON.parse(JSON.stringify(next[0]!))):null); notify('Project deleted.'); };
  const exportCurrent=async()=>{ if(!project) return; const b=await exportArch(project); downloadBlob(b,`${project.name.replace(/\s+/g,'-')}.arch`); try{localStorage.setItem('arqora:last-export',JSON.stringify(Date.now()));}catch{} setBackupDue(false); notify('Exported .arch (ZIP container). Keep a copy — browser storage can be evicted.'); };
  const exportCurrentPng=async()=>{ if(!project) return; try{ const b=await exportProjectPng(project); downloadBlob(b,`${project.name.replace(/\s+/g,'-')}.png`); try{localStorage.setItem('arqora:last-export',JSON.stringify(Date.now()));}catch{} notify('PNG exported (2000px wide). For print, use PDF.'); }catch{ notify('PNG export failed in this browser.'); } setExportOpen(false); };
  const exportCurrentPdf=async()=>{ if(!project) return; setExportOpen(false); const pg=project.pages.find(x=>x.id===project.activePageId)||project.pages[0]!; try{ const blob=await buildSheetPdf(project,pg,institutions); downloadBlob(blob,`${project.name.replace(/\s+/g,'-')}-${pg.name.replace(/\s+/g,'-')}.pdf`); notify('Vector PDF downloaded (true page size, infinite DPI). For plotter-perfect output use Sheets → Print (browser).'); }catch(e:any){ notify('Direct PDF failed: '+(e?.message||'unknown')+' — opening Sheets print instead.'); goView('sheets'); setTimeout(()=>window.print(),700); } };
  const importFile=async(f:File)=>{ try{ const p=await importArch(f); ensureActivePage(p); const next=await saveProjectLocal(p,projects); setProjects(next); projectsRef.current=next; setProject(p); setView('draw'); notify(`Imported “${p.name}” ✓`); }catch(e:any){ notify(`Import failed: ${e.message||e}`); } };

  const paletteItems=useMemo(()=>[
    ...NAV.map(n=>({label:`Go to ${n.label}`,action:()=>setView(n.id)})),
    {label:'New project',action:()=>setShowNew(true)},
    {label:'Export .arch',action:exportCurrent},
    {label:'Import .arch',action:()=>fileRef.current?.click()},
    {label:'Undo (Ctrl+Z)',action:undo},{label:'Redo (Ctrl+Shift+Z)',action:redo},
    {label:'Toggle dark theme',action:()=>setTheme(t=>t==='dark'?'light':'dark')},
    {label:'Keyboard shortcuts',action:()=>setShowShortcuts(true)},
  ],[project,theme]);

  const renderView=()=>{
    if(loadingProjects) return <div className="card"><div className="skeleton" style={{minHeight:160}} aria-label="Loading your drawings"/><p className="muted" style={{marginTop:10}}>Opening your drawings from this device…</p></div>;
    if(!project && !['home','projects','settings','landing'].includes(view)) return <div className="card"><h2>Create a project to get started</h2><p className="muted">Your drawings, sheets and academic profile live inside a project.</p><button className="btn" onClick={()=>setShowNew(true)}>New project</button></div>;
    switch(view){
      case 'home': return <Home projects={projects} project={project} open={openProject} create={()=>setShowNew(true)} demo={createDemo} onSample={createSample} backup={exportCurrent} go={goView} mode={mode} canInstall={!!installEvt} installed={installed} onInstall={()=>installEvt? doInstall(): setShowInstallGuide(true)} platform={platform}/>;
      case 'projects': return <Projects projects={projects} currentId={project?.id} open={openProject} remove={removeProject} create={()=>setShowNew(true)} importF={()=>fileRef.current?.click()} exportP={async(p:ArqoraProject)=>downloadBlob(await exportArch(p),`${p.name.replace(/\s+/g,'-')}.arch`)} notify={notify}
      exportPng={async(p:ArqoraProject)=>{ const b=await exportProjectPng(p); downloadBlob(b,`${p.name.replace(/\s+/g,'-')}.png`); }}
      exportPdfHtml={(p:ArqoraProject)=>downloadBlob(new Blob([buildPrintHtml(p)],{type:'text/html'}),`${p.name.replace(/\s+/g,'-')}-sheets.html`)}/>;
      case 'trace': return project? <TraceStudio project={project} update={mutate} notify={notify} goDraw={()=>goView('draw')} onCameraCapture={flushCurrent}/>:null;
      case 'learn': return <LearnStudio project={project} visited={visited} go={(v)=>goView(v as View)}/>;
      case 'draw': return project? <VectorStudio project={project} update={mutate} updateLive={updateLive} pushUndo={pushUndo} commitLive={commitLive} mode={mode} notify={notify} onOpenTrace={()=>goView('trace')} onUndo={undo} onRedo={redo} onLoadSample={()=>createSample('jury')} onLoadSampleKind={(k:string)=>createSample(k as SampleKind)} perfLight={perf.light} onPlaceOnSheet={()=>goView('sheets')}/>:null;
      case 'ortho': return project? <OrthoStudio project={project} update={mutate} notify={notify} goSheets={()=>goView('sheets')}/>:null;
      case 'sheets': return project? <SheetsStudio project={project} institutions={institutions} update={mutate} notify={notify} goCampus={()=>goView('campus')} goDraw={()=>goView('draw')}/>:null;
      case 'campus': return project? <CampusStudio project={project} institutions={institutions} setInstitutions={setInstitutions} update={mutate} notify={notify}/>:null;
      case 'portfolio': return <PortfolioStudio projects={projects} current={project} open={openProject} go={(v)=>goView(v as View)} notify={notify}/>;
      case 'review': return project? <ReviewStudio project={project} update={mutate} notify={notify}/>:null;
      case 'utilities': return project? <UtilitiesStudio project={project} update={mutate} notify={notify}/>:null;
      case 'settings': return <Settings theme={theme} setTheme={setTheme} mode={mode} setMode={setMode} perfMode={perfMode} perfReason={perf.reason} perfLight={perf.light} onPerf={(m:PerfMode)=>{ setPerfMode(m); setPerfModeState(m); notify(m==='light'?'Light mode on — better for small phones.':m==='full'?'Full quality on.':'Automatic performance mode on.'); }} textSize={textSize} setTextSize={setTextSize} notify={notify} shortcuts={()=>setShowShortcuts(true)} onRecoverProject={async(p)=>{ const np=ensureActivePage(p); const next=await saveProjectLocal(np,projects); setProjects(next); projectsRef.current=next; setProject(np); setView('draw'); notify('Recovered project opened.'); }} exportAll={async()=>{ const b=new Blob([JSON.stringify(projects,null,2)],{type:'application/json'}); downloadBlob(b,'arqora-backup.json'); }}/>;
      default: return null;
    }
  };

  const fullBleed = ['draw','sheets'].includes(view);
  if(view==='landing') return <LangProvider initial={uiLang} onChange={(l)=>{ setUiLang(l); persistLang(l); }}><Landing onEnter={enterApp} onDemo={async()=>{ enterApp(); await createDemo(); }} onSampleSheet={async()=>{ enterApp(); await createDemo(); setView('sheets'); }} onInstall={doInstall} canInstall={!!installEvt} installed={installed} platform={platform}/></LangProvider>;
  return <LangProvider key={uiLang} initial={uiLang} onChange={(l)=>{ setUiLang(l); persistLang(l); }}><div className="shell">
    <a className="skip-link" href="#main-content">Skip to main content</a><aside className="sidebar no-print" aria-label="Primary">
      <div className="brand">ARQORA<small>From Hand Sketch to Architectural Reality</small></div>
      <button className="btn small secondary" onClick={()=>setPaletteOpen(true)} style={{marginBottom:8}}>🔍 Command palette <span className="kbd">Ctrl K</span></button>
      {NAV.filter(n=>['home','projects','trace','draw','ortho','sheets'].includes(n.id)).map(n=> mode==='beginner' && ['ortho','utilities','review'].includes(n.id)? null :
        <button key={n.id} className={`nav-btn ${view===n.id?'active':''}`} onClick={()=>goView(n.id)} aria-current={view===n.id?'page':undefined}><span aria-hidden>{n.icon}</span>{tt('nav.'+n.id)}</button>)}
      <div className="nav-kit-label" aria-hidden>Studio Kit</div>
      {NAV.filter(n=>!['home','projects','trace','draw','ortho','sheets'].includes(n.id)).map(n=> mode==='beginner' && ['ortho','utilities','review'].includes(n.id)? null :
        <button key={n.id} className={`nav-btn ${view===n.id?'active':''}`} onClick={()=>goView(n.id)} aria-current={view===n.id?'page':undefined}><span aria-hidden>{n.icon}</span>{tt('nav.'+n.id)}</button>)}
      <button className="nav-btn" onClick={()=>setView('landing')} aria-label="Open landing page">🌐 Website</button>
      {project && <div style={{marginTop:'auto',borderTop:'1px solid var(--border)',paddingTop:10}} className="small muted">
        <div><strong style={{color:'var(--text)'}}>{project.name}</strong></div>
        <div>{project.shapes.length} shapes · r{project.revision} · <span style={{color: saveState==='saved'?'var(--ok)':saveState==='saving'?'var(--warn)':'var(--danger)'}}>{saveState==='saved'?'● '+tt('common.savedLocally'):saveState==='saving'?'● '+tt('common.saving'):'● Save error'}</span></div>
        <div className="row" style={{marginTop:6}}><button className="icon-btn small" onClick={undo} title="Undo Ctrl+Z">↩ {tt('common.undo')}</button><button className="icon-btn small" onClick={redo} title="Redo">↪ {tt('common.redo')}</button></div>
      </div>}
    </aside>

    <main id="main-content" className={`main ${fullBleed?'full':''}`} style={fullBleed?{padding:'12px 12px calc(84px + env(safe-area-inset-bottom))'}:undefined}>
      <div className="row wrap no-print app-header" style={{marginBottom:12}}>
        <strong style={{fontSize:'1.05rem',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',maxWidth:340}}>{project? `${project.name} › `:''}{tt('nav.'+view)}</strong>{project && <span className="chip mono" title="Autosave status on this device — ARQORA stores everything locally (IndexedDB/OPFS), no account, no cloud">{saveState==='saved'?(lastSavedAt?`Saved locally • ${relSaved(lastSavedAt,nowTick)}`:'Saved locally ✓'):saveState==='saving'?'Saving…':'Save error — storage full?'}</span>}
        {project && backupDue && projects.length>0 && <button className="btn small secondary" onClick={exportCurrent} title="Download a .arch backup of this project — the safest copy, kept outside the browser">⬇ Backup .arch</button>}
        <span className="chip">{friendlyTitleForMode(mode)} mode</span>
        {project && <span className="chip mono mobile-scale-badge" title="Drawing scale">{project.scale}</span>}
        <span className={`chip ${online?'':'err'}`} title={online?'You are online — ARQORA still works fully offline':'Offline — everything still works, saved on this device'}>{online?'● Online':'● Offline ready'}</span>
        <span className="spacer"/>
        {project && <><button className="btn small secondary" onClick={undo}>↩ {tt('common.undo')}</button><button className="btn small secondary" onClick={redo}>↪ {tt('common.redo')}</button><button className="btn small secondary" onClick={()=>project&&persist(project).then(()=>notify('Saved ✓'))} >{tt('common.save')}</button><span style={{position:'relative',display:'inline-block'}}><button className="btn small btn-primary-cta" onClick={()=>setExportOpen(v=>!v)} aria-haspopup="menu" aria-expanded={exportOpen}>Export ▾</button>
        {exportOpen && <span role="menu" style={{position:'absolute',right:0,top:'calc(100% + 6px)',zIndex:80,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:8,display:'flex',flexDirection:'column',gap:6,minWidth:230,boxShadow:'0 16px 40px rgba(0,0,0,0.16)'}} onMouseLeave={()=>setExportOpen(false)}>
          <button className="btn small secondary" onClick={()=>{ exportCurrent(); setExportOpen(false); }}>⬇ .arch project file</button>
          <button className="btn small secondary" onClick={exportCurrentPdf}>⬇ PDF (direct, this sheet)</button>
          <button className="btn small secondary" onClick={exportCurrentPng}>⬇ PNG image</button>
          <button className="btn small secondary" onClick={async()=>{ if(!project) return; const b=new Blob([shapesToDxf(project.shapes)],{type:'application/dxf'}); downloadBlob(b,`${project.name.replace(/\s+/g,'-')}.dxf`); setExportOpen(false); notify('DXF exported (ASCII, mm) — opens directly in AutoCAD.'); }}>⬇ DXF for AutoCAD</button>
          <button className="btn small secondary" onClick={async()=>{ if(!project) return; const b=new Blob([buildPrintHtml(project)],{type:'text/html'}); downloadBlob(b,`${project.name.replace(/\s+/g,'-')}-sheets.html`); setExportOpen(false); notify('All-sheets HTML downloaded — open it and Print → Save as PDF (multi-page).'); }}>⬇ All sheets PDF pack (HTML)</button>
        </span>}</span></>}
        <button className="btn small secondary" onClick={()=>setPaletteOpen(true)} aria-label={tt('app.commandPalette')}>🔍 ⌘K</button>
      </div>
      {recovered.length>0 && <div className="card no-print" role="alert" style={{borderColor:'var(--warn)',marginBottom:12}}>
        <h3 style={{marginTop:0}}>🛟 Recovered autosave found</h3>
        <p className="muted">A previous version of your work was kept safe on this device when the last save did not finish cleanly. Restore keeps the current copy too — you can Undo after restoring.</p>
        {recovered.map(x=>(
          <div key={x.id} className="row wrap" style={{marginBottom:8}}>
            <span style={{flex:1,minWidth:180}}><strong>{x.name}</strong> <span className="muted small">backup saved {new Date(x.updatedAt).toLocaleString()} · {x.shapes.length} shapes</span></span>
            <button className="btn small" onClick={()=>restoreRecovered(x)}>Restore this version</button>
            <button className="btn small secondary" onClick={()=>dismissRecovered(x)}>Dismiss</button>
          </div>))}
      </div>}
      {storageWarn && <div className="card no-print" role="alert" style={{borderColor:'var(--danger)',marginBottom:12}}>
        <h3 style={{marginTop:0}}>⚠ Device storage is almost full</h3>
        <p className="muted">ARQORA is using about {storageWarn.usedMB.toFixed(0)} MB of {storageWarn.quotaMB.toFixed(0)} MB on this browser. Autosave still works, but export .arch backups now so nothing is lost if the browser clears space.</p>
        <div className="row wrap"><button className="btn small" disabled={!project} onClick={exportCurrent}>Export .arch backup now</button><button className="btn small secondary" onClick={()=>setStorageWarn(null)}>Dismiss</button></div>
      </div>}
      {saveState==='error' && <div className="card no-print" role="alert" style={{borderColor:'var(--danger)',marginBottom:12}}>
        <h3 style={{marginTop:0}}>⚠ Could not save on this device</h3>
        <p className="muted">Every local store failed (storage is likely full). Your work is still on screen — export a .arch backup right away, then free browser storage and press Retry.</p>
        <div className="row wrap"><button className="btn small" disabled={!project} onClick={exportCurrent}>Export .arch backup now</button><button className="btn small secondary" disabled={!project} onClick={()=>project&&persist(project).then(()=>notify('Retry save done — check the Saved chip.'))}>Retry save</button></div>
      </div>}
      <StudioErrorBoundary resetKey={view+ (project?.id||'')} diagnostics={{view, projectName: project?.name, shapes: project?.shapes.length}}><React.Suspense fallback={<div className="card"><div className="skeleton" aria-label="Loading…"/><p className="muted" style={{marginTop:10}}>Opening… this loads only what you tapped, so the phone stays fast.</p></div>}>{renderView()}</React.Suspense></StudioErrorBoundary>
      <footer className="muted small no-print" style={{marginTop:28,textAlign:'center'}}>ARQORA 4.0.0 · © 2026 Srinath Vatchavari Venkateshan — All rights reserved · Created & developed by Srinath Vatchavari Venkateshan · Offline-first PWA · Projects stored locally — export .arch backups regularly.</footer>
    </main>

    <nav className="bottom-nav no-print" aria-label="Mobile navigation">
      {MOBILE.map(id=>{ const n=NAV.find(x=>x.id===id)!; return <button key={id} className={view===id?'active':''} onClick={()=>goView(id)} aria-current={view===id?'page':undefined}><span aria-hidden style={{fontSize:'1.15rem'}}>{n.icon}</span>{MOBILE_LABELS[id]!||tt('nav.'+n.id)}</button>; })}
      <button onClick={()=>setMoreDrawer(true)} aria-label="Studio Kit" aria-haspopup="dialog"><span style={{fontSize:'1.15rem'}}>▦</span>Kit</button>
    </nav>
    {moreDrawer && <div className="more-drawer-backdrop no-print" onClick={()=>setMoreDrawer(false)}><div className="more-drawer" role="dialog" aria-modal="true" aria-label="More tools" onClick={e=>e.stopPropagation()}>
      <div className="row"><strong>▦ Studio Kit</strong><span className="spacer"/><button className="icon-btn small" aria-label="Close studio kit" onClick={()=>setMoreDrawer(false)}>✕</button></div>
      <p className="muted small">Home, Studio and 3D Check stay in the bottom bar — Trace, Sheets and every other tool lives in your Studio Kit.</p>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:10}}>
        {NAV.map(n=> mode==='beginner' && ['ortho','utilities','review'].includes(n.id)? null :
          <button key={n.id} className={`nav-btn ${view===n.id?'active':''}`} aria-current={view===n.id?'page':undefined} onClick={()=>{ goView(n.id); setMoreDrawer(false); }}><span aria-hidden>{n.icon}</span> {n.label}</button>)}
      </div>
      <div className="row wrap" style={{marginTop:12}}>
        <button className="btn small secondary" onClick={()=>{ setMoreDrawer(false); setPaletteOpen(true); }}>🔍 Command palette</button>
        {project && <button className="btn small secondary" onClick={()=>{ exportCurrent(); }}>⬇ Backup .arch</button>}
      </div>
    </div></div>}

    <input ref={fileRef} type="file" accept=".arch,.zip" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) importFile(f); e.target.value='';}}/>

    {showNew && <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="New project"><div className="modal">
      <h2 style={{marginTop:0}}>{tt('app.newProjectTitle')}</h2><p className="muted">No setup needed — you land straight on an A3 canvas at 1:100, ready to trace or draw. Everything autosaves on this device.</p>
      <button className="btn btn-primary-cta" style={{width:'100%',minHeight:58,fontSize:'1.02rem'}} onClick={()=>createProject(newName||'Untitled sketch')}>✏️ New Sketch — A3 · 1:100</button>
      <details style={{marginTop:14}}>
        <summary style={{cursor:'pointer',fontWeight:700}}>Advanced setup</summary>
        <p className="muted small">Defaults are A3 landscape at 1:100 with a 10 mm margin — change scale or paper anytime in Sheets or Draw → More, no restart needed. Name this project:</p>
        <label>{tt('app.projectName')}</label><input autoFocus value={newName} onChange={e=>setNewName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter') createProject(newName);}} placeholder="e.g. Studio Residence — Term 3"/>
      </details>
      <div className="row" style={{marginTop:16,justifyContent:'flex-end'}}><button className="btn secondary" onClick={()=>setShowNew(false)}>{tt('common.cancel')}</button><button className="btn" onClick={()=>createProject(newName)}>{tt('common.createOpenDraw')}</button></div>
    </div></div>}

    {paletteOpen && <div className="modal-backdrop" onClick={()=>setPaletteOpen(false)}><div className="modal" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Command palette">
      <input autoFocus placeholder="Type a command… (e.g. sheets, undo, dark)" value={paletteQ} onChange={e=>setPaletteQ(e.target.value)} aria-label="Search commands"/>
      <div style={{marginTop:12,display:'flex',flexDirection:'column',gap:4}}>
        {paletteItems.filter(i=>i.label.toLowerCase().includes(paletteQ.toLowerCase())).map((i,x)=><button key={x} className="nav-btn" onClick={()=>{ i.action(); setPaletteOpen(false); setPaletteQ(''); }}>{i.label}</button>)}
        {paletteItems.filter(i=>i.label.toLowerCase().includes(paletteQ.toLowerCase())).length===0 && <p className="muted">No matching command.</p>}
      </div>
    </div></div>}

    {showShortcuts && <div className="modal-backdrop" onClick={()=>setShowShortcuts(false)}><div className="modal" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
      <h3 style={{marginTop:0}}>Keyboard shortcuts</h3>
      <table><tbody>
        <tr><td><span className="kbd">Ctrl</span>+<span className="kbd">K</span></td><td>Command palette</td></tr>
        <tr><td><span className="kbd">Ctrl</span>+<span className="kbd">Z</span> / <span className="kbd">Ctrl</span>+<span className="kbd">Shift</span>+<span className="kbd">Z</span></td><td>Undo / Redo</td></tr>
        <tr><td><span className="kbd">Ctrl</span>+<span className="kbd">S</span></td><td>Save now (autosave also runs)</td></tr>
        <tr><td><span className="kbd">Delete</span></td><td>Delete selected shape (Draw)</td></tr>
        <tr><td><span className="kbd">Enter</span> / double-click</td><td>Finish polyline (Draw)</td></tr>
        <tr><td><span className="kbd">Esc</span></td><td>Cancel current path</td></tr>
        <tr><td>Scroll wheel</td><td>Zoom canvas (Draw)</td></tr>
        <tr><td>Pinch / two-finger drag</td><td>Touch zoom/pan (browser handles page; use +/− buttons on canvas for drawing zoom)</td></tr>
      </tbody></table>
      <button className="btn" style={{marginTop:14}} onClick={()=>setShowShortcuts(false)}>Close</button>
    </div></div>}

{!installed && !installDismissed && <div className="install-banner no-print" role="region" aria-label="Install ARQORA">
      <div style={{flex:1}}><strong>Install ARQORA like a real app</strong><div className="muted small">Full-screen, home-screen icon, works offline. Still 100% on-device — no account.</div></div>
      <button className="btn small" onClick={doInstall}>Install ARQORA</button>
      <button className="btn small secondary" onClick={dismissInstall}>Later</button>
    </div>}
    {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
  </div></LangProvider>;
}

function Landing({onEnter,onDemo,onSampleSheet,onInstall,canInstall,installed,platform}:{onEnter:()=>void;onDemo:()=>void;onSampleSheet?:()=>void;onInstall:()=>void;canInstall:boolean;installed:boolean;platform:string}){
  const [ba,setBa]=useState(55); const baDragRef=React.useRef(false);
  const feats:[View,string,string][]=[
    ['trace','Trace','Photograph a hand drawing → straighten → clean → editable vector lines.'],
    ['draw','Draw','Precise architectural vector studio: layers, snapping, dimensions, hatches.'],
    ['ortho','Orthographic Lab','First/third-angle views, hidden lines, sections, conflict checks, 3D.'],
    ['sheets','Sheets','A0–A4 publisher with title blocks, print preflight, true-scale PDF at 100%.'],
    ['review','Jury Review','Present full-screen with a timer, score with a rubric, export the jury report.'],
    ['portfolio','Arch Profile','Best-works portfolio with auto skills and achievements.'],
    ['campus','Campus','Your college, name and subjects — auto-filled on every title block.'],
    ['learn','Learn','Six tiny guided lessons. No hard words, ticks as you finish.'],
  ];
  return <div style={{minHeight:'100dvh',background:'#ffffff',color:'#111111'}}>
    <header style={{position:'sticky',top:0,zIndex:50,background:'rgba(255,255,255,0.92)',backdropFilter:'blur(10px)',borderBottom:'1px solid #ececec'}}>
      <div style={{maxWidth:1120,margin:'0 auto',padding:'14px 20px',display:'flex',alignItems:'center',gap:16}}>
        <strong style={{fontSize:20,letterSpacing:'0.14em'}}>ARQORA</strong><span className="muted small" style={{display:'none'}}>Website</span>
        <span style={{flex:1}}/>
        <nav aria-label="Landing" style={{display:'flex',gap:18}} className="row wrap landing-links">
          <a href="#features">Features</a><a href="#how">How it works</a><a href="#install">Install</a><a href="#about">About</a><a href="#faq">FAQ</a>
        </nav>
        <button className="btn btn-primary-cta" onClick={onEnter}>Open ARQORA →</button>
      </div>
    </header>
    <main style={{maxWidth:1120,margin:'0 auto',padding:'56px 20px 80px'}}>
      <p className="muted" style={{letterSpacing:'0.18em',fontWeight:700,fontSize:12}}>FOR ARCHITECTURE STUDENTS · FREE FOREVER · NO SIGN-UP</p>
      <h1 style={{fontSize:'clamp(36px,6vw,62px)',lineHeight:1.06,margin:'10px 0 16px'}}>From Hand Sketch to <span className="serif-accent">Print-Ready Architectural Sheets</span> — Free &amp; Offline.</h1>
      <p style={{fontSize:19,color:'#525252',maxWidth:780,lineHeight:1.6,margin:0}}>Clean up studio sketch photos, check orthographic views, calculate FSI/stairs, and lay out A1–A4 jury sheets right in your browser. Zero installs, zero subscriptions, works on any 2 GB phone.</p>
      <div className="row wrap" style={{marginTop:26}}>
        <button className="btn btn-primary-cta" style={{minHeight:58,padding:'14px 30px',fontSize:17}} onClick={onEnter}>Open Studio (No Sign-Up) →</button>
        <button className="btn secondary" style={{minHeight:58,padding:'14px 24px',fontSize:16}} onClick={onSampleSheet||onDemo}>Try Sample A1 Sheet</button>
        {!installed && <button className="btn secondary" style={{minHeight:58,padding:'14px 24px',fontSize:16}} onClick={onInstall}>Install ARQORA</button>}
        {installed && <span className="chip ok" style={{fontSize:13,padding:'10px 14px'}}>✓ Installed on this device</span>}
      </div>
      <div className="grid3" style={{marginTop:44,alignItems:'stretch'}}>
        <div className="blueprint-bg" style={{border:'1px solid #E9E3D6',borderRadius:16,padding:16,transform:'rotate(-2deg)'}} aria-label="Step 1: tilted phone photo of a sketch">
          <svg viewBox="0 0 300 190" style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label="Tilted photo of a hand sketch">
            <g fill="none" stroke="#8A8578" strokeWidth="3" strokeLinecap="round">
              <path d="M42 38 L262 30 L252 158 L36 166 Z" strokeDasharray="1 0"/>
              <path d="M58 52 L150 48 L146 120 L54 124 Z"/>
              <path d="M150 48 L248 44 L244 118 L148 120"/>
              <path d="M62 140 q40 -18 84 -6 q52 14 96 -4" stroke="#B0A892"/>
              <circle cx="205" cy="82" r="16" stroke="#B0A892"/>
              <path d="M40 30 L250 22 L258 165 L48 172 Z" opacity="0.35"/>
            </g>
            <ellipse cx="230" cy="150" rx="70" ry="16" fill="#8A8578" opacity="0.16"/>
          </svg>
          <p className="small" style={{margin:'8px 0 0',fontWeight:700}}>1 · Tilted phone photo</p>
        </div>
        <div style={{display:'flex',alignItems:'center',justifyContent:'center'}} aria-hidden><span style={{fontSize:34,color:'#B4552D',fontFamily:'Georgia,serif'}}>{'→'}</span></div>
        <div className="blueprint-bg" style={{border:'1px solid #E9E3D6',borderRadius:16,padding:16}} aria-label="Step 2: clean vector lines with scale">
          <svg viewBox="0 0 300 190" style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label="Clean vector plan with dimension">
            <g fill="none" stroke="#1C1B17" strokeWidth="2.4">
              <rect x="52" y="36" width="196" height="118"/>
              <line x1="168" y1="36" x2="168" y2="154"/><line x1="168" y1="102" x2="248" y2="102"/>
              <rect x="66" y="48" width="40" height="20"/><rect x="196" y="128" width="38" height="12" stroke="#B4552D"/>
              <path d="M168 102 A30 30 0 0 1 198 132" stroke="#B4552D"/>
            </g>
            <line x1="52" y1="170" x2="248" y2="170" stroke="#B4552D" strokeWidth="2"/>
            <line x1="52" y1="162" x2="52" y2="178" stroke="#B4552D" strokeWidth="2"/><line x1="248" y1="162" x2="248" y2="178" stroke="#B4552D" strokeWidth="2"/>
            <text x="150" y="188" textAnchor="middle" fontFamily="Georgia,serif" fontSize="15" fill="#B4552D">9000</text>
          </svg>
          <p className="small" style={{margin:'8px 0 0',fontWeight:700}}>2 · Clean vectors + scale</p>
        </div>
      </div>
      <div style={{display:'flex',justifyContent:'center',margin:'6px 0'}} aria-hidden><span style={{fontSize:30,color:'#B4552D',fontFamily:'Georgia,serif',transform:'rotate(90deg)',display:'inline-block'}}>↓</span></div>
      <div className="blueprint-bg" style={{border:'1px solid #E9E3D6',borderRadius:16,padding:18,maxWidth:760,margin:'0 auto'}} aria-label="Step 3: print-ready A1 sheet with title block">
        <svg viewBox="0 0 640 250" style={{width:'100%',height:'auto',display:'block'}} role="img" aria-label="Print-ready A1 sheet with title block">
          <rect x="30" y="20" width="580" height="210" fill="#FFFFFF" stroke="#1C1B17" strokeWidth="2.4"/>
          <rect x="58" y="48" width="220" height="120" fill="none" stroke="#1C1B17" strokeWidth="2"/>
          <line x1="58" y1="128" x2="278" y2="128" stroke="#1C1B17" strokeWidth="1.4"/>
          <rect x="310" y="48" width="130" height="120" fill="none" stroke="#1C1B17" strokeWidth="2"/>
          <circle cx="375" cy="108" r="34" fill="none" stroke="#B4552D" strokeWidth="2"/>
          <rect x="395" y="150" width="215" height="80" fill="none" stroke="#1C1B17" strokeWidth="2.2"/>
          <line x1="395" y1="182" x2="610" y2="182" stroke="#1C1B17" strokeWidth="1.2"/>
          <line x1="500" y1="182" x2="500" y2="230" stroke="#1C1B17" strokeWidth="1.2"/>
          <text x="410" y="172" fontFamily="Georgia,serif" fontSize="15" fill="#1C1B17">Studio Residence</text>
          <text x="408" y="205" fontFamily="Georgia,serif" fontSize="12" fill="#7A766C">1:50 · A1</text>
        </svg>
        <p className="small" style={{margin:'8px 0 0',fontWeight:700}}>3 · Print-ready A1 sheet — title block included</p>
      </div>
      <div className="grid2" style={{marginTop:26}} aria-label="Trust and performance">
        {[['Works 100% Offline','Keep working when college Wi-Fi or mobile data drops.'],['Runs on 2 GB RAM Phones','No heavy laptop or cracked AutoCAD/Adobe required.'],['100% Private — Zero Cloud Uploads','Your drawings never leave your device. No login or account needed.'],['Any-College Ready','Set up your own college’s title block once and share a 1-click preset link with your class.']].map(([t,d])=>(
          <div key={t} className="card" style={{padding:'16px 18px'}}><p style={{margin:0}}><span style={{color:'#B4552D',fontWeight:800}}>✓ </span><strong>{t}</strong></p><p className="muted small" style={{margin:'6px 0 0 22px'}}>{d}</p></div>))}
      </div>
      <section id="features" style={{marginTop:72,scrollMarginTop:90}}>
        <p className="muted" style={{letterSpacing:'0.18em',fontWeight:700,fontSize:12}}>THE NIGHT-BEFORE-CRIT PROBLEM SOLVER</p>
        <h2 style={{fontSize:34,margin:'8px 0 8px'}}>Four workflows that replace expensive software</h2>
        <div className="grid2" style={{marginTop:22,gap:16}}>
          {([['trace','01 · Perspective Sketch Scanner','Snap a tilted photo of your hand-drafted sheet. Auto-correct perspective, remove studio shadows, and export crisp vector lines or clean scans.'],
            ['draw','02 · 2D CAD & Orthographic Lab','Draft with real architectural line weights (0.13–1.00 mm), hatches, and snapping — or test First- and Third-Angle projections with hidden lines before inking your physical sheet.'],
            ['sheets','03 · A0–A4 Presentation & Tiled Printing','Compose jury boards with custom college title blocks, export 100% vector PDFs, or tile an A1 sheet across regular A4 pages for home printing.'],
            ['utilities','04 · Pan-India Standards & Site Calculators','Check stairs, 1:12 ramps, FSI/FAR, sun-path, and sheet scale fit with transparent, editable rules (BIS SP 46 & NBC 2016 baselines).']] as [View,string,string][]).map(([v,t,d],i)=>(
            <button key={t} className="card landing-feature" style={{textAlign:'left',cursor:'pointer',padding:24}} onClick={onEnter}>
              <span style={{fontFamily:'Georgia,serif',fontStyle:'italic',color:'#B4552D',fontSize:16}}>{t.slice(0,2)}</span>
              <h3 style={{margin:'8px 0 8px',fontSize:21}}>{t.slice(5)}</h3>
              <p className="muted" style={{margin:0,lineHeight:1.65}}>{d}</p>
              <p className="small" style={{margin:'12px 0 0',color:'#B4552D',fontWeight:700}}>Open in ARQORA →</p>
            </button>))}
        </div>
      </section>
      <section id="beforeafter" style={{marginTop:72,scrollMarginTop:90}}>
        <h2 style={{fontSize:32,margin:'0 0 8px'}}>See it happen: messy sketch → clean drawing</h2>
        <p className="muted">Drag the handle. Left is the phone photo of a notebook plan; right is what ARQORA Trace makes of it — straightened, cleaned, dimensioned.</p>
        <div className="blueprint-bg" style={{position:'relative',border:'1px solid #E9E3D6',borderRadius:16,overflow:'hidden',aspectRatio:'16/9',touchAction:'none',cursor:'ew-resize',userSelect:'none'}}
          onPointerDown={e=>{ baDragRef.current=true; try{ (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); }catch{} const r=e.currentTarget.getBoundingClientRect(); setBa(Math.max(2,Math.min(98,((e.clientX-r.left)/r.width)*100))); }}
          onPointerMove={e=>{ if(!baDragRef.current) return; const r=e.currentTarget.getBoundingClientRect(); setBa(Math.max(2,Math.min(98,((e.clientX-r.left)/r.width)*100))); }}
          onPointerUp={()=>{ baDragRef.current=false; }}
          role="slider" aria-label="Before after comparison slider" aria-valuenow={Math.round(ba)} aria-valuemin={0} aria-valuemax={100} tabIndex={0}
          onKeyDown={e=>{ if(e.key==='ArrowLeft') setBa(v=>Math.max(2,v-4)); if(e.key==='ArrowRight') setBa(v=>Math.min(98,v+4)); }}>
          <svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" style={{position:'absolute',inset:0,width:'100%',height:'100%'}} role="img" aria-label="Before: messy hand sketch">
            <rect width="800" height="450" fill="#EDE8DC"/>
            <g fill="none" stroke="#8A8578" strokeWidth="4" strokeLinecap="round">
              <path d="M120 90 L470 74 L452 330 L104 346 Z"/>
              <path d="M300 82 L292 338"/>
              <path d="M296 226 L458 218"/>
              <path d="M128 300 q60 -26 130 -8 q70 20 150 -6"/>
              <circle cx="378" cy="150" r="34"/>
              <path d="M140 130 q90 26 180 6" strokeDasharray="2 10" opacity="0.6"/>
            </g>
            <ellipse cx="560" cy="330" rx="180" ry="54" fill="#8A8578" opacity="0.18"/>
            <text x="726" y="52" textAnchor="end" fontFamily="Georgia,serif" fontSize="20" fill="#7A766C">BEFORE — phone photo</text>
          </svg>
          <svg viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" style={{position:'absolute',inset:0,width:'100%',height:'100%',clipPath:`inset(0 ${100-ba}% 0 0)`}} role="img" aria-label="After: clean vector drawing">
            <rect width="800" height="450" fill="#FFFFFF"/>
            <g fill="none" stroke="#1C1B17" strokeWidth="3">
              <rect x="120" y="90" width="350" height="240"/>
              <line x1="295" y1="90" x2="295" y2="330"/><line x1="295" y1="215" x2="470" y2="215"/>
              <rect x="140" y="112" width="62" height="30"/><rect x="340" y="280" width="96" height="18" stroke="#B4552D"/>
              <path d="M295 215 A42 42 0 0 1 337 257" stroke="#B4552D"/>
            </g>
            <line x1="120" y1="362" x2="470" y2="362" stroke="#B4552D" strokeWidth="2.4"/>
            <line x1="120" y1="352" x2="120" y2="372" stroke="#B4552D" strokeWidth="2.4"/><line x1="470" y1="352" x2="470" y2="372" stroke="#B4552D" strokeWidth="2.4"/>
            <text x="295" y="394" textAnchor="middle" fontFamily="Georgia,serif" fontSize="22" fill="#B4552D">9000</text>
            <rect x="540" y="300" width="210" height="110" fill="none" stroke="#1C1B17" strokeWidth="2.4"/>
            <line x1="540" y1="345" x2="750" y2="345" stroke="#1C1B17" strokeWidth="1.4"/>
            <text x="558" y="334" fontFamily="Georgia,serif" fontSize="17" fill="#1C1B17">Ground Floor Plan</text>
            <text x="558" y="382" fontFamily="Georgia,serif" fontSize="14" fill="#7A766C">Scale 1:50 · Sheet 1</text>
            <text x="74" y="52" fontFamily="Georgia,serif" fontSize="20" fill="#1C1B17">AFTER — ARQORA Trace</text>
          </svg>
          <div style={{position:'absolute',left:`${ba}%`,top:0,bottom:0,width:3,background:'#B4552D',transform:'translateX(-50%)',pointerEvents:'none'}} aria-hidden>
            <span style={{position:'absolute',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:44,height:44,minWidth:44,minHeight:44,borderRadius:'50%',background:'#B4552D',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontSize:18,fontWeight:800,boxShadow:'0 4px 14px rgba(0,0,0,0.25)'}}>↔</span>
          </div>
        </div>
        <input type="range" min={2} max={98} value={ba} onChange={e=>setBa(+e.target.value)} aria-label="Before after slider" style={{width:'100%',marginTop:12}}/>
      </section>
      <section id="who" style={{marginTop:72,scrollMarginTop:90}}>
        <h2 style={{fontSize:32,margin:'0 0 20px'}}>Who it’s for</h2>
        <div className="grid2">
          <div className="card" style={{padding:24}}><h3 style={{marginTop:0}}>For Architecture Students (1st–5th Year)</h3><p className="muted" style={{lineHeight:1.7}}>Verify orthographic projections before exams, clean up hand-drafted portfolio photos, and lay out studio boards fast.</p></div>
          <div className="card" style={{padding:24}}><h3 style={{marginTop:0}}>For Interns &amp; Architects</h3><p className="muted" style={{lineHeight:1.7}}>Capture rough site measurements on your phone, check NBC/state FSI &amp; stair norms with live math audits, and export .svg/.dxf files for CAD.</p></div>
        </div>
      </section>
      <section id="how" style={{marginTop:72,scrollMarginTop:90}}>
        <h2 style={{fontSize:32,margin:'0 0 22px'}}>How it works</h2>
        <div className="grid3">
          {[['1','Make a project','A folder for one whole drawing — lines, photos and sheets together.'],['2','Photo, trace or draw','Straighten a photo of your sheet, or draw directly with precise tools.'],['3','Check, present, print','Preflight checks your sheet (scale, line weights, DPI) before it can be called print-ready.']].map(([n,t,d])=>(
            <div key={n} className="card"><div className="learn-num" style={{marginBottom:12}}>{n}</div><h3 style={{margin:'0 0 8px'}}>{t}</h3><p className="muted" style={{margin:0}}>{d}</p></div>))}
        </div>
      </section>
      <section id="install" style={{marginTop:72,scrollMarginTop:90}}>
        <h2 style={{fontSize:32,margin:'0 0 8px'}}>Install it like a real app</h2>
        <p className="muted">Detected device: <strong>{platform==='ios'?'iPhone/iPad':platform==='android'?'Android':'computer'}</strong>. Pick yours:</p>
        <div className="grid3" style={{marginTop:18}}>
          <div className="card"><h3 style={{marginTop:0}}>📱 Android</h3><ol style={{lineHeight:1.9,paddingLeft:20}}><li>Tap <strong>Install ARQORA</strong> below.</li><li>Or Chrome ⋮ → “Install app”.</li><li>Open it from your home screen — full-screen, offline-ready.</li></ol></div>
          <div className="card"><h3 style={{marginTop:0}}>🍎 iPhone / iPad</h3><ol style={{lineHeight:1.9,paddingLeft:20}}><li>In Safari tap <strong>Share ⬆</strong>.</li><li>Choose <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong>. (Apple allows only this manual path.)</li></ol></div>
          <div className="card"><h3 style={{marginTop:0}}>💻 PC / Mac / Linux</h3><ol style={{lineHeight:1.9,paddingLeft:20}}><li>Click the <strong>Install icon</strong> in Chrome/Edge address bar.</li><li>Or tap Install ARQORA below.</li><li>Pin it like any desktop app.</li></ol></div>
        </div>
        {!installed && <button className="btn" style={{marginTop:18,minHeight:54,padding:'12px 26px'}} onClick={onInstall}>Install ARQORA {canInstall?'(one tap)':''}</button>}
      </section>
      <section id="about" style={{marginTop:72,scrollMarginTop:90}}>
        <p className="muted" style={{letterSpacing:'0.18em',fontWeight:700,fontSize:12}}>ABOUT</p>
        <h2 style={{fontSize:32,margin:'8px 0 14px'}}>Why ARQORA was created</h2>
        <div className="grid2">
          <div className="card">
            <h3 style={{marginTop:0}}>Born from student frustration</h3>
            <p style={{lineHeight:1.75,color:'#404040'}}>Students were suffering with scattered, awkward and expensive tools — scanners that blur drawings, slide apps that break scale, websites that demand internet and daily limits just to merge a PDF. ARQORA was created as one calm, all-in-one place for the basics students actually do every day: trace a hand sketch, draw with measurements, check projections, present to a jury, and print a verified sheet — built for <strong>Civil, Mechanical and Architecture</strong> coursework. Today it carries a focused feature set; more will be added in the future based on recommendations from the students and faculty who use it.</p>
          </div>
          <div className="card">
            <h3 style={{marginTop:0}}>About the developer</h3>
            <p style={{lineHeight:1.75,color:'#404040'}}><strong>Srinath Vatchavari Venkateshan</strong> is a Mechanical Engineering student who builds software at the edges of his discipline. The idea for ARQORA was born watching fellow students struggle with scattered paid tools and complicated software for simple drafting work. Hyper-focused, interdisciplinary and highly curious by nature — and a determined problem solver — he built ARQORA to be the tool he wished students had from day one: simple enough for a first-year student, honest enough for a jury.</p>
            <div className="row wrap" style={{marginTop:8}}>
              <a className="btn small" href="https://www.linkedin.com/in/srinath-v-a26b372b7/" target="_blank" rel="noreferrer">LinkedIn</a>
              <a className="btn small secondary" href="https://srinathvatchavarivenkateshan.netlify.app/" target="_blank" rel="noreferrer">Developer portfolio</a>
              <a className="btn small secondary" href="mailto:vvsrinath0@gmail.com">vvsrinath0@gmail.com</a>
            </div>
          </div>
        </div>
      </section>
      <section id="faq" className="faq" style={{marginTop:72,scrollMarginTop:90}}>
        <h2 style={{fontSize:32,margin:'0 0 18px'}}>Questions, answered simply</h2>
        {[['Is ARQORA free? Do I need an account?','Free and account-free. Everything runs in your browser on your device — no sign-up, no uploads.'],['Does it work offline and on old phones?','Yes. Open once with internet, install, then everything works offline. Light mode auto-enables on 2 GB phones.'],['How is this different from CamScanner or Canva?','Scanners give you blurry photos; design apps break your 1:50 scale. ARQORA gives editable vectors at true scale with ISO line weights and print checks.'],['What does the file look like?','Your project saves as one open .arch file (a ZIP). Open it on any device — no lock-in, ever.']].map(([q,a])=><details key={q}><summary>{q}</summary><p className="muted" style={{marginTop:6}}>{a}</p></details>)}
      </section>
      <div style={{marginTop:64,textAlign:'center'}}>
        <h2 style={{fontSize:34}}>Start with one drawing.</h2>
        <p className="muted">No setup. No account. Your first sheet in minutes.</p>
        <button className="btn btn-primary-cta" style={{minHeight:58,padding:'16px 34px',fontSize:18,marginTop:10}} onClick={onEnter}>Open ARQORA →</button>
      </div>
    </main>
    <footer style={{borderTop:'1px solid #ECE6DA',padding:'38px 20px 30px',background:'#FFFFFF'}}>
      <div style={{maxWidth:1120,margin:'0 auto',textAlign:'center'}}>
        <p style={{fontFamily:'Georgia,serif',letterSpacing:'0.22em',fontWeight:700,margin:'0 0 8px'}}>ARQORA</p>
        <p className="muted small" style={{margin:'0 0 10px'}}>From Hand Sketch to Architectural Reality · Offline-first PWA · Your drawings stay on your device</p>
        <p style={{margin:'0 0 10px'}}><a href="https://www.linkedin.com/in/srinath-v-a26b372b7/" target="_blank" rel="noreferrer">LinkedIn</a> · <a href="https://srinathvatchavarivenkateshan.netlify.app/" target="_blank" rel="noreferrer">Developer portfolio</a> · <a href="mailto:vvsrinath0@gmail.com">vvsrinath0@gmail.com</a></p>
        <p className="small" style={{margin:'0 0 4px'}}>© 2026 Srinath Vatchavari Venkateshan. All rights reserved.</p>
        <p className="muted small" style={{margin:0}}>Created &amp; developed by <strong>Srinath Vatchavari Venkateshan</strong> · Ownership of this product and website vests with the creator.</p>
      </div>
    </footer>
  </div>;
}

function Home({projects,project,open,create,demo,onSample,backup,go,mode,canInstall,installed,onInstall,platform}:{projects:ArqoraProject[];project:ArqoraProject|null;open:(id:string)=>void;create:()=>void;demo:()=>void;onSample?:(k:SampleKind)=>void;backup:()=>void;go:(v:View)=>void;mode:string;canInstall?:boolean;installed?:boolean;onInstall?:()=>void;platform?:string}){
  const t=useT();
  return <div>
    <div className="card" style={{marginBottom:16,background:'#ffffff',color:'#111111',border:'1px solid #ececec'}}>
      <h1 style={{margin:'0 0 6px'}}>{t('home.heroTitle')}</h1>
      <p style={{opacity:.92,margin:0}}>{t('home.heroSub')}</p>
      <div className="row wrap" style={{marginTop:14}}>
        <button className="btn secondary" onClick={create}>+ {t('common.newProject')}</button>
        <button className="btn secondary" onClick={()=>go('trace')}>{t('home.tracePhoto')}</button>
        <button className="btn secondary" onClick={()=>go('draw')}>{t('home.startDrawing')}</button>
        <button className="btn secondary" onClick={demo}>{t('home.demo')}</button>
      </div>
    </div>
    <div style={{marginTop:18}}>
      <h2 style={{margin:'0 0 4px'}}>Start with a sample — tap, pinch, export</h2>
      <p className="muted" style={{marginTop:0}}>No blank-canvas freeze: open a ready-made drawing and learn the whole app by touching it.</p>
      <div className="grid3">
        {SAMPLES.map(sm=>(
          <button key={sm.kind} className="card" style={{textAlign:'left',cursor:'pointer'}} onClick={()=>onSample?.(sm.kind)}>
            <h3 style={{marginTop:0}}>{sm.label}</h3><p className="muted" style={{margin:0}}>{sm.desc}</p>
            <p className="small" style={{margin:'10px 0 0',color:'#B4552D',fontWeight:700}}>Open sample →</p>
          </button>))}
      </div>
    </div>
    {!project && <div className="card" style={{marginBottom:16}}><h2 style={{marginTop:0}}>{t('home.startHere')}</h2>
      <div className="big-step" style={{marginBottom:14}}><span className="n">1</span><div><strong>{t('home.step1')}</strong><div className="muted">Like a folder for one drawing.</div><button className="btn" style={{marginTop:8}} onClick={create}>+ Make my project</button></div></div>
      <div className="big-step" style={{marginBottom:14}}><span className="n">2</span><div><strong>{t('home.step2')}</strong><div className="muted">Use Draw, or Trace with a photo of your paper drawing.</div><div className="row wrap" style={{marginTop:8}}><button className="btn secondary" onClick={()=>go('learn')}>Learn step by step</button></div></div></div>
      <div className="big-step"><span className="n">3</span><div><strong>{t('home.step3')}</strong><div className="muted">{t('home.step3d')}</div></div></div>
    </div>}
    {mode==='beginner' && <div className="card" style={{marginBottom:16}}><button className="btn" onClick={()=>go('learn' as View)}>{t('home.learnCta')}</button> <span className="muted"> No hard words. Tap a lesson and follow along.</span></div>}
    {false && <div className="card" style={{marginBottom:16}}><h3>Beginner path (5 minutes)</h3><ol style={{lineHeight:1.8}}><li>Create a project above.</li><li>Go to <strong>Trace</strong>, upload a photo, drag the 4 corners, Clean → Generate vectors.</li><li>Open <strong>Draw</strong> to tidy lines.</li><li>Go to <strong>Sheets</strong>, check preflight, print to PDF.</li></ol></div>}
    <div className="grid3">
      {[{v:'trace' as View,t:'Trace',d:'Photo → perspective → clean → editable SVG (centreline or poché).'},{v:'ortho' as View,t:'Orthographic Lab',d:'First/third-angle views, conflict & ambiguity checks, 2D↔3D extrusion.'},{v:'draw' as View,t:'Draw (Vector Studio)',d:'Layers, snapping, line weights, hatches, node editing.'},{v:'sheets' as View,t:'Sheets',d:'A0–A4 publisher, title blocks, preflight, grayscale, tiling, print PDF.'},{v:'campus' as View,t:'Campus',d:'Institution + student + subject profiles that auto-fill title blocks.'},{v:'portfolio' as View,t:'Arch Profile (Portfolio)',d:'Best works gallery, auto skills, achievements — jury & placement ready.'},{v:'utilities' as View,t:'Utilities',d:'Scale, area, FSI, stairs, ramps, sun & wind.'}].map(c=>(
        <button key={c.v} className="card" style={{textAlign:'left',cursor:'pointer'}} onClick={()=>go(c.v)}><h3 style={{marginTop:0}}>{c.t}</h3><p className="muted">{c.d}</p><span className="muted small">Open →</span></button>))}
    </div>

    <div className="card" style={{marginTop:16}} id="install-arqora">
      <h2 style={{marginTop:0}}>{installed? '✓ ARQORA is installed on this device' : 'Install ARQORA like a real app — free, offline, no account'}</h2>
      <p className="muted">Full-screen window, home-screen icon, works without internet after first open. Your drawings stay on your device.</p>
      <div className="grid3">
        <div className="panel"><h4>📱 Android</h4><ol style={{lineHeight:1.8,paddingLeft:18}}><li>Tap <strong>Install app</strong> below (or Chrome ⋮ → Install app).</li><li>Confirm “Install”.</li><li>Open ARQORA from your home screen.</li></ol></div>
        <div className="panel"><h4>🍎 iPhone / iPad</h4><ol style={{lineHeight:1.8,paddingLeft:18}}><li>In Safari tap <strong>Share ⬆</strong>.</li><li>Choose <strong>Add to Home Screen</strong>.</li><li>Tap <strong>Add</strong> — icon appears on your home screen.</li></ol></div>
        <div className="panel"><h4>💻 PC (Windows / Mac / Linux)</h4><ol style={{lineHeight:1.8,paddingLeft:18}}><li>Click the <strong>Install icon</strong> in Chrome/Edge address bar.</li><li>Confirm “Install”.</li><li>Pin ARQORA from taskbar/dock like any desktop app.</li></ol></div>
      </div>
      {!installed && <button className="btn" style={{marginTop:12}} onClick={onInstall}>Install ARQORA</button>}
      <span className="muted small" style={{marginLeft:10}}>Detected device: {platform==='ios'?'iPhone/iPad':platform==='android'?'Android':'computer'}</span>
    </div>
    <div className="card faq" style={{marginTop:16}}>
      <h2 style={{marginTop:0}}>Questions, answered simply</h2>
      {[
        ['Is ARQORA free? Do I need an account?','Free and account-free. It runs entirely in your browser on your device — no sign-up, no uploads, no cloud needed for drawing.'],
        ['Does it work offline?','Yes. Open it once with internet, install it, and everything (trace, draw, sheets, print) works offline. Updates need internet once.'],
        ['Will it run on my old phone?','Yes — that is the point. Light mode auto-enables on 2 GB phones: smaller photos, less memory, studios load only when you open them.'],
        ['What is a .arch file?','Your whole project saved as one portable file. Open it on phone or computer later — your file, no lock-in. Export backups regularly.'],
        ['Can faculty review my work?','Yes: Review gives stamped comments, a portable review file, jury presentation mode with timer + rubric scoring, and a printable jury report.'],
        ['Where is my data stored? Is anything uploaded?','Nowhere but this device. ARQORA has no server and no database — projects live in your browser storage (IndexedDB/OPFS) on your phone/computer only. Run Settings → Privacy check anytime to verify: no cookies, no trackers, no uploads.'],
        ['Is my drawing “print-ready” automatically?','Sheets checks line weights, DPI, title block, scale and more before you export. It only says Ready when checks pass — warnings need your acknowledgement, exactly as a careful studio would.'],
      ].map(([q,a])=><details key={q}><summary>{q}</summary><p className="muted" style={{marginTop:6}}>{a}</p></details>)}
    </div>
    {(()=>{ let due=false; try{ const t=JSON.parse(localStorage.getItem('arqora:last-export')||'0'); due=projects.length>0 && (Date.now()-t>7*24*3600*1000); }catch{} return due? <div className="card" style={{marginTop:16}}><h3>A friendly backup reminder</h3><p className="muted">Your drawings live on this device. A .arch backup keeps them safe if the browser clears storage. Takes one tap.</p><button className="btn" onClick={backup} disabled={!project}>{project? 'Export current project (.arch)':'Open a project first, then export'}</button></div>:null; })()}
    <div className="card" style={{marginTop:16}}><h3>{t('home.recent')}</h3>
      {projects.length===0? <><p className="muted">{t('home.noProjects')}</p><button className="btn" onClick={create}>{t('home.createFirst')}</button></>:
      <div className="grid3">{projects.slice(0,6).map(p=><button key={p.id} className="card" style={{textAlign:'left'}} onClick={()=>open(p.id)}><strong>{p.name}</strong><div className="muted small">{p.shapes.length} shapes · {new Date(p.updatedAt).toLocaleDateString()}<br/>{project?.id===p.id?'Currently open':'Click to open'}</div></button>)}</div>}
    </div>
  </div>;
}
function Projects({projects,currentId,open,remove,create,importF,exportP,exportPng,exportPdfHtml,notify}:{projects:ArqoraProject[];currentId?:string;open:(id:string)=>void;remove:(id:string)=>void;create:()=>void;importF:()=>void;exportP:(p:ArqoraProject)=>void;exportPng?:(p:ArqoraProject)=>void;exportPdfHtml?:(p:ArqoraProject)=>void;notify?:(m:string)=>void}){
  const t=useT();
  const [q,setQ]=useState('');
  const list=projects.filter(p=>p.name.toLowerCase().includes(q.toLowerCase()));
  return <div><div className="card">
    <div className="row wrap"><h2 style={{margin:0,flex:1}}>{t('projects.title')}</h2><button className="btn" onClick={create}>+ New</button><button className="btn secondary" onClick={importF}>{t('projects.import')}</button><button className="btn secondary" onClick={async()=>{ downloadBlob(await exportAllArchZip(projects), 'arqora-all-projects-backup.zip'); notify?.('Backup ZIP downloaded — one .arch per project inside.'); }}>Backup all (.zip)</button></div>
    <input placeholder={t('projects.search')} value={q} onChange={e=>setQ(e.target.value)} style={{marginTop:12}} aria-label="Search projects"/>
    <p className="muted small">Stored on this device (offline). Export .arch for backup / moving between phone &amp; desktop. Storage can be evicted by the browser — backups matter.</p>
    {list.length===0? <p className="muted">{t('projects.empty')}</p>:
    <div style={{marginTop:14,display:'flex',flexDirection:'column',gap:10}}>{list.map(p=>(
      <div key={p.id} className="row wrap" style={{border:'1px solid var(--border)',borderRadius:12,padding:14}}>
        <div style={{flex:1,minWidth:200}}><strong>{p.name}</strong> {p.id===currentId&&<span className="chip ok">open</span>}<div className="muted small">{p.shapes.length} shapes · {p.pages.length} sheet(s) · Updated {new Date(p.updatedAt).toLocaleString()} · r{p.revision}</div></div>
        <button className="btn small" onClick={()=>open(p.id)}>{t('projects.open')}</button>
        <button className="btn small secondary" onClick={()=>exportP(p)}>{t('projects.export')}</button>
        <button className="btn small secondary" onClick={async()=>{ await exportPng?.(p); notify?.('PNG exported for '+p.name); }}>PNG</button>
        <button className="btn small secondary" onClick={async()=>{ exportPdfHtml?.(p); notify?.('Sheets HTML downloaded — open & Print → Save as PDF.'); }}>PDF pack</button>
        <button className="btn small danger" onClick={()=>remove(p.id)}>{t('projects.delete')}</button>
      </div>))}</div>}
  </div></div>;
}
function RecoverBox({onRecover}:{onRecover?:(p:ArqoraProject)=>void}){
  const [msg,setMsg]=useState(''); const ref=React.useRef<HTMLInputElement>(null);
  const recover=async(f:File)=>{
    try{
      let proj: ArqoraProject | null = null;
      if(f.name.toLowerCase().endsWith('.arch')||f.name.toLowerCase().endsWith('.zip')){ try{ proj=await importArch(f); }catch{} }
      if(!proj){ const text=await f.text(); try{ proj=migrateProject(JSON.parse(text)); }catch{} }
      if(!proj){ setMsg('Could not recover a project from that file. It may be corrupted or not an ARQORA file — your existing projects are untouched.'); return; }
      proj.id = proj.id + '-recovered-' + Math.random().toString(36).slice(2,6);
      onRecover?.(proj);
      setMsg('Recovered “'+proj.name+'” (schema v'+CURRENT_SCHEMA+') and opened it as a new project copy.');
    }catch(e:any){ setMsg('Recovery failed: '+(e?.message||e)); }
  };
  return <div style={{marginTop:12}}><strong>Safe Mode — Recover Raw JSON / .arch</strong>
    <p className="muted small">If a project fails to load after an update, pick its .arch file or exported JSON here. ARQORA migrates older schemas and recovers it as a new copy — originals are never overwritten.</p>
    <input ref={ref} type="file" accept=".arch,.zip,.json,application/json,text/plain" hidden onChange={e=>{ const f=e.target.files?.[0]; if(f) recover(f); e.target.value=''; }}/>
    <button className="btn small secondary" onClick={()=>ref.current?.click()}>Recover a project file…</button>
    {msg && <p className="small" role="status" style={{marginTop:8}}>{msg}</p>}</div>;
}
function PrivacyCheckBox(){
  const [rows,setRows]=useState<PC[]|null>(null); const [busy,setBusy]=useState(false);
  const run=async()=>{ setBusy(true); setRows(await runPrivacyAudit()); setBusy(false); };
  return <div style={{marginTop:12}}><strong>Privacy check — prove nothing leaves this device</strong>
    <div style={{marginTop:6}}><button className="btn small secondary" onClick={run} disabled={busy}>{busy?'Checking…':'Run privacy check'}</button></div>
    {rows && <ul style={{marginTop:8,lineHeight:1.7}}>{rows.map((r,i)=><li key={i}><span className="chip ok">{r.ok?'✓':'!'}</span> <strong>{r.label}:</strong> <span className="muted">{r.detail}</span></li>)}</ul>}
    <p className="muted small">ARQORA has no server, no database and no account. Hosting (Cloudflare/Netlify) only serves static files like any website; your drawings, profile and projects are stored solely in this browser on this device (IndexedDB / OPFS / localStorage) until you export them yourself.</p></div>;
}
function FeedbackBox(){
  const [txt,setTxt]=useState('');
  const [feedbackList,setFeedbackList]=useState<any[]>([]); const fbRef=React.useRef<HTMLInputElement>(null);
  const send=()=>{
    const payload={ type:'arqora-feedback', version:'1.0.2', createdAt:new Date().toISOString(), text:txt, device:{ userAgent:navigator.userAgent, screen:`${window.innerWidth}x${window.innerHeight}`, deviceMemory:(navigator as any).deviceMemory??null, cores:navigator.hardwareConcurrency??null, lang:navigator.language }, perf:getPerfSettings() };
    const b=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}); downloadBlob(b,'arqora-feedback.json'); setTxt('');
  };
  return <div style={{marginTop:12}}><label>Send feedback (downloads a file — share it with your teacher/developer)</label>
    <textarea rows={3} value={txt} onChange={e=>setTxt(e.target.value)} placeholder="What worked? What was confusing? Which phone? e.g. Trace a photo was hard on my Redmi…"/>
    <button className="btn small secondary" style={{marginTop:6}} onClick={send} disabled={!txt.trim()}>Download feedback file</button>
    <span className="muted small"> Nothing is sent anywhere automatically — no account, no tracking.</span>
    <div style={{marginTop:10}}><button className="btn small secondary" onClick={()=>fbRef.current?.click()}>Read feedback files (teacher view)</button>
    <input ref={fbRef} type="file" accept=".json,application/json" multiple hidden onChange={async e=>{ const files=Array.from(e.target.files||[]); const items:any[]=[]; for(const f of files){ try{ items.push(JSON.parse(await f.text())); }catch{} } setFeedbackList(prev=>[...prev,...items]); e.target.value=''; }}/>
    {feedbackList.length>0 && <div style={{marginTop:8,display:'flex',flexDirection:'column',gap:6}}>{feedbackList.map((f,i)=><div key={i} className="small" style={{border:'1px solid var(--border)',borderRadius:8,padding:8}}><strong>{f.text}</strong><div className="muted">{f.device?.userAgent?.slice(0,60)} · cores {f.device?.cores??'?'} · RAM {f.device?.deviceMemory??'?'}GB · {new Date(f.createdAt).toLocaleString()}</div></div>)}</div>}</div></div>;
}
function StorageInfo(){
  const [info,setInfo]=useState<{usedMB:number;quotaMB:number}|null>(null);
  useEffect(()=>{ storageEstimate().then(setInfo).catch(()=>{}); },[]);
  const pct = info&&info.quotaMB>0? info.usedMB/info.quotaMB:0;
  return <p className="muted small">{pct>0.8 && <strong style={{color:'var(--danger)'}}>⚠ Storage over 80% full — export .arch backups soon! </strong>}This device storage: {info? <><strong>{info.usedMB.toFixed(1)} MB used</strong> of {info.quotaMB.toFixed(0)} MB available</> : 'measuring…'} · Fast OPFS storage: <strong>{opfsAvailable()?'supported ✓':'not on this browser (IndexedDB fallback active)'}</strong>. Export .arch backups — browsers can evict site data.</p>;
}
function Settings({theme,setTheme,mode,setMode,perfMode,perfReason,perfLight,onPerf,textSize,setTextSize,notify,shortcuts,exportAll,onRecoverProject}:{theme:Theme;setTheme:(t:Theme)=>void;mode:Mode;setMode:(m:Mode)=>void;perfMode:PerfMode;perfReason:string;perfLight:boolean;onPerf:(m:PerfMode)=>void;textSize:number;setTextSize:(n:number)=>void;notify:(m:string)=>void;shortcuts:()=>void;exportAll:()=>void;onRecoverProject?:(p:ArqoraProject)=>void}){
  const {lang,setLang,t}=useLang();
  const [sq,setSq]=useState('');
  const showCard=(words:string)=> !sq || words.toLowerCase().includes(sq.toLowerCase());
  return <div><input placeholder="Search settings… (theme, speed, backup, shortcuts)" value={sq} onChange={e=>setSq(e.target.value)} aria-label="Search settings" style={{marginBottom:12}}/><div className="grid2">
    <div className="card" style={{display:showCard('theme appearance mode language text size performance speed')?'':'none'}}><h3>{t('settings.appearance')}</h3>
      <label>{t('settings.theme')}<select value={theme} onChange={e=>setTheme(e.target.value as Theme)} aria-label="Theme"><option value="light">Cartridge & Ink (Default Light)</option><option value="butter">Yellow Butter Paper</option><option value="dark">2 AM Hostel Dark</option><option value="blueprint">Classic Blueprint</option><option value="system">System</option><option value="highcontrast">High contrast</option></select></label>
      <label style={{marginTop:10}}>{t('settings.mode')}<select value={mode} onChange={e=>setMode(e.target.value as Mode)}><option value="beginner">{t('settings.easy')}</option><option value="standard">{t('settings.standard')}</option><option value="advanced">{t('settings.pro')}</option></select></label>
      <label style={{marginTop:10}}>{t('settings.textSize')} ({textSize}px)<input type="range" min={13} max={20} value={textSize} onChange={e=>setTextSize(+e.target.value)}/></label>
      <p className="muted small">Preferences are remembered on this device.</p>
      <label style={{marginTop:14}}>{t('settings.phoneSpeed')}<select value={perfMode} onChange={e=>onPerf(e.target.value as PerfMode)}><option value="auto">Automatic (recommended)</option><option value="light">Light — for 2 GB phones (smaller photos, less memory)</option><option value="full">Full quality — bigger phones / computers</option></select></label>
      <p className="muted small">{perfReason} Currently: <strong>{perfLight?'Light':'Full'}</strong>. Studios load only when you open them, and everything runs on your device — no server does your drawing.</p>
    </div>
    <div className="card" style={{display:showCard('help data backup shortcuts export feedback storage')?'':'none'}}><h3>Help &amp; data</h3>
      <div className="row wrap"><button className="btn secondary" onClick={shortcuts}>Keyboard shortcuts</button><button className="btn secondary" onClick={exportAll}>Export all projects (JSON backup)</button></div>
      <p className="muted small" style={{marginTop:12}}>Offline: after first online visit the app shell is cached by the service worker and works without connection. New app updates need connectivity once. Projects are local files you control — no account, no uploads.</p>
      <div className="muted small" style={{marginTop:8}}><strong>iPhone/iPad:</strong> tap Share → “Add to Home Screen”. <strong>Android/Chrome:</strong> use the Install banner when it appears, or browser menu → Install app.</div>
      <RecoverBox onRecover={onRecoverProject}/>
      <PrivacyCheckBox/>
      <FeedbackBox/>
      <h4>Getting help in-app</h4><ul className="muted small" style={{lineHeight:1.7}}><li>Every tool button shows a one-line hint when selected.</li><li>Trace: “Your drawing has not been calibrated yet” appears until you pick two points.</li><li>Sheets preflight explains each warning in plain language.</li></ul>
      <button className="btn small secondary" onClick={()=>notify('Tip dismissed for this session. Guidance hints can be ignored — they never change your geometry.')}>Dismiss tips (session)</button>
    </div></div></div>;
}
