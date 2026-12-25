import React, { useEffect, useMemo, useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';
import { TIER1, STATE_PRESETS, loadCustomRulesets, saveCustomRulesets, loadActiveRulesetId, saveActiveRulesetId, findRuleset, effectiveRuleset, computeCompliance, withEdits, blankCustom, auditHash, saveAuditSummary, type Ruleset } from '../../core/rulesets';
import { makeShape } from '../../core/model/types';
import { useT } from '../../core/i18n';

interface Props { project: ArqoraProject; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; }

export interface FitRow { den: number; viewWmm: number; viewHmm: number; totalWmm: number; totalHmm: number; fits: boolean; }
export function computeFit(realWm: number, realHm: number, views: number, usableWmm: number, usableHmm: number, gapMm = 10): FitRow[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, views))));
  const rows = Math.max(1, Math.ceil(Math.max(1, views) / cols));
  return [20, 50, 100, 200, 500].map(den => {
    const viewWmm = (realWm * 1000) / den, viewHmm = (realHm * 1000) / den;
    const totalWmm = cols * viewWmm + (cols - 1) * gapMm;
    const totalHmm = rows * viewHmm + (rows - 1) * gapMm;
    return { den, viewWmm, viewHmm, totalWmm, totalHmm, fits: totalWmm <= usableWmm && totalHmm <= usableHmm };
  });
}
export function stairCalc(riser:number, tread:number, floors:number){ const going=2*riser+tread; return {going, pitch: Math.atan2(riser,tread)*180/Math.PI, steps: Math.ceil(floors/riser), goingOK: going>=550&&going<=700}; }
export function fsiCalc(plot:number, built:number, floors:number){ const far=built/plot; return {far, fsiPercent: far*100}; }
export function solarPos(lat:number, dayOfYear:number, hour:number){
  const decl=-23.44*Math.cos((2*Math.PI/365)*(dayOfYear+10));
  const ha=(hour-12)*15; const latR=lat*Math.PI/180, dR=decl*Math.PI/180, hR=ha*Math.PI/180;
  const sinAlt=Math.sin(latR)*Math.sin(dR)+Math.cos(latR)*Math.cos(dR)*Math.cos(hR);
  const alt=Math.asin(Math.max(-1,Math.min(1,sinAlt)))*180/Math.PI;
  const az=Math.atan2(Math.sin(hR), Math.cos(hR)*Math.sin(latR)-Math.tan(dR)*Math.cos(latR))*180/Math.PI+180;
  return {decl:+decl.toFixed(1), altitude:+alt.toFixed(1), azimuth:+(((az%360)+360)%360).toFixed(1)};
}

