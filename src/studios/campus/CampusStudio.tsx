import React, { useRef, useState } from 'react';
import type { ArqoraProject, Institution } from '../../core/model/types';
import { uid, defaultStudent } from '../../core/model/types';
import { STANDARDS, customStandards, saveCustomStandards, type StandardsProfile } from '../../standards/profiles';
import { encodePreset, type ClassPreset } from '../../core/preset';
import { useT } from '../../core/i18n';


export const SAMPLE_TEMPLATES: Omit<Institution,'id'>[] = [
  { name:'Sample Polytechnic School of Architecture (fictional demo)', abbr:'SPSA-DEMO', university:'Demo State Technological University', department:'Department of Architecture', verified:false, verifiedNote:'Fictional sample for testing — not a real institution.', preferredSheets:['A3','A2','A1'], titleBlockLayout:'Bottom-right horizontal', studentFields:['Register number','Roll number','Batch','Semester','Section'], projection:'first' },
  { name:'Sample Institute of Design & Planning (fictional demo)', abbr:'SIDP-DEMO', university:'Demo University of Arts & Built Environment', department:'School of Architecture', verified:false, verifiedNote:'Fictional sample for testing — not a real institution.', preferredSheets:['A2','A1','A0'], titleBlockLayout:'Right-side vertical', studentFields:['University number','Admission number','Academic year','Semester','Studio group'], projection:'third' },
  { name:'Sample College of Architecture — Compact Studio (fictional demo)', abbr:'SCA-DEMO', university:'Demo National Institute (fictional)', department:'Department of Architecture & Urban Design', verified:false, verifiedNote:'Fictional sample for testing — not a real institution.', preferredSheets:['A3','A4'], titleBlockLayout:'Compact', studentFields:['Roll number','Batch','Section'], projection:'first' },
];

interface Props { project: ArqoraProject; institutions: Institution[]; setInstitutions:(v:Institution[])=>void; update:(fn:(p:ArqoraProject)=>ArqoraProject)=>void; notify:(m:string)=>void; }

