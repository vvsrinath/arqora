import React, { useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';

export interface Lesson { id: string; emoji: string; title: string; what: string; steps: string[]; check: (p: ArqoraProject | null, visited: Record<string, boolean>) => boolean; ctaView: string; ctaLabel: string; }
export const LESSONS: Lesson[] = [
  { id:'project', emoji:'1', title:'Make your first project', what:'A project is like a folder for one whole drawing — all your lines, photos and sheets live inside it.', steps:['Tap the big + New project button.','Type a name, like “My House”.','Tap Create. You are now in Draw.'],
    check:(p)=>!!p, ctaView:'home', ctaLabel:'Make a project' },
  { id:'line', emoji:'2', title:'Draw a line, a box and a circle', what:'Lines are the building blocks of every drawing.', steps:['Go to Draw.','Tap Line (the / icon). Tap once for the start, once for the end.','Tap Rectangle and drag a box.','Tap Circle, tap the middle, drag the edge.','Great — you just drew a house shape!'],
    check:(p)=> !!p && p.shapes.some(s=>s.kind==='line') && p.shapes.some(s=>s.kind==='rect') && p.shapes.some(s=>s.kind==='circle'), ctaView:'draw', ctaLabel:'Go draw' },
  { id:'move', emoji:'3', title:'Move things and fix mistakes', what:'Made a mistake? No problem — nothing is ever lost. Undo brings it back.', steps:['Tap Select (arrow icon).','Tap a shape, then drag it.','Tap Undo (top) to reverse. Tap Redo to bring it back.','Tap a shape, then Delete to remove it.'],
    check:(p,v)=> !!p && p.shapes.length>=3, ctaView:'draw', ctaLabel:'Practise moving' },
  { id:'photo', emoji:'4', title:'Turn a photo of a drawing into lines', what:'Take a photo of your paper drawing. ARQORA straightens it and turns dark lines into editable lines on the screen.', steps:['Go to Trace.','Tap “Upload photo” and pick a drawing photo (or “Generate demo sketch”).','Drag the 4 corner dots to the corners of the paper.','Tap Clean, then “Generate editable vectors”.','Open Draw to see your photo become lines!'],
    check:(p)=> !!p && (p.shapes.length>=4), ctaView:'trace', ctaLabel:'Try Trace' },
  { id:'name', emoji:'5', title:'Put your name on the sheet', what:'Your school name and your name go in a small box called a title block.', steps:['Go to Academic Profile (🎓).','Type your name and class.','Add your subject (like Maths or Drawing).','Your name will appear automatically on every sheet.'],
    check:(p)=> !!p && !!p.student.fullName.trim(), ctaView:'campus', ctaLabel:'Add my name' },
  { id:'print', emoji:'6', title:'Check and print your sheet', what:'Before printing, ARQORA checks your sheet — like a teacher checking homework.', steps:['Go to Sheets.','Look at the check list. Fix anything with a red or yellow mark.','Tap “Export PDF via Print”.','Choose “Save as PDF”, size 100%.','You made a real drawing sheet!'],
    check:(_p,v)=> !!v['sheets']!, ctaView:'sheets', ctaLabel:'Open Sheets' },
];
export function lessonProgress(p: ArqoraProject | null, visited: Record<string, boolean>): { done: boolean[]; doneCount: number } {
  const done = LESSONS.map(l => { try { return l.check(p, visited); } catch { return false; } });
  return { done, doneCount: done.filter(Boolean).length };
}

export const TA_LESSONS: Record<string,{title:string;what:string;steps:string[]}> = {
  project:{ title:'முதல் ப்ராஜெக்டை உருவாக்கு', what:'ப்ராஜெக்ட் என்பது ஒரு ட்ராயிங்குக்கான ஃபோல்டர் மாதிரி. உங்க எல்லா கோடுகளும், போட்டோக்களும், ஷீட்டுகளும் அதுக்குள்ளேயே இருக்கும்.', steps:['பெரிய “+ புதிய ப்ராஜெக்ட்” பட்டனைத் தட்டுங்க.','“என் வீடு” என்பது போல ஒரு பேரை எழுதுங்க.','“உருவாக்கு” என்பதைத் தட்டுங்க. இப்போ நீங்க Draw இல் இருக்கீங்க!'] },
  line:{ title:'ஒரு கோடு, ஒரு பெட்டி, ஒரு வட்டம் வரையுங்க', what:'கோடுகள்தான் எல்லா ட்ராயிங்குக்கும் அடிப்படை.', steps:['Draw க்குப் போங்க.','Line ( / ஐகான்) என்பதைத் தட்டுங்க. ஆரம்பத்துக்கு ஒரு தடவை, முடிவுக்கு ஒரு தடவை தட்டுங்க.','Rectangle என்பதைத் தட்டி ஒரு பெட்டி வரையுங்க.','Circle என்பதைத் தட்டி, நடுவில் தட்டி, விளிம்பை இழுங்க.','அருமை — வீட்டு வடிவத்தை வரைஞ்சுட்டீங்க!'] },
  move:{ title:'பொருட்களை நகர்த்துங்க, தப்பைச் சரி பண்ணுங்க', what:'தப்பு பண்ணினாலும் பரவாயில்லை — எதுவும் தொலையாது. Undo ஒரே தடவையில் மீண்டும் கொண்டு வரும்.', steps:['Select (அம்புக்குறி) என்பதைத் தட்டுங்க.','ஒரு வடிவத்தைத் தட்டி இழுங்க.','மேலே உள்ள Undo என்பதைத் தட்டி மீட்டுங்க. Redo மீண்டும் கொண்டு வரும்.','ஒரு வடிவத்தைத் தட்டி Delete என்பதைத் தட்டுங்க.'] },
  photo:{ title:'கையால் வரைந்ததை போட்டோ எடுத்துக் கோடுகளாக மாத்துங்க', what:'உங்க பேப்பர் ட்ராயிங்கைப் போட்டோ எடுங்க. ARQORA அதை நேராக்கி, இருண்ட கோடுகளைத் திரையில் திருத்தக்கூடிய கோடுகளாக மாத்தும்.', steps:['Trace க்குப் போங்க.','“போட்டோவைத் தேர்ந்தெடு” என்பதைத் தட்டி ஒரு ட்ராயிங் போட்டோவைத் தேர்ந்தெடுங்க (அல்லது “மாதிரி ஸ்கெட்ச்” என்பதைத் தட்டுங்க).','4 மூலைப் புள்ளிகளை பேப்பரின் மூலைகளுக்கு இழுங்க.','Clean என்பதையும், பிறகு “கோடுகளாக மாத்து” என்பதையும் தட்டுங்க.','Draw இல் போய் உங்க போட்டோ கோடுகளாக மாறியதைப் பாருங்க!'] },
  name:{ title:'ஷீட்டில் உங்க பேரை எழுதுங்க', what:'உங்க பள்ளி பேரும் உங்க பேரும் ஒரு சிறிய பெட்டியில் இருக்கும் — அதுதான் title block.', steps:['Academic Profile (🎓) க்குப் போங்க.','உங்க பேரையும் வகுப்பையும் எழுதுங்க.','உங்க பாடத்தைச் சேருங்க (கணக்கு அல்லது ஓவியம் போல).','உங்க பேர் எல்லா ஷீட்டிலும் தானாகவே வரும்.'] },
  print:{ title:'ஷீட்டைச் சரிபார்த்து அச்சிடுங்க', what:'அச்சிடும் முன் ARQORA உங்க ஷீட்டைச் சரிபார்க்கும் — டீச்சர் வீட்டுப்பாடத்தைச் சரிபார்ப்பது போல.', steps:['Sheets க்குப் போங்க.','சரிபார்ப்புப் பட்டியலைப் பாருங்க. சிவப்பு அல்லது மஞ்சள் குறி இருந்தால் சரி பண்ணுங்க.','“Print வழியாக PDF ஏற்றுமதி” என்பதைத் தட்டுங்க.','“PDF ஆகச் சேமி” என்பதையும் 100% அளவையும் தேர்ந்தெடுங்க.','உண்மையான ட்ராயிங் ஷீட்டை உருவாக்கிட்டீங்க!'] },
};
export const TA_GLOSSARY: [string,string][] = [
  ['Layer (அடுக்கு)','ஒன்றின் மேல் ஒன்றாக வைக்கப்பட்ட வெளிப்படையான ஷீட்டுகள் போல. சுவர்களை Walls ஷீட்டிலும், சொற்களை Text ஷீட்டிலும் வரையுங்க.'],
  ['Scale (1:50 என்றால் என்ன?)','சுருக்கும் அளவுகோல். பேப்பரில் 1 செ.மீ. என்றால் நிஜத்தில் 50 செ.மீ. அப்படித்தான் பெரிய கட்டிடங்கள் சிறிய பேப்பரில் அடங்கும்.'],
  ['Title block','ஷீட்டின் மூலையில் உங்க பேர், பள்ளி, ட்ராயிங் தலைப்பு இருக்கும் சிறிய பெட்டி.'],
  ['North arrow (வடக்கு அம்பு)','வடக்கு எந்தப் பக்கம் என்று காட்டும் — சூரியன் எங்கிருந்து வரும் என்று தெரியும்.'],
  ['Undo','ஒரு படி பின்னால் போகும். தப்பு பண்ணிட்டீங்களா? Undo என்பதைத் தட்டுங்க — உங்க வேலை பாதுகாப்பா இருக்கும்.'],
  ['.arch கோப்பு','உங்க ப்ராஜெக்ட் ஒரே கோப்பாகச் சேமிக்கப்படுவது. போன் அல்லது கம்ப்யூட்டரில் திறக்கலாம்.'],
];


export const HI_LESSONS: Record<string,{title:string;what:string;steps:string[]}> = {
  project:{ title:'अपना पहला प्रोजेक्ट बनाएँ', what:'प्रोजेक्ट एक ड्रॉइंग के लिए फोल्डर जैसा है — आपकी सारी रेखाएँ, तस्वीरें और शीट उसी के अंदर रहती हैं।', steps:['बड़ा “+ नया प्रोजेक्ट” बटन दबाएँ।','“मेरा घर” जैसा कोई नाम लिखें।','“बनाएँ” दबाएँ। अब आप Draw में हैं!'] },
  line:{ title:'एक रेखा, एक बॉक्स और एक गोला बनाएँ', what:'रेखाएँ हर ड्रॉइंग की नींव हैं।', steps:['Draw में जाएँ।','Line ( / आइकन) दबाएँ। शुरुआत के लिए एक बार, अंत के लिए एक बार टैप करें।','Rectangle दबाकर एक बॉक्स बनाएँ।','Circle दबाएँ, बीच में टैप करें, किनारा खींचें।','बहुत बढ़िया — आपने घर का आकार बना लिया!'] },
  move:{ title:'चीज़ें हिलाएँ और गलती सुधारें', what:'गलती हो जाए तो कोई बात नहीं — कुछ खोता नहीं है। Undo एक कदम पीछे ले जाता है।', steps:['Select (तीर आइकन) दबाएँ।','किसी आकार को टैप करके खींचें।','ऊपर Undo दबाकर वापस लाएँ। Redo फिर से आगे ले जाता है।','किसी आकार को टैप करके Delete दबाएँ।'] },
  photo:{ title:'हाथ की बनी ड्रॉइंग की तस्वीर से रेखाएँ बनाएँ', what:'अपनी कागज़ की ड्रॉइंग की तस्वीर लें। ARQORA उसे सीधा करती है और गहरी रेखाओं को स्क्रीन पर सुधारने योग्य रेखाओं में बदल देती है।', steps:['Trace में जाएँ।','“फ़ोटो चुनें” दबाकर ड्रॉइंग की तस्वीर चुनें (या “नमूना स्केच” बनाएँ)।','चार कोने वाले बिंदुओं को कागज़ के कोनों तक खींचें।','Clean दबाएँ, फिर “रेखाएँ बनाएँ” दबाएँ।','Draw खोलकर देखें — आपकी तस्वीर रेखाएँ बन गई!'] },
  name:{ title:'शीट पर अपना नाम लिखें', what:'आपके स्कूल का नाम और आपका नाम एक छोटे बॉक्स में जाता है — उसे title block कहते हैं।', steps:['Academic Profile (🎓) में जाएँ।','अपना नाम और कक्षा लिखें।','अपना विषय जोड़ें (जैसे गणित या ड्रॉइंग)।','आपका नाम हर शीट पर अपने आप आएगा।'] },
  print:{ title:'शीट जाँचकर छापें', what:'छापने से पहले ARQORA आपकी शीट जाँचती है — जैसे शिक्षक होमवर्क जाँचते हैं।', steps:['Sheets में जाएँ।','जाँच सूची देखें। लाल या पीले निशान वाली चीज़ें सुधारें।','“Print द्वारा PDF export” दबाएँ।','“PDF में सहेजें” और 100% आकार चुनें।','आपने असली ड्रॉइंग शीट बना ली!'] },
};
export const HI_GLOSSARY: [string,string][] = [
  ['Layer (परत)','एक के ऊपर एक रखी पारदर्शी शीट की तरह। दीवारें Walls शीट पर और शब्द Text शीट पर बनाएँ।'],
  ['Scale (1:50 का मतलब)','सिकुड़ने वाला पैमाना। कागज़ पर 1 सेमी = असल में 50 सेमी। इसीलिए बड़ी इमारतें छोटे कागज़ में समाती हैं।'],
  ['Title block','शीट के कोने में छोटा बॉक्स जिसमें आपका नाम, स्कूल और ड्रॉइंग का शीर्षक होता है।'],
  ['North arrow (उत्तर तीर)','बताता है कि उत्तर किस दिशा में है — ताकि पता चले सूरज कहाँ से आएगा।'],
  ['Undo','एक कदम पीछे ले जाता है। गलती हुई? Undo दबाएँ — आपका काम सुरक्षित है।'],
  ['First-angle / Third-angle','3D आकार को सपाट कागज़ पर फैलाने के दो तरीके। आपका स्कूल कौन-सा इस्तेमाल करता है, शिक्षक बताएँगे।'],
  ['.arch फ़ाइल','आपका प्रोजेक्ट एक फ़ाइल में सहेजा हुआ। इसे फोन या कंप्यूटर पर खोल सकते हैं।'],
];
export const TA_GLOSSARY7: [string,string][] = [
  TA_GLOSSARY[0]!, TA_GLOSSARY[1]!, TA_GLOSSARY[2]!, TA_GLOSSARY[3]!, TA_GLOSSARY[4]!,
  ['First-angle / Third-angle','3D வடிவத்தை தட்டையான பேப்பரில் விரிக்கும் இரண்டு வழிகள். உங்க பள்ளி எதைப் பயன்படுத்துகிறது என்று டீச்சர் சொல்வார்.'],
  TA_GLOSSARY[5]!,
];

const GLOSSARY: [string,string][] = [
  ['Layer', 'Like transparent sheets stacked on top of each other. Draw walls on the Walls sheet, words on the Text sheet.'],
  ['Scale (like 1:50)', 'A shrinking rule. 1 cm on paper = 50 cm in real life. That is how big buildings fit on small paper.'],
  ['Title block', 'The small box at the corner of a sheet with your name, school and drawing title.'],
  ['North arrow', 'Shows which way is North, so we know where the sun comes from.'],
  ['Undo', 'Goes one step back. Made a mistake? Tap Undo — your work is safe.'],
  ['First-angle / Third-angle', 'Two ways to unfold a 3D shape onto flat paper. Your teacher will tell you which one your school uses.'],
  ['.arch file', 'Your project saved as one file. You can open it on a phone or a computer.'],
];

interface Props { project: ArqoraProject | null; visited: Record<string, boolean>; go: (v: string) => void; }
export default function LearnStudio({ project, visited, go }: Props) {
  const [openId, setOpenId] = useState<string>('project');
  const [lang,setLang]=useState<'en'|'ta'|'hi'>(()=>{ try{ const v=localStorage.getItem('arqora:learn-lang')||localStorage.getItem('arqora:ui-lang'); return 'en'; }catch{ return 'en'; } });
  const setLangBoth=(l:'en'|'ta'|'hi')=>{ setLang(l); try{localStorage.setItem('arqora:learn-lang',l); localStorage.setItem('arqora:ui-lang',l);}catch{} };
  const loc=(l:Lesson)=> lang==='ta'&&TA_LESSONS[l.id]!? {...l,...TA_LESSONS[l.id]!}: lang==='hi'&&HI_LESSONS[l.id]!? {...l,...HI_LESSONS[l.id]!}: l;
  const glossFor = (): [string,string][] => lang==='ta'? TA_GLOSSARY7 : lang==='hi'? HI_GLOSSARY : GLOSSARY;
  const { done, doneCount } = lessonProgress(project, visited);
  const pct = Math.round(doneCount / LESSONS.length * 100);
  return <div className="learn-wrap">
    <div className="card learn-hero">
      <h1 style={{ margin: '0 0 6px' }}>Learn ARQORA — step by step</h1>
      <p style={{ margin: 0, opacity: .95 }}>No hard words. Do one small thing at a time. Green ticks appear when you finish — watch them grow!</p>
      <div className="prog" style={{ marginTop: 14, background: 'rgba(255,255,255,.35)' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Learning progress ${pct} percent`}><div style={{ width: `${pct}%`, background: '#fff' }} /></div>
      <button className="btn secondary" style={{marginTop:12}} onClick={()=>window.print()}>🖨 Print / save teacher handout (PDF)</button>
      <button className="btn secondary" style={{marginTop:12,marginLeft:8}} onClick={async()=>{ try{ const QR=await import('qrcode'); const url=location.origin; const qr=await QR.toDataURL(url,{width:720,margin:2}); const html=`<!doctype html><html><head><meta charset="utf-8"><title>ARQORA poster</title><style>body{font-family:system-ui;text-align:center;margin:16mm} h1{font-size:44pt;color:#0f766e;margin:0} .tag{font-size:16pt;color:#334155} img{width:90mm} .steps{font-size:14pt;text-align:left;max-width:150mm;margin:8mm auto;line-height:1.7}</style></head><body><h1>ARQORA</h1><p class="tag">From Hand Sketch to Architectural Reality</p><img src="${qr}" alt="QR code to open ARQORA"/><p><strong>Scan to open:</strong> ${url}</p><div class="steps"><p>1 · Make a project &nbsp; 2 · Draw or trace a photo &nbsp; 3 · Check &amp; print your sheet</p><p>1 · ப்ராஜெக்ட் உருவாக்கு &nbsp; 2 · வரையுங்க / போட்டோவைக் கோடுகளாக மாத்துங்க &nbsp; 3 · சரிபார்த்து அச்சிடுங்க</p><p>1 · प्रोजेक्ट बनाएँ &nbsp; 2 · बनाएँ या फ़ोटो से रेखाएँ बनाएँ &nbsp; 3 · जाँचकर छापें</p></div><p>Works offline after first open · No account · English / தமிழ் / हिन्दी</p></body></html>`; const b=new Blob([html],{type:'text/html'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arqora-class-poster.html'; a.click(); }catch(e:any){ alert('Poster failed: '+(e?.message||e)); } }}>🖨 Class poster with QR (print me)</button>
            <p style={{ margin: '8px 0 0', fontWeight: 700 }} aria-live="polite">{doneCount === LESSONS.length ? 'You finished everything — you are an ARQORA star!' : `${doneCount} of ${LESSONS.length} done (${pct}%). Keep going, one step at a time.`}</p>
    </div>

    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
      {LESSONS.map((rawL, i) => { const l=loc(rawL);
        const open = openId === l.id;
        return <section key={l.id} className={`card learn-card ${done[i]! ? 'done' : ''}`} aria-label={`Lesson ${i + 1}: ${l.title}`}>
          <button type="button" className="row" style={{ width: '100%', background: 'none', border: 'none', textAlign: 'left', minHeight: 56 }} onClick={() => setOpenId(open ? '' : l.id)} aria-expanded={open}>
            <span className="learn-num" aria-hidden>{done[i]! ? '✓' : l.emoji}</span>
            <span style={{ flex: 1 }}><strong style={{ fontSize: '1.08rem' }}>{l.title}</strong><span className="muted small" style={{ display: 'block' }}>{done[i]! ? 'Finished — well done!' : 'Tap to open'}</span></span>
            <span aria-hidden>{open ? '▲' : '▼'}</span>
          </button>
          {open && <div style={{ marginTop: 6 }}>
            <p style={{ fontSize: '1.02rem', lineHeight: 1.6 }}>{l.what}</p>
            <ol style={{ lineHeight: 1.9, fontSize: '1.02rem', paddingLeft: 22 }}>{l.steps.map((s, j) => <li key={j}>{s}</li>)}</ol>
            <button className="btn learn-cta" onClick={() => go(l.ctaView)}>{l.ctaLabel} →</button>
            {done[i]! && <span className="chip ok" style={{ marginLeft: 10 }}>Done ✓</span>}
          </div>}
        </section>;
      })}
    </div>

    <div className="card" style={{ marginTop: 14 }}>
      <h2 style={{ marginTop: 0 }}>Words — explained simply</h2>
      <p className="muted">Tap any word to read what it means. No big dictionary needed.</p>
      <div className="grid2">
        {glossFor().map(([w, d]) => <details key={w} className="gloss"><summary>{w}</summary><p>{d}</p></details>)}
      </div>
    </div>
    <div className="handout-print" aria-hidden="true">
        <h1>ARQORA — Teacher Handout: Learn Step by Step</h1>
        <p>From Hand Sketch to Architectural Reality. Print this page or save as PDF from the print dialog. Off-line, on any device.</p>
        {LESSONS.map((rawL,i)=>{ const l=loc(rawL); return <div key={l.id}><h2>Lesson {i+1}: {l.title}</h2><p>{l.what}</p><ol>{l.steps.map((st,j)=><li key={j}>{st}</li>)}</ol></div>; })}
        <h2>Words explained simply</h2>
        {glossFor().map(([w,d])=><div key={w} className="gloss-item"><strong>{w}:</strong> {d}</div>)}
        <p style={{marginTop:16}}>Teacher tip: switch students to Easy mode (Settings) for bigger buttons. Everything saves on the student's device — export .arch files for backup.</p>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>Tip for teachers &amp; parents: switch to <strong>Easy mode</strong> in Settings — buttons get bigger and hard tools hide away. Everything still saves on the device, even without internet.</p>
  </div>;
}