export async function mergePdfBuffers(buffers: (ArrayBuffer|Uint8Array)[]): Promise<{ bytes: Uint8Array; pages: number }> {
  const { PDFDocument } = await import('pdf-lib');
  const out = await PDFDocument.create();
  for (const buf of buffers) {
    const raw = buf instanceof Uint8Array ? buf.buffer.slice(buf.byteOffset, buf.byteOffset+buf.byteLength) : buf.slice(0);
    const src = await PDFDocument.load(raw as ArrayBuffer);
    const copied = await out.copyPages(src, src.getPageIndices());
    copied.forEach(pg => out.addPage(pg));
  }
  const bytes = await out.save({ useObjectStreams: true });
  return { bytes, pages: out.getPageCount() };
}
export default function UtilitiesStudio({project, update, notify}:Props){
  const tr=useT();
  const [scalePaper,setScalePaper]=useState(42); const [scaleDen,setScaleDen]=useState(50);
  const [areaPts,setAreaPts]=useState('0,0 5000,0 5000,3000 0,3000');
  const [plot,setPlot]=useState(1000); const [built,setBuilt]=useState(2400);
  const [riser,setRiser]=useState(150); const [tread,setTread]=useState(280); const [floorH,setFloorH]=useState(3000);
  const [rampLen,setRampLen]=useState(6000); const [rampRise,setRampRise]=useState(900);
  const [lat,setLat]=useState(13.08); const [doy,setDoy]=useState(172); const [hour,setHour]=useState(12);
  const [northAngle,setNorthAngle]=useState(0);
  const [compKB,setCompKB]=useState(0);
  const [fitIn,setFitIn]=useState({w:15,h:10,views:3,sheet:'A1',margin:10,tbH:35});
  const fitDims: Record<string,[number,number]> = { A0:[841,1189], A1:[594,841], A2:[420,594], A3:[297,420], A4:[210,297] };
  const fitRows = (()=>{ const [sw0,sh0]=fitDims[fitIn.sheet]!||fitDims.A1; const land=sw0<sh0; const sw=land? sh0:sw0, sh=land? sw0:sh0; const usableW=sw-fitIn.margin*2, usableH=sh-fitIn.margin*2-fitIn.tbH; return {rows: computeFit(fitIn.w,fitIn.h,fitIn.views,usableW,usableH), usableW, usableH, sw, sh}; })();
  const bestFit = fitRows.rows.filter(r=>r.fits).sort((a,b)=>a.den-b.den)[0]!;
  const [mergeFiles,setMergeFiles]=useState<{id:string;name:string;buf:ArrayBuffer;size:number}[]>([]);
  const [targetMB,setTargetMB]=useState(10); const [mergeResult,setMergeResult]=useState<string|null>(null);
  const [rulesetId,setRulesetId]=useState(()=>loadActiveRulesetId());
  const [customSaved,setCustomSaved]=useState<Ruleset[]>(()=>loadCustomRulesets());
  const [ruleDraft,setRuleDraft]=useState<Ruleset>(()=>findRuleset(loadActiveRulesetId()));
  const [showAudit,setShowAudit]=useState<Record<string,boolean>>({});
  const [plotW,setPlotW]=useState(15); const [plotD,setPlotD]=useState(20);
  const eff = effectiveRuleset(ruleDraft);
  const compliance = computeCompliance(plotW, plotD, built, ruleDraft);
  const selectRuleset=(id:string)=>{ const r=findRuleset(id); setRulesetId(id); saveActiveRulesetId(id); setRuleDraft({...r}); };
  const editParam=(k:keyof Ruleset, v:string)=>{ setRuleDraft(r=>withEdits(r,{[k]: v===''? null : +v} as Partial<Ruleset>)); };
  const saveAsCustom=()=>{ const copy:Ruleset={...ruleDraft, id:'custom-'+Math.random().toString(36).slice(2,8), tier:3, name: ruleDraft.name.includes('My')? ruleDraft.name : 'My ruleset — '+ruleDraft.name, customEdited:true}; const list=[...customSaved,copy]; setCustomSaved(list); saveCustomRulesets(list); setRulesetId(copy.id); saveActiveRulesetId(copy.id); setRuleDraft(copy); notify('Custom ruleset saved on this device: '+copy.name); };
  const exportRuleset=()=>{ const b=new Blob([JSON.stringify(ruleDraft,null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-ruleset.json'; a.click(); notify('Ruleset JSON downloaded — share it with your class/team.'); };
  // persist audit summary whenever inputs change (Sheets stamp reads this)
  useEffect(()=>{ const sum={rulesetName:ruleDraft.name, source:ruleDraft.source, customEdited:!!ruleDraft.customEdited, indicative:ruleDraft.indicative, plotAreaM2:compliance.plotAreaM2, builtUpM2:built, achievedFSI:compliance.achievedFSI, maxFSI:eff.maxFSI, groundCoveragePct:compliance.groundCoveragePct, maxCoveragePct:eff.groundCoveragePct, osrProvidedPct:compliance.osrProvidedPct, osrRequiredPct:eff.osrPct, frontSetbackM:eff.frontSetbackM, rearSetbackM:eff.rearSetbackM, sideSetbackM:eff.sideSetbackM, stairCheck: stair.goingOK? 'PASS (2R+T='+stair.going+'mm in 550–700 comfort band)':'CHECK (2R+T='+stair.going+'mm outside 550–700)', rampCheck: 'Ramp 1:'+(rampRise? (rampLen/rampRise).toFixed(1):'—')+' vs required 1:'+(eff.rampDenominator||12), timestamp:new Date().toISOString()}; saveAuditSummary({...sum, hash:auditHash(sum)}); },[plotW,plotD,built,ruleDraft,riser,tread,rampLen,rampRise]);
  const [juris,setJuris]=useState(()=>{ try{ return JSON.parse(localStorage.getItem('arqora:jurisdiction')||'{"name":"","source":"","version":""}'); }catch{ return {name:'',source:'',version:''}; } });
  const saveJuris=(j:any)=>{ setJuris(j); try{localStorage.setItem('arqora:jurisdiction',JSON.stringify(j));}catch{} };

  const area=useMemo(()=>{ try{ const pts=areaPts.trim().split(/\s+/).map(s=>{const [x=0,y=0]=s.split(',').map(Number); return {x,y};}).filter(p=>isFinite(p.x)&&isFinite(p.y)); let a=0; for(let i=0;i<pts.length;i++){ const p=pts[i]!,q=pts[(i+1)%pts.length]!; a+=p.x*q.y-q.x*p.y; } return Math.abs(a/2)/1e6; }catch{ return 0; } },[areaPts]);
  const realMm=scalePaper*scaleDen;
  const stair=stairCalc(riser,tread,floorH); const fsi=fsiCalc(plot,built,1); const rampPct=rampRise/rampLen*100; const rampAngle=Math.atan2(rampRise,rampLen)*180/Math.PI; const rampRatio=rampRise===0?0:rampLen/rampRise;
  const sun=solarPos(lat,doy,hour);

  const addNorth=()=>{ const s=makeShape({kind:'polyline',layerId:'annotations',name:'North arrow',points:[{x:200,y:600},{x:260,y:520},{x:200,y:560},{x:140,y:520},{x:200,y:600}],stroke:'#111827',strokeWidthMm:0.5,text:'N'}); update(p=>({...p,shapes:[...p.shapes,s]})); notify('North arrow added to Draw canvas (name “North arrow” — preflight will find it). Rotate it in Draw with Node tool / Rotate.'); };
  const addScaleBar=()=>{ const segs=[0,1,2,3,4,5].map(i=>({x:100+i*1000/ (scaleDen/10),y:800})); const s=makeShape({kind:'polyline',layerId:'dimensions',name:'Scale bar',points:[{x:100,y:800},{x:100+5000,y:800}],stroke:'#b45309',strokeWidthMm:0.35,text:`0        ${ (5000/1000).toFixed(1)} m  (1:${scaleDen})`}); update(p=>({...p,shapes:[...p.shapes,s]})); notify(`Scale bar added: 5 m at 1:${scaleDen}. Label auto-computed — verify before printing.`); };

  return <div>
    <div className="card" style={{marginBottom:14}}><h2 style={{marginTop:0}}>{tr('utilities.title')}</h2><p className="muted">Educational calculations with assumptions shown. Jurisdiction-specific regulation profiles (with source + version) must be added by your institution before any “compliance” claim — ARQORA never labels a design legally compliant from these helpers alone.</p></div>
    <div className="card" style={{marginBottom:14}}>
      <h3 style={{marginTop:0}}>📐 Rules engine — 3 tiers, pan-India, fully editable</h3>
      <div className="grid3" style={{gap:12}}>
        <div className="panel" style={{background:'#FBF8F2'}}><h4>Tier 1 · National baseline</h4><p className="muted small"><strong>{TIER1.name}</strong></p><p className="muted small">{TIER1.source}. Stair riser ≤ {TIER1.riserMaxMm} mm · tread ≥ {TIER1.treadMinMm} mm · ramp 1:{TIER1.rampDenominator} are the fallback defaults when a state preset leaves a value blank. BIS SP 46 / ISO sheet & line conventions are handled in Sheets/Standards.</p></div>
        <div className="panel" style={{background:'#FBF8F2'}}><h4>Tier 2 · State / municipal presets</h4>
          <label>Choose your state ruleset<select value={rulesetId} onChange={e=>selectRuleset(e.target.value)}>{[...STATE_PRESETS, ...customSaved].map(r=><option key={r.id} value={r.id}>{r.name}{r.tier===3?' (custom)':''}</option>)}</select></label>
          <p className="muted small">{ruleDraft.source||'No source recorded — add it when you edit.'} {ruleDraft.version? `· ${ruleDraft.version}`:''} {ruleDraft.indicative && <strong>· Indicative starting values — verify against the official byelaw & zone before relying on them.</strong>}</p>
          <button className="btn small secondary" onClick={()=>{ const b=blankCustom(); const list=[...customSaved,b]; setCustomSaved(list); saveCustomRulesets(list); setRulesetId(b.id); saveActiveRulesetId(b.id); setRuleDraft(b); notify('Blank custom template loaded — fill in your municipality numbers.'); }}>+ Blank custom template</button>
        </div>
        <div className="panel" style={{background:'#FBF8F2'}}><h4>Tier 3 · Edit &amp; lock your overrides ✎</h4>
          <label>Profile name<input value={ruleDraft.name} onChange={e=>setRuleDraft(r=>({...r,name:e.target.value,customEdited:true}))}/></label>
          <div className="grid2" style={{gap:6,marginTop:6}}>
            {([['maxFSI','Max FSI'],['groundCoveragePct','Ground coverage %'],['frontSetbackM','Front setback (m)'],['rearSetbackM','Rear setback (m)'],['sideSetbackM','Side setback (m)'],['osrPct','OSR %'],['riserMaxMm','Stair riser max (mm)'],['treadMinMm','Stair tread min (mm)'],['rampDenominator','Ramp 1 : x']] as [keyof Ruleset,string][]).map(([k,lab])=>(
              <div key={k}><label>✎ {lab}</label><input type="number" step="any" value={(ruleDraft[k]! as any)??''} placeholder={String((TIER1 as any)[k]!??'—')} onChange={e=>editParam(k,e.target.value)}/></div>))}
          </div>
          <p className="muted small">Blank = Tier-1 baseline applies. Editing marks this profile <strong>Custom Edited</strong> and stamps every audit with it.</p>
          <div className="row wrap"><button className="btn small" onClick={saveAsCustom}>Save as my ruleset</button><button className="btn small secondary" onClick={exportRuleset}>Export JSON</button>
          <label className="btn small secondary" style={{cursor:'pointer'}}>Import JSON<input type="file" accept=".json,application/json" hidden onChange={async e=>{ const f=e.target.files?.[0]; if(!f) return; try{ const j=JSON.parse(await f.text()); if(!j?.name) throw new Error('no name'); const copy={...j,id:'custom-'+Math.random().toString(36).slice(2,8),tier:3 as const,customEdited:true}; const list=[...customSaved,copy]; setCustomSaved(list); saveCustomRulesets(list); setRulesetId(copy.id); saveActiveRulesetId(copy.id); setRuleDraft(copy); notify('Imported ruleset: '+copy.name); }catch{ notify('That file is not a valid ARQORA ruleset JSON.'); } e.target.value=''; }}/></label></div>
        </div>
      </div>
      <p className="muted small" style={{marginTop:8}}>Active: <strong>{ruleDraft.name}</strong> {ruleDraft.customEdited? <span className="chip warn">Custom Edited by User</span>: <span className="chip ok">Unmodified preset</span>} {ruleDraft.indicative && <span className="chip warn">Indicative values — verify</span>}</p>
    </div>
    <div className="grid3">
      <div className="panel" style={{borderColor: bestFit? '#7A9B7E':'#E7C9C0'}}><h4>🎯 Will it fit? — exam sheet simulator</h4>
        <p className="muted small">Wrong scale = ruined exam sheet. Enter your drawing and sheet — green is the largest scale that fits inside the border + title block.</p>
        <div className="grid2" style={{gap:8}}>
          <div><label>Drawing width (m)</label><input type="number" value={fitIn.w} onChange={e=>setFitIn({...fitIn,w:Math.max(0.1,+e.target.value||0)})}/></div>
          <div><label>Drawing height (m)</label><input type="number" value={fitIn.h} onChange={e=>setFitIn({...fitIn,h:Math.max(0.1,+e.target.value||0)})}/></div>
          <div><label>Number of views</label><input type="number" min={1} max={12} value={fitIn.views} onChange={e=>setFitIn({...fitIn,views:Math.max(1,+e.target.value||1)})}/></div>
          <div><label>Sheet (landscape)</label><select value={fitIn.sheet} onChange={e=>setFitIn({...fitIn,sheet:e.target.value})}>{Object.keys(fitDims).map(k=><option key={k}>{k}</option>)}</select></div>
          <div><label>Margin (mm)</label><input type="number" value={fitIn.margin} onChange={e=>setFitIn({...fitIn,margin:Math.max(0,+e.target.value||0)})}/></div>
          <div><label>Title-block height (mm)</label><input type="number" value={fitIn.tbH} onChange={e=>setFitIn({...fitIn,tbH:Math.max(0,+e.target.value||0)})}/></div>
        </div>
        <p className="muted small">Usable: {fitRows.usableW.toFixed(0)} × {fitRows.usableH.toFixed(0)} mm on {fitIn.sheet} landscape ({fitRows.sw}×{fitRows.sh} mm)</p>
        <table aria-label="Scale fit results"><thead><tr><th>Scale</th><th>Each view on paper</th><th>All views</th><th>Fits?</th></tr></thead><tbody>
          {fitRows.rows.map(r=><tr key={r.den} style={bestFit&&r.den===bestFit.den?{background:'#E6EDE4',fontWeight:700}:undefined}><td>1:{r.den}</td><td>{(r.viewWmm/10).toFixed(1)} × {(r.viewHmm/10).toFixed(1)} cm</td><td>{(r.totalWmm/10).toFixed(1)} × {(r.totalHmm/10).toFixed(1)} cm</td><td>{r.fits? <span className="chip ok">{bestFit&&r.den===bestFit.den?'✓ BEST FIT':'Fits'}</span> : <span className="chip err">Overflows border/title block</span>}</td></tr>)}
        </tbody></table>
        {bestFit? <p className="small" style={{marginTop:8}}>✅ Use <strong>1:{bestFit.den}</strong> — every view is {(bestFit.viewWmm/10).toFixed(1)} × {(bestFit.viewHmm/10).toFixed(1)} cm on paper.</p> : <p className="small" style={{marginTop:8}}>⚠ Even 1:500 overflows — use a bigger sheet or split views across sheets.</p>}
      </div>
      <details style={{marginTop:12}}>
        <summary style={{cursor:'pointer',fontWeight:700}}>Calculators 1–12 — scale · area · FSI · north · scale bar · stair · ramp · sun · wind · PDF tools</summary>
      <div className="panel"><h4>1 · Scale calibrator</h4>
        <label>Measured on paper/screen (mm)</label><input type="number" value={scalePaper} onChange={e=>setScalePaper(+e.target.value)}/>
        <label style={{marginTop:8}}>Scale denominator (1 : X)</label><input type="number" value={scaleDen} onChange={e=>setScaleDen(+e.target.value)}/>
        <p style={{marginTop:10}}>Real size = <strong>{realMm.toFixed(0)} mm</strong> ({(realMm/1000).toFixed(3)} m)</p>
        <div className="row wrap">{[1,10,20,50,100,200,500].map(d=><button key={d} className="btn small secondary" onClick={()=>setScaleDen(d)}>1:{d}</button>)}</div>
      </div>
      <div className="panel"><h4>2 · Floor-area calculator</h4>
        <label>Polygon points “x,y” in mm, space separated (order around shape)</label><textarea rows={3} value={areaPts} onChange={e=>setAreaPts(e.target.value)}/>
        <p>Area = <strong>{area.toFixed(2)} m²</strong> <span className="muted small">(shoelace formula; assumes flat single polygon)</span></p>
        <p className="muted small">For rooms, sum per polygon. Carpet vs built-up definitions vary by jurisdiction — state yours on the sheet.</p>
      </div>
      <div className="panel"><h4>3 · FSI / FAR calculator</h4>
        <label>Plot area (m²)</label><input type="number" value={plot} onChange={e=>setPlot(+e.target.value)}/>
        <label style={{marginTop:8}}>Total built-up (all floors, m²)</label><input type="number" value={built} onChange={e=>setBuilt(+e.target.value)}/>
        <p style={{marginTop:10}}>FSI = <strong>{fsi.far.toFixed(2)}</strong> ({fsi.fsiPercent.toFixed(0)}%)</p>
        <div className="grid2" style={{gap:8,marginTop:6}}><div><label>Plot width (m)</label><input type="number" value={plotW} onChange={e=>setPlotW(Math.max(0,+e.target.value||0))}/></div><div><label>Plot depth (m)</label><input type="number" value={plotD} onChange={e=>setPlotD(Math.max(0,+e.target.value||0))}/></div></div>
        <p className="muted small">Educational only. Exclusions (staircase headroom, mumty, balconies…) are jurisdiction-specific — check your municipal byelaw profile.</p>
        <button className="btn small secondary" onClick={()=>setShowAudit(v=>({...v,fsi:!v.fsi}))} aria-expanded={!!showAudit.fsi}>🧮 Show Math / Audit</button>
        {showAudit.fsi && <div className="small" style={{marginTop:8,border:'1px solid var(--border)',borderRadius:10,padding:10,background:'var(--surface2)'}}>
          <div>Plot area = {plotW} × {plotD} = <strong>{compliance.plotAreaM2.toFixed(0)} m²</strong></div>
          <div>Achieved FSI = Built-up ({built} m²) ÷ Plot ({compliance.plotAreaM2.toFixed(0)} m²) = <strong>{compliance.achievedFSI.toFixed(2)}</strong></div>
          <div>Rule: Max permissible FSI = <strong>{eff.maxFSI??'not set'}</strong> [{ruleDraft.name} — stack: Tier-3 override → Tier-2 preset → Tier-1]</div>
          <div>Status: <strong>{compliance.fsiStatus}</strong></div>
          <div>Buildable footprint = ({plotW} − 2×side {eff.sideSetbackM??0}m) × ({plotD} − front {eff.frontSetbackM??0}m − rear {eff.rearSetbackM??0}m) = <strong>{compliance.buildableW.toFixed(1)} × {compliance.buildableD.toFixed(1)} m</strong></div>
          <div>Ground coverage = <strong>{compliance.groundCoveragePct.toFixed(1)}%</strong> (max {eff.groundCoveragePct??'not set'}%) — {compliance.coverageStatus}</div>
          <div>Open space provided ≈ <strong>{compliance.osrProvidedPct.toFixed(1)}%</strong> (min {eff.osrPct??'not set'}%) — {compliance.osrStatus}</div>
          <div className="muted small">Source: {ruleDraft.source||'—'} {ruleDraft.version} · {ruleDraft.customEdited?'Custom Edited by User':'Unmodified preset'} · Audit Hash #{auditHash({f:compliance.achievedFSI,r:ruleDraft.id,vals:[eff.maxFSI,eff.groundCoveragePct]})}</div>
        </div>}
        <label style={{marginTop:6}}>Jurisdiction profile (name)<input value={juris.name} onChange={e=>saveJuris({...juris,name:e.target.value})} placeholder="e.g. CMDA / DTCP — Residential zone"/></label>
        <label style={{marginTop:6}}>Source document</label><input value={juris.source} onChange={e=>saveJuris({...juris,source:e.target.value})} placeholder="Byelaw / GO number & year"/>
        <label style={{marginTop:6}}>Version / date</label><input value={juris.version} onChange={e=>saveJuris({...juris,version:e.target.value})} placeholder="e.g. 2019 edition, checked 2026-12"/>
        <p className="muted small">Profile saved on this device and shown with your calculation. ARQORA does not certify compliance — verify against {juris.name||'your official byelaw'} {juris.source?`(${juris.source} ${juris.version})`:''}.</p>
      </div>
      <div className="panel"><h4>4 · North arrow</h4>
        <svg viewBox="0 0 120 120" width="110" style={{display:'block',margin:'6px auto'}} role="img" aria-label="North arrow preview"><g transform={`rotate(${northAngle} 60 60)`}><polygon points="60,12 72,66 60,56 48,66" fill="#0f172a"/><circle cx="60" cy="60" r="46" fill="none" stroke="#94a3b8"/><text x="60" y="100" textAnchor="middle" fontWeight="700">N</text></g></svg>
        <label>Rotation °<input type="number" value={northAngle} onChange={e=>setNorthAngle(+e.target.value)}/></label>
        <button className="btn small" style={{marginTop:8}} onClick={addNorth}>Add to drawing</button>
      </div>
      <div className="panel"><h4>5 · Scale-bar generator</h4>
        <div style={{display:'flex',height:16,margin:'10px 0'}}>{[0,1,2,3,4,5].map(i=><div key={i} style={{flex:1,background:i%2?'#fff':'#111827',border:'1px solid #111827'}}/>)}</div>
        <p className="muted small">Bars: alternating 1 m segments at the selected scale (1:{scaleDen}). Add to canvas:</p>
        <button className="btn small" onClick={addScaleBar}>Add scale bar to drawing</button>
      </div>
      <div className="panel"><h4>6 · Staircase helper</h4>
        <div className="grid2" style={{gap:8}}><div><label>Riser mm</label><input type="number" value={riser} onChange={e=>setRiser(+e.target.value)}/></div><div><label>Tread mm</label><input type="number" value={tread} onChange={e=>setTread(+e.target.value)}/></div><div><label>Floor height mm</label><input type="number" value={floorH} onChange={e=>setFloorH(+e.target.value)}/></div></div>
        <p style={{marginTop:10}}>2R+T = <strong>{stair.going} mm</strong> {stair.goingOK?<span className="chip ok">comfortable 550–700</span>:<span className="chip warn">outside 550–700 comfort band</span>}<br/>Pitch {stair.pitch.toFixed(1)}° · Risers ≈ {stair.steps} (exact count = floor ÷ riser, adjust riser to divide evenly)</p>
        <p className="muted small">Exact riser = floorHeight ÷ ceil(floor÷target). {(floorH/Math.max(1,stair.steps)).toFixed(1)} mm actual.</p>
        <button className="btn small secondary" onClick={()=>setShowAudit(v=>({...v,stair:!v.stair}))} aria-expanded={!!showAudit.stair}>🧮 Show Math</button>
        {showAudit.stair && <div className="small" style={{marginTop:8,border:'1px solid var(--border)',borderRadius:10,padding:10,background:'var(--surface2)'}}>
          <div>2R+T = 2×{riser} + {tread} = <strong>{stair.going} mm</strong> (comfort band 550–700) — <strong>{stair.goingOK?'PASS':'CHECK'}</strong></div>
          <div>Riser {riser} mm vs max {eff.riserMaxMm??'—'} mm — <strong>{eff.riserMaxMm===null?'not set': riser<=eff.riserMaxMm?'PASS':'OVER LIMIT'}</strong></div>
          <div>Tread {tread} mm vs min {eff.treadMinMm??'—'} mm — <strong>{eff.treadMinMm===null?'not set': tread>=eff.treadMinMm?'PASS':'BELOW MINIMUM'}</strong></div>
          <div className="muted small">Rule: {ruleDraft.name} (Tier-1 NBC baseline fallback) · {ruleDraft.customEdited?'Custom Edited by User':'Unmodified preset'} · Pitch {stair.pitch.toFixed(1)}°</div></div>}
      </div>
      <div className="panel"><h4>7 · Ramp helper</h4>
        <label>Rise mm</label><input type="number" value={rampRise} onChange={e=>setRampRise(+e.target.value)}/>
        <label style={{marginTop:8}}>Going (horizontal) mm</label><input type="number" value={rampLen} onChange={e=>setRampLen(+e.target.value)}/>
        <p style={{marginTop:10}}>Gradient <strong>1:{rampRatio?rampRatio.toFixed(1):'—'}</strong> · {rampPct.toFixed(1)}% · {rampAngle.toFixed(1)}°</p>
        <p className="muted small">Common accessible target 1:12 ≈ 8.33% — verify against NBC / local accessibility rules for your jurisdiction.</p>
        <button className="btn small secondary" onClick={()=>setShowAudit(v=>({...v,ramp:!v.ramp}))} aria-expanded={!!showAudit.ramp}>🧮 Show Math</button>
        {showAudit.ramp && <div className="small" style={{marginTop:8,border:'1px solid var(--border)',borderRadius:10,padding:10,background:'var(--surface2)'}}>
          <div>Gradient = Rise {rampRise} mm ÷ Going {rampLen} mm = 1:{rampRatio? rampRatio.toFixed(1):'—'} ({rampPct.toFixed(1)}%)</div>
          <div>Required gentler than or equal to 1:{eff.rampDenominator??'—'} — <strong>{eff.rampDenominator===null?'not set': rampRatio>=eff.rampDenominator?'PASS':'STEEPER — FAIL'}</strong></div>
          <div className="muted small">Rule: {ruleDraft.name} · {ruleDraft.customEdited?'Custom Edited by User':'Unmodified preset'} · Verify landings/widths against the code clause for your occupancy.</div></div>}
      </div>
      <div className="panel"><h4>8 · Sun-path &amp; shadow study</h4>
        <div className="grid3" style={{gap:8}}><div><label>Latitude °</label><input type="number" value={lat} onChange={e=>setLat(+e.target.value)}/></div><div><label>Day of year</label><input type="number" value={doy} onChange={e=>setDoy(+e.target.value)}/></div><div><label>Hour</label><input type="number" value={hour} onChange={e=>setHour(+e.target.value)}/></div></div>
        <svg viewBox="0 0 200 110" width="100%" style={{marginTop:10,background:'var(--surface2)',borderRadius:10}} role="img" aria-label="Sun path diagram">
          <path d="M10 100 A90 90 0 0 1 190 100" fill="none" stroke="#f59e0b" strokeWidth="3"/>
          <line x1="10" y1="100" x2="190" y2="100" stroke="#64748b"/>
          <text x="10" y="95" fontSize="10">E</text><text x="182" y="95" fontSize="10">W</text><text x="92" y="20" fontSize="10">N (approx)</text>
          <circle cx={100+90*Math.sin((sun.azimuth-90)*Math.PI/180)} cy={100-90*Math.sin(sun.altitude*Math.PI/180)} r="7" fill="#f59e0b"/>
        </svg>
        <p>Declination {sun.decl}° · Altitude <strong>{sun.altitude}°</strong> · Azimuth <strong>{sun.azimuth}°</strong> (from North, clockwise)</p>
        <p className="muted small">Approximate solar-position formulas (no refraction/ephemeris). Shadow length of a vertical object = height ÷ tan(altitude). E.g. 3 m wall → {sun.altitude>0? (3/Math.tan(sun.altitude*Math.PI/180)).toFixed(2):'—'} m.</p>
      </div>
      <div className="panel"><h4>9 · Wind-rose visualisation</h4>
        <p className="muted small">Enter prevailing wind frequencies % per direction (N NE E SE S SW W NW):</p>
        <WindRose/>
      </div>
      <div className="panel"><h4>10 · Grayscale preview</h4>
        <p className="muted small">Open <strong>Sheets</strong> and tick “Grayscale preview” — thin lines below ~0.18 mm and low-contrast colours are flagged there.</p>
      </div>
      <div className="panel"><h4>11 · Merge &amp; compress PDFs (offline portfolio)</h4>
        <p className="muted small">Merge scanned sheets / sheet PDFs into ONE portfolio PDF and compress with object streams — on your device, no internet, no daily limits, no sharpness loss. Vector PDFs from ARQORA Sheets stay tiny; for huge scans, export from Sheets instead of compressing photos.</p>
        <input type="file" accept=".pdf,application/pdf" multiple aria-label="PDFs to merge" onChange={async e=>{ const fs=Array.from(e.target.files||[]); const items:{id:string;name:string;buf:ArrayBuffer;size:number}[]=[]; for(const f of fs){ items.push({id:Math.random().toString(36).slice(2),name:f.name,buf:await f.arrayBuffer(),size:f.size}); } setMergeFiles(prev=>[...prev,...items]); e.target.value=''; }}/>
        {mergeFiles.length>0 && <div style={{marginTop:8,display:'flex',flexDirection:'column',gap:6}}>
          {mergeFiles.map((f,i)=><div key={f.id} className="row"><span style={{flex:1}}><strong>{i+1}. {f.name}</strong> <span className="muted small">({(f.size/1024).toFixed(0)} KB)</span></span>
            <button className="btn small secondary" disabled={i===0} onClick={()=>setMergeFiles(prev=>{ const n=[...prev]; [n[i-1]!,n[i]!]=[n[i]!,n[i-1]!]; return n; })}>↑</button>
            <button className="btn small secondary" disabled={i===mergeFiles.length-1} onClick={()=>setMergeFiles(prev=>{ const n=[...prev]; [n[i+1]!,n[i]!]=[n[i]!,n[i+1]!]; return n; })}>↓</button>
            <button className="btn small danger" onClick={()=>setMergeFiles(prev=>prev.filter(x=>x.id!==f.id))}>Remove</button></div>)}
          <label style={{marginTop:6}}>Target size (MB)<input type="number" value={targetMB} onChange={e=>setTargetMB(Math.max(1,+e.target.value))} style={{width:110}}/></label>
          <p className="muted small">Total input: {(mergeFiles.reduce((a,f)=>a+f.size,0)/1048576).toFixed(2)} MB</p>
          <button className="btn small" onClick={async()=>{ try{ const {bytes,pages}=await mergePdfBuffers(mergeFiles.map(f=>f.buf)); const mb=bytes.length/1048576; const b=new Blob([bytes as BlobPart],{type:'application/pdf'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-portfolio.pdf'; a.click(); const msg=`Merged ${mergeFiles.length} file(s) → ${pages} pages, ${(bytes.length/1024).toFixed(0)} KB (${mb.toFixed(2)} MB) ${mb<=targetMB?'✓ under '+targetMB+' MB target':'⚠ over '+targetMB+' MB — export sheets as vectors/PNG from Sheets for a smaller portfolio'}`; setMergeResult(msg); notify(msg); }catch(err:any){ notify(`Merge failed (${err?.message||'encrypted/unsupported PDF'}). Remove that file and retry.`); } }}>Merge &amp; compress → download portfolio PDF</button>
          {mergeResult && <p className="small" style={{marginTop:6}}>{mergeResult}</p>}
        </div>}
        {!mergeFiles.length && <p className="muted small" style={{marginTop:6}}>Add one or more PDFs above (order = portfolio order).</p>}
      </div>
      <div className="panel"><h4>12 · Tiled-print generator</h4>
        <p className="muted small">In <strong>Sheets</strong>, tick “Tiled A4 assembly preview” for A1/A2→A4 with overlap, registration marks and assembly order.</p>
      </div>
      </details>
    </div>
  </div>;
}
function WindRose(){
  const [vals,setVals]=useState<number[]>([8,6,12,18,14,16,15,11]);
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  const max=Math.max(1,...vals);
  return <div>
    <svg viewBox="0 0 160 160" width="150" style={{display:'block',margin:'4px auto'}} role="img" aria-label="Wind rose">
      {vals.map((v,i)=>{ const a=(i*45-90)*Math.PI/180; const r=v/max*62+6; const x2=80+Math.cos(a)*r, y2=80+Math.sin(a)*r; return <g key={i}><line x1="80" y1="80" x2={x2} y2={y2} stroke="#0284c7" strokeWidth={3+v/max*5}/><text x={80+Math.cos(a)*72} y={80+Math.sin(a)*72+3} textAnchor="middle" fontSize="9">{dirs[i]!}</text></g>; })}
    </svg>
    <div className="grid3" style={{gap:6}}>{dirs.map((d,i)=><div key={d}><label>{d} %</label><input type="number" value={vals[i]!} onChange={e=>{ const n=[...vals]; n[i]=+e.target.value; setVals(n); }}/></div>)}</div>
    <p className="muted small">Prevailing: <strong>{dirs[vals.indexOf(max)]!}</strong> ({max}%). Data must come from IMD / local observatory for real projects.</p>
  </div>;
}
