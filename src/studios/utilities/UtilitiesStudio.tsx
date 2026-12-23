import React, { useMemo, useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';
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
  const fitRows = (()=>{ const [sw0,sh0]=fitDims[fitIn.sheet]||fitDims.A1; const land=sw0<sh0; const sw=land? sh0:sw0, sh=land? sw0:sh0; const usableW=sw-fitIn.margin*2, usableH=sh-fitIn.margin*2-fitIn.tbH; return {rows: computeFit(fitIn.w,fitIn.h,fitIn.views,usableW,usableH), usableW, usableH, sw, sh}; })();
  const bestFit = fitRows.rows.filter(r=>r.fits).sort((a,b)=>a.den-b.den)[0];
  const [mergeFiles,setMergeFiles]=useState<{id:string;name:string;buf:ArrayBuffer;size:number}[]>([]);
  const [targetMB,setTargetMB]=useState(10); const [mergeResult,setMergeResult]=useState<string|null>(null);
  const [juris,setJuris]=useState(()=>{ try{ return JSON.parse(localStorage.getItem('arqora:jurisdiction')||'{"name":"","source":"","version":""}'); }catch{ return {name:'',source:'',version:''}; } });
  const saveJuris=(j:any)=>{ setJuris(j); try{localStorage.setItem('arqora:jurisdiction',JSON.stringify(j));}catch{} };

  const area=useMemo(()=>{ try{ const pts=areaPts.trim().split(/\s+/).map(s=>{const [x,y]=s.split(',').map(Number); return {x,y};}).filter(p=>isFinite(p.x)&&isFinite(p.y)); let a=0; for(let i=0;i<pts.length;i++){ const p=pts[i],q=pts[(i+1)%pts.length]; a+=p.x*q.y-q.x*p.y; } return Math.abs(a/2)/1e6; }catch{ return 0; } },[areaPts]);
  const realMm=scalePaper*scaleDen;
  const stair=stairCalc(riser,tread,floorH); const fsi=fsiCalc(plot,built,1); const rampPct=rampRise/rampLen*100; const rampAngle=Math.atan2(rampRise,rampLen)*180/Math.PI; const rampRatio=rampRise===0?0:rampLen/rampRise;
  const sun=solarPos(lat,doy,hour);

  const addNorth=()=>{ const s=makeShape({kind:'polyline',layerId:'annotations',name:'North arrow',points:[{x:200,y:600},{x:260,y:520},{x:200,y:560},{x:140,y:520},{x:200,y:600}],stroke:'#111827',strokeWidthMm:0.5,text:'N'}); update(p=>({...p,shapes:[...p.shapes,s]})); notify('North arrow added to Draw canvas (name “North arrow” — preflight will find it). Rotate it in Draw with Node tool / Rotate.'); };
  const addScaleBar=()=>{ const segs=[0,1,2,3,4,5].map(i=>({x:100+i*1000/ (scaleDen/10),y:800})); const s=makeShape({kind:'polyline',layerId:'dimensions',name:'Scale bar',points:[{x:100,y:800},{x:100+5000,y:800}],stroke:'#b45309',strokeWidthMm:0.35,text:`0        ${ (5000/1000).toFixed(1)} m  (1:${scaleDen})`}); update(p=>({...p,shapes:[...p.shapes,s]})); notify(`Scale bar added: 5 m at 1:${scaleDen}. Label auto-computed — verify before printing.`); };

  return <div>
    <div className="card" style={{marginBottom:14}}><h2 style={{marginTop:0}}>{tr('utilities.title')}</h2><p className="muted">Educational calculations with assumptions shown. Jurisdiction-specific regulation profiles (with source + version) must be added by your institution before any “compliance” claim — ARQORA never labels a design legally compliant from these helpers alone.</p></div>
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
        <p className="muted small">Educational only. Exclusions (staircase headroom, mumty, balconies…) are jurisdiction-specific — check your municipal byelaw profile.</p>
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
      </div>
      <div className="panel"><h4>7 · Ramp helper</h4>
        <label>Rise mm</label><input type="number" value={rampRise} onChange={e=>setRampRise(+e.target.value)}/>
        <label style={{marginTop:8}}>Going (horizontal) mm</label><input type="number" value={rampLen} onChange={e=>setRampLen(+e.target.value)}/>
        <p style={{marginTop:10}}>Gradient <strong>1:{rampRatio?rampRatio.toFixed(1):'—'}</strong> · {rampPct.toFixed(1)}% · {rampAngle.toFixed(1)}°</p>
        <p className="muted small">Common accessible target 1:12 ≈ 8.33% — verify against NBC / local accessibility rules for your jurisdiction.</p>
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
            <button className="btn small secondary" disabled={i===0} onClick={()=>setMergeFiles(prev=>{ const n=[...prev]; [n[i-1],n[i]]=[n[i],n[i-1]]; return n; })}>↑</button>
            <button className="btn small secondary" disabled={i===mergeFiles.length-1} onClick={()=>setMergeFiles(prev=>{ const n=[...prev]; [n[i+1],n[i]]=[n[i],n[i+1]]; return n; })}>↓</button>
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
    </div>
  </div>;
}
function WindRose(){
  const [vals,setVals]=useState<number[]>([8,6,12,18,14,16,15,11]);
  const dirs=['N','NE','E','SE','S','SW','W','NW'];
  const max=Math.max(1,...vals);
  return <div>
    <svg viewBox="0 0 160 160" width="150" style={{display:'block',margin:'4px auto'}} role="img" aria-label="Wind rose">
      {vals.map((v,i)=>{ const a=(i*45-90)*Math.PI/180; const r=v/max*62+6; const x2=80+Math.cos(a)*r, y2=80+Math.sin(a)*r; return <g key={i}><line x1="80" y1="80" x2={x2} y2={y2} stroke="#0284c7" strokeWidth={3+v/max*5}/><text x={80+Math.cos(a)*72} y={80+Math.sin(a)*72+3} textAnchor="middle" fontSize="9">{dirs[i]}</text></g>; })}
    </svg>
    <div className="grid3" style={{gap:6}}>{dirs.map((d,i)=><div key={d}><label>{d} %</label><input type="number" value={vals[i]} onChange={e=>{ const n=[...vals]; n[i]=+e.target.value; setVals(n); }}/></div>)}</div>
    <p className="muted small">Prevailing: <strong>{dirs[vals.indexOf(max)]}</strong> ({max}%). Data must come from IMD / local observatory for real projects.</p>
  </div>;
}