function QuickTitleBlock({project, institutions, setInstitutions, update, notify}:Props){
  const inst=institutions.find(i=>i.id===project.institutionId);
  const subj=project.subjects.find(x=>x.id===project.activeSubjectId);
  const [f,setF]=useState({college:inst?.name||'', department:inst?.department||'Department of Architecture', subjectCode:subj?.subjectCode||'', rollNo:project.student.rollNo||'', sheetNo:subj?.sheetNumber||'1', projection:project.projection});
  const [shared,setShared]=useState(''); const [qrData,setQrData]=useState('');
  const apply=()=>{
    const newInst: Institution = inst? {...inst,name:f.college||inst.name,department:f.department,projection:f.projection} : {id:uid(),name:f.college||'My College',abbr:'',university:'',department:f.department,verified:false,preferredSheets:['A3','A2'],titleBlockLayout:'Bottom-right horizontal',studentFields:['Register number','Roll number','Batch','Semester','Section'],projection:f.projection};
    if(!inst) setInstitutions([...institutions,newInst]);
    else setInstitutions(institutions.map(x=>x.id===inst.id?newInst:x));
    update(pr=>{ const np=JSON.parse(JSON.stringify(pr)); np.institutionId=newInst.id; np.student.rollNo=f.rollNo; np.projection=f.projection as any;
      let sb=np.subjects.find((x:any)=>x.id===np.activeSubjectId);
      if(!sb){ sb={id:uid(),subjectName:'',subjectCode:f.subjectCode,faculty:'',assignmentTitle:'',drawingTitle:'',submissionDate:new Date().toISOString().slice(0,10),sheetNumber:f.sheetNo,category:'Studio'}; np.subjects.push(sb); np.activeSubjectId=sb.id; }
      else { sb.subjectCode=f.subjectCode; sb.sheetNumber=f.sheetNo; }
      return np; });
    notify('Title block saved on this device (30-second setup done).');
  };
  const share=async()=>{
    const page=project.pages.find(x=>x.id===project.activePageId)||project.pages[0]!;
    const preset:ClassPreset={college:f.college,department:f.department,subjectCode:f.subjectCode,rollNo:f.rollNo,sheetNo:f.sheetNo,projection:f.projection as any,scale:project.scale,sheetSize:page?.size,orientation:page?.orientation,marginMm:page?.marginMm};
    const url=`${location.origin}${location.pathname}?preset=${encodePreset(preset)}`;
    setShared(url); setQrData('');
    try{ await navigator.clipboard.writeText(url); }catch{}
    try{ const QR=await import('qrcode'); setQrData(await QR.toDataURL(url,{width:560,margin:2})); notify('Class preset ready — link copied, QR generated below. Scan it or share the link.'); }
    catch{ notify('Preset link ready below — copy and share it (QR could not be generated on this device).'); }
  };
  const printQrCard=()=>{
    if(!qrData||!shared) return notify('Share the preset first — the QR encodes that link.');
    const html=`<!doctype html><html><head><meta charset="utf-8"><title>ARQORA class preset QR</title><style>body{font-family:system-ui;text-align:center;margin:16mm} h1{font-size:26pt;color:#0f766e;margin:0} img{width:70mm;height:70mm;margin:8mm 0} .url{font-size:10pt;word-break:break-all} .preset{font-size:13pt;line-height:1.6}</style></head><body><h1>Scan to load class settings</h1><p class="preset"><strong>${f.college||'Your college'}</strong> · ${f.department}<br/>Subject ${f.subjectCode||'—'} · Roll no. ${f.rollNo||'—'} · Sheet ${f.sheetNo||'1'} · ${f.projection}-angle · ${project.scale}</p><img src="${qrData}" alt="QR code for ARQORA class preset"/><p>Point any phone camera at this code — ARQORA opens offline with these settings pre-filled. No account, nothing uploaded.</p><p class="url">${shared}</p></body></html>`;
    const b=new Blob([html],{type:'text/html'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-preset-qr.html'; a.click(); notify('QR card downloaded — print it and pin it in the studio.');
  };
  return <div className="card" style={{marginBottom:14}}>
    <h3 style={{marginTop:0}}>⚡ 30-second title block</h3>
    <p className="muted small">Type once — college, department, subject code, roll number, sheet number and projection angle save locally and appear on every sheet. No college is hardcoded; this is your own configuration.</p>
    <div className="grid3" style={{gap:10}}>
      <div><label>College name</label><input value={f.college} onChange={e=>setF({...f,college:e.target.value})} placeholder="Your institution name"/></div>
      <div><label>Department</label><input value={f.department} onChange={e=>setF({...f,department:e.target.value})}/></div>
      <div><label>Subject code</label><input value={f.subjectCode} onChange={e=>setF({...f,subjectCode:e.target.value})} placeholder="Your university's code"/></div>
      <div><label>Roll number</label><input value={f.rollNo} onChange={e=>setF({...f,rollNo:e.target.value})}/></div>
      <div><label>Sheet number</label><input value={f.sheetNo} onChange={e=>setF({...f,sheetNo:e.target.value})}/></div>
      <div><label>Projection angle</label><select value={f.projection} onChange={e=>setF({...f,projection:e.target.value as any})}><option value="first">First-angle</option><option value="third">Third-angle</option></select></div>
    </div>
    <div className="row wrap" style={{marginTop:12}}>
      <button className="btn small" onClick={apply}>Save title block</button>
      <button className="btn small secondary" onClick={share}>🔗 Share Class Preset link</button>
      <span className="muted small">Sheet: {project.pages.find(x=>x.id===project.activePageId)?.size} · margins {project.pages.find(x=>x.id===project.activePageId)?.marginMm} mm · scale {project.scale} (set in Sheets)</span>
    </div>
    {shared && <div style={{marginTop:10}}><label>Your class preset link (opens ARQORA with everything pre-filled)</label><input readOnly value={shared} onClick={e=>(e.target as HTMLInputElement).select()}/></div>}
    {qrData && <div style={{marginTop:12,display:'flex',gap:16,flexWrap:'wrap',alignItems:'flex-start'}} role="region" aria-label="Preset QR code">
      <img src={qrData} alt="QR code encoding the class preset link" style={{width:172,height:172,border:'1px solid var(--border)',borderRadius:12,background:'#fff'}}/>
      <div style={{flex:1,minWidth:220}}>
        <strong>Scan to load these class settings</strong>
        <p className="muted small">Classmates: point any phone camera at this code — ARQORA opens with college, subject, roll number, sheet and projection pre-filled.{' '}Works offline after first open; nothing is uploaded.</p>
        <button className="btn small secondary" onClick={printQrCard}>🖨 Print QR card</button>
      </div>
    </div>}
  </div>;
}
export default function CampusStudio({project, institutions, setInstitutions, update, notify}:Props){
  const tr=useT();
  const [search,setSearch]=useState('');
  const [editing,setEditing]=useState<Institution|null>(null);
  const logoRef=useRef<HTMLInputElement>(null);
  const inst=institutions.find(i=>i.id===project.institutionId);
  const filtered=institutions.filter(i=> (i.name+i.university+i.abbr).toLowerCase().includes(search.toLowerCase()));

  const saveInst=(it:Institution)=>{ const exists=institutions.some(x=>x.id===it.id); const next=exists? institutions.map(x=>x.id===it.id?it:x):[...institutions,it]; setInstitutions(next); try{localStorage.setItem('arqora:institutions',JSON.stringify(next));}catch{} setEditing(null); notify(`Saved institution “${it.name}” (${it.verified?'verified':'unverified'}).`); };
  const newInst=()=> setEditing({id:uid(),name:'',abbr:'',university:'',department:'Department of Architecture',verified:false,preferredSheets:['A3','A2'],titleBlockLayout:'Bottom-right horizontal',studentFields:['Register number','Roll number','Batch','Semester','Section'],projection:'first'});

  const onLogo=(f:File)=>{ if(!editing) return; const r=new FileReader(); r.onload=()=>setEditing({...editing,logoDataUrl:r.result as string}); r.readAsDataURL(f); };

  const setStudent=(k:string,v:string)=>update(p=>({...p,student:{...p.student,[k]:v}}));
  const setSubject=(id:string,k:string,v:string)=>update(p=>({...p,subjects:p.subjects.map(s=>s.id===id?{...s,[k]:v}:s)}));
  const addSubject=()=>{ const s={id:uid(),subjectName:'',subjectCode:'',faculty:'',assignmentTitle:'',drawingTitle:'',submissionDate:new Date().toISOString().slice(0,10),sheetNumber:'1',category:'Studio'}; update(p=>({...p,subjects:[...p.subjects,s],activeSubjectId:s.id})); };

  const exportTemplate=()=>{ const tpl={type:'arqora-institution-template',version:'1.0.0',institution:inst||editing}; const b=new Blob([JSON.stringify(tpl,null,2)],{type:'application/json'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-institution-template.json'; a.click(); notify('Template exported — share the JSON; recipients import it below.'); };
  const importTemplate=async(f:File)=>{ try{ const j=JSON.parse(await f.text()); const it=j.institution||j; if(!it?.name) throw new Error('bad template'); const copy={...it,id:uid(),verified:false}; setInstitutions([...institutions,copy]); notify(`Imported “${copy.name}” as an unverified personal copy.`); }catch{ notify('That file is not a valid ARQORA institution template.'); } };

  const [customList,setCustomList]=useState<StandardsProfile[]>(()=>customStandards());
  const persistCustom=(list:StandardsProfile[])=>{ setCustomList(list); saveCustomStandards(list); };
  const duplicatePreset=(base:StandardsProfile)=>{ const copy:StandardsProfile={...base,id:'custom-'+uid(),name:base.name+' (my copy)',verificationStatus:'custom'}; persistCustom([...customList,copy]); notify(`Created your custom copy “${copy.name}”. Edit its name/margin below — the original preset is unchanged.`); };
  const FIELDS:{k:keyof ArqoraProject['student']; label:string}[]=[
    {k:'fullName',label:'Student full name'},{k:'registerNo',label: inst?.studentFields.includes('Register number')?'Register number':'Register number (customise per institution)'},
    {k:'universityNo',label:'University number'},{k:'rollNo',label:'Roll number'},{k:'admissionNo',label:'Admission number (optional)'},
    {k:'batch',label:'Academic batch'},{k:'academicYear',label:'Academic year'},{k:'semester',label:'Semester'},{k:'section',label:'Section'},{k:'studioGroup',label:'Studio group'},
  ];

  return <div>
    <div className="card" style={{marginBottom:14}}>
      <h2 style={{marginTop:0}}>{tr('campus.title')}</h2>
      <p className="muted">Enter permanent details once; title blocks, exports and reviews reuse them. Everything stays on this device unless you export it yourself. No institution is listed as “verified” unless checked against an authoritative source — imported/created profiles start unverified.</p>
    </div>

    <QuickTitleBlock project={project} institutions={institutions} setInstitutions={setInstitutions} update={update} notify={notify}/>
    <div className="grid2">
      <details className="card" style={{marginBottom:14}}>
        <summary style={{cursor:'pointer',fontWeight:700}}>{tr('campus.gallery')}</summary>
        <p className="muted">Start from a sample, then edit every field to match your real college. Samples are <strong>fictional demos</strong> (unverified) so nobody mistakes them for a real university. A teacher can export their own finished profile above and share the JSON file with the class.</p>
        <div style={{display:'flex',flexDirection:'column',gap:10}}>
          {SAMPLE_TEMPLATES.map((t,i)=>(
            <div key={i} className="row wrap" style={{border:'1px solid var(--border)',borderRadius:12,padding:12}}>
              <div style={{flex:1,minWidth:220}}><strong>{t.name}</strong> <span className="chip warn">Sample · unverified</span><div className="muted small">{t.university} · {t.titleBlockLayout} · beams {t.preferredSheets.join('/')} · {t.projection==='first'?'first-angle':'third-angle'}</div></div>
              <button className="btn small" onClick={()=>{ const copy:Institution={...t,id:uid()}; setInstitutions([...institutions,copy]); update(p=>({...p,institutionId:copy.id})); notify(`Added “${t.name}” as your (unverified) profile and made it active. Edit it in the list below.`); }}>Use this template</button>
            </div>))}
        </div>
        <p className="muted small">Teacher workflow: create your real profile → Export active as template (JSON) → students import it in Campus → everything appears in their title blocks, still editable per student.</p>
      </details>
      <div className="card">
        <h3>{tr('campus.institutions')}</h3>
        <input placeholder="Search institution or university…" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search institutions"/>
        <div style={{marginTop:10,display:'flex',flexDirection:'column',gap:8}}>
          {filtered.length===0 && <p className="muted">No profiles match. Create your own below — ARQORA does not ship a fabricated directory.</p>}
          {filtered.map(i=>(
            <div key={i.id} className="row" style={{border:'1px solid var(--border)',borderRadius:10,padding:10}}>
              {i.logoDataUrl && <img src={i.logoDataUrl} alt="" style={{height:36,objectFit:'contain'}}/>}
              <div style={{flex:1}}><strong>{i.name}</strong> {i.abbr&&<span className="chip">{i.abbr}</span>} <span className={`chip ${i.verified?'ok':'warn'}`}>{i.verified?'Verified':'Unverified'}</span><div className="muted small">{i.university} · {i.department}</div></div>
              <button className={`btn small ${project.institutionId===i.id?'':'secondary'}`} onClick={()=>{update(p=>({...p,institutionId:i.id})); notify(`Active institution: ${i.name}`);}}>{project.institutionId===i.id?'Active':'Select'}</button>
              <button className="btn small secondary" onClick={()=>setEditing({...i})}>Edit</button>
            </div>))}
        </div>
        <div className="row wrap" style={{marginTop:12}}>
          <button className="btn small" onClick={newInst}>+ Create custom institution</button>
          <label className="btn small secondary" style={{cursor:'pointer'}}>Import template JSON<input type="file" accept=".json,application/json" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) importTemplate(f);}}/></label>
          <button className="btn small secondary" onClick={exportTemplate} disabled={!inst}>Export active as template</button>
        </div>
        {editing && <div style={{border:'1px solid var(--border)',borderRadius:12,padding:14,marginTop:14}}>
          <h4>{institutions.some(x=>x.id===editing.id)?'Edit':'New'} institution</h4>
          <div className="grid2" style={{gap:10}}>
            <div><label>Official institution name</label><input value={editing.name} onChange={e=>setEditing({...editing,name:e.target.value})}/></div>
            <div><label>Abbreviation</label><input value={editing.abbr} onChange={e=>setEditing({...editing,abbr:e.target.value})}/></div>
            <div><label>University / affiliation</label><input value={editing.university} onChange={e=>setEditing({...editing,university:e.target.value})}/></div>
            <div><label>Department</label><input value={editing.department} onChange={e=>setEditing({...editing,department:e.target.value})}/></div>
            <div><label>Address (optional)</label><input value={editing.address||''} onChange={e=>setEditing({...editing,address:e.target.value})}/></div>
            <div><label>Website (optional)</label><input value={editing.website||''} onChange={e=>setEditing({...editing,website:e.target.value})}/></div>
            <div><label>Title-block layout</label><select value={editing.titleBlockLayout} onChange={e=>setEditing({...editing,titleBlockLayout:e.target.value})}><option>Bottom-right horizontal</option><option>Right-side vertical</option><option>Compact</option><option>Custom institution layout</option></select></div>
            <div><label>Preferred projection</label><select value={editing.projection} onChange={e=>setEditing({...editing,projection:e.target.value as any})}><option value="first">First-angle</option><option value="third">Third-angle</option></select></div>
          </div>
          <div style={{marginTop:10}}><label>Priority student identifier fields (comma separated — rename freely)</label><input value={editing.studentFields.join(', ')} onChange={e=>setEditing({...editing,studentFields:e.target.value.split(',').map(s=>s.trim()).filter(Boolean)})}/></div>
          <div style={{marginTop:10}}><label>Preferred sheet sizes (comma separated, e.g. A3, A2)</label><input value={editing.preferredSheets.join(', ')} onChange={e=>setEditing({...editing,preferredSheets:e.target.value.split(',').map(s=>s.trim()).filter(Boolean)})}/></div>
          <label style={{display:'flex',gap:8,marginTop:10}}><input type="checkbox" style={{width:'auto'}} checked={editing.verified} onChange={e=>setEditing({...editing,verified:e.target.checked})}/> Mark verified (only if checked against institution/authoritative source)</label>
          {editing.verified && <div style={{marginTop:8}}><label>Verification note / source</label><input value={editing.verifiedNote||''} onChange={e=>setEditing({...editing,verifiedNote:e.target.value})} placeholder="e.g. Checked against institute handbook URL on 2026-12-23"/></div>}
          <div className="row" style={{marginTop:12}}>
            <input ref={logoRef} type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) onLogo(f);}}/>
            <button className="btn small secondary" onClick={()=>logoRef.current?.click()}>Upload logo</button>
            {editing.logoDataUrl && <><img src={editing.logoDataUrl} alt="Logo preview" style={{height:40}}/><button className="btn small danger" onClick={()=>setEditing({...editing,logoDataUrl:undefined})}>Remove logo</button></>}
            <span className="spacer"/>
            <button className="btn small secondary" onClick={()=>setEditing(null)}>Cancel</button>
            <button className="btn small" onClick={()=> editing.name.trim()? saveInst(editing): notify('Institution name is required.')}>Save profile</button>
          </div>
        </div>}
      </div>

      <div style={{display:'flex',flexDirection:'column',gap:14}}>
        <div className="card">
          <h3>{tr('campus.student')}</h3>
          <div className="grid2" style={{gap:10}}>
            {FIELDS.map(f=><div key={f.k}><label>{f.label}</label><input value={(project.student as any)[f.k]!} onChange={e=>setStudent(f.k,e.target.value)}/></div>)}
          </div>
          <p className="muted small">Fields differ between colleges — rename them via the institution profile above. Not every college uses all of these.</p>
          <button className="btn small secondary" onClick={()=>update(p=>({...p,student:defaultStudent()}))}>Clear student profile</button>
        </div>

        <div className="card">
          <h3>{tr('campus.subjects')}</h3>
          {project.subjects.length===0 && <p className="muted">No subjects yet.</p>}
          <div className="row wrap" style={{marginBottom:10}}>
            <select value={project.activeSubjectId} onChange={e=>update(p=>({...p,activeSubjectId:e.target.value}))} style={{flex:1}}>{project.subjects.map(s=><option key={s.id} value={s.id}>{s.subjectName||'Untitled subject'} {s.subjectCode?`(${s.subjectCode})`:''}</option>)}</select>
            <button className="btn small" onClick={addSubject}>+ Subject</button>
          </div>
          {project.subjects.find(s=>s.id===project.activeSubjectId) && (()=>{ const s=project.subjects.find(x=>x.id===project.activeSubjectId)!; return <div className="grid2" style={{gap:10}}>
            <div><label>Subject name</label><input value={s.subjectName} onChange={e=>setSubject(s.id,'subjectName',e.target.value)}/></div>
            <div><label>Subject code</label><input value={s.subjectCode} onChange={e=>setSubject(s.id,'subjectCode',e.target.value)} placeholder="Your university's code — never assumed"/></div>
            <div><label>Faculty name</label><input value={s.faculty} onChange={e=>setSubject(s.id,'faculty',e.target.value)}/></div>
            <div><label>Project category</label><input value={s.category} onChange={e=>setSubject(s.id,'category',e.target.value)}/></div>
            <div><label>Assignment title</label><input value={s.assignmentTitle} onChange={e=>setSubject(s.id,'assignmentTitle',e.target.value)}/></div>
            <div><label>Drawing title</label><input value={s.drawingTitle} onChange={e=>setSubject(s.id,'drawingTitle',e.target.value)}/></div>
            <div><label>Submission date</label><input type="date" value={s.submissionDate} onChange={e=>setSubject(s.id,'submissionDate',e.target.value)}/></div>
            <div><label>Sheet number</label><input value={s.sheetNumber} onChange={e=>setSubject(s.id,'sheetNumber',e.target.value)}/></div>
            <div><label>Assessment info</label><input value={(s as any).assessment||''} onChange={e=>setSubject(s.id,'assessment' as any,e.target.value)}/></div>
            <div style={{alignSelf:'end'}}><button className="btn small danger" onClick={()=>update(p=>{ const subs=p.subjects.filter(x=>x.id!==s.id); return {...p,subjects:subs,activeSubjectId:subs[0]!?.id||''}; })}>Delete subject</button></div>
          </div>; })()}
        </div>

        <div className="card">
          <h3>{tr('campus.standards')}</h3>
          <p className="muted small">Four layers: technical standards (ISO/BIS) · COA education regulations · university requirements · faculty conventions. COA education rules do <strong>not</strong> prescribe a universal title block or line palette — never label an institution convention as a national standard.</p>
          {STANDARDS.map(s=>(
            <div key={s.id} style={{border:'1px solid var(--border)',borderRadius:10,padding:12,marginBottom:10}}>
              <div className="row"><strong style={{flex:1}}>{s.name}</strong><span className={`chip ${s.verificationStatus==='verified'?'ok':'warn'}`}>{s.verificationStatus}</span></div>
              <div className="muted small" style={{marginTop:6}}>{s.issuer} · {s.identifier} · {s.edition} · Published: {s.pubDate||'not recorded'} · Verified: {s.verificationDate||'not verified'} · {s.jurisdiction}</div>
              <div className="small" style={{marginTop:6}}>{s.source}</div>
              <div className="muted small">Limitations: {s.limitations} · Features: {s.features.join(', ')}</div>
              <button className="btn small secondary" style={{marginTop:8}} onClick={()=>{update(p=>({...p,standardsProfileId:s.id})); notify(`Standards profile set to “${s.name}” for this project.`);}}>Use for this project</button>
              <button className="btn small secondary" style={{marginTop:8,marginLeft:6}} onClick={()=>duplicatePreset(s)}>Duplicate as my custom profile</button>
            </div>))}
          <p className="muted small">Duplicate-and-customise: pick a preset above, then adjust line weights/margins in Draw/Sheets — the original preset is never overwritten (custom values live in the project).</p>
          {customList.map(c=>(
            <div key={c.id} style={{border:'1px dashed var(--accent)',borderRadius:10,padding:12,marginBottom:10}}>
              <input value={c.name} aria-label="Custom profile name" onChange={e=>persistCustom(customList.map(x=>x.id===c.id?{...x,name:e.target.value}:x))}/>
              <div className="row wrap" style={{marginTop:8}}>
                <label style={{margin:0}}>Margin preset (mm)<input type="number" value={c.marginPresetMm} onChange={e=>persistCustom(customList.map(x=>x.id===c.id?{...x,marginPresetMm:+e.target.value}:x))} style={{width:110}}/></label>
                <button className="btn small" onClick={()=>{update(p=>({...p,standardsProfileId:c.id})); notify(`Custom profile “${c.name}” active for this project.`);}}>Use for this project</button>
                <button className="btn small danger" onClick={()=>persistCustom(customList.filter(x=>x.id!==c.id))}>Delete custom</button>
              </div>
              <div className="muted small">Custom (your copy) · based on {c.identifier} · line weights {Object.values(c.lineWeights).join('/')} mm</div>
            </div>))}
        </div>
      </div>
    </div>
  </div>;
}
