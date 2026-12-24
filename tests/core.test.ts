import { describe, it, expect } from 'vitest';
import { polygonArea, douglasPeucker, perimeter, homography, applyH, offsetPolyline } from '../src/core/geometry/utils';
import { sauvola, thin, skeletonToPolylines } from '../src/core/geometry/imageTrace';
import { validateBoxes } from '../src/core/geometry/ortho';
import { stairCalc, fsiCalc, solarPos } from '../src/studios/utilities/UtilitiesStudio';
import { parseSvg, shapesToSvg } from '../src/core/geometry/svg';
import { makeShape } from '../src/core/model/types';

describe('geometry',()=>{
  it('polygon area',()=>{ expect(polygonArea([{x:0,y:0},{x:10,y:0},{x:10,y:10},{x:0,y:10}])).toBe(100); });
  it('perimeter',()=>{ expect(perimeter([{x:0,y:0},{x:3,y:4}])).toBe(5); });
  it('simplify keeps endpoints',()=>{ const out=douglasPeucker([{x:0,y:0},{x:5,y:0.1},{x:10,y:0}],2); expect(out.length).toBe(2); });
  it('homography identity-ish',()=>{ const h=homography([{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}],[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}]); expect(h).not.toBeNull(); const p=applyH(h!,{x:50,y:50}); expect(Math.abs(p.x-50)).toBeLessThan(1); });
  it('offset shifts',()=>{ const o=offsetPolyline([{x:0,y:0},{x:100,y:0}],10); expect(o[0].y).toBe(10); });
});
describe('image trace',()=>{
  it('sauvola produces binary',()=>{ const g=new Uint8ClampedArray(100).fill(200); g[50]=10; const o=sauvola(g,10,10); expect(o[50]).toBe(0); expect(o[0]).toBe(255); });
  it('thin a block to skeleton',()=>{ const w=20,h=20; const b=new Uint8ClampedArray(w*h).fill(255); for(let y=8;y<12;y++) for(let x=2;x<18;x++) b[y*w+x]=0; const s=thin(b,w,h); const lines=skeletonToPolylines(s,w,h,p=>p,1); expect(lines.length).toBeGreaterThan(0); });
});
describe('ortho',()=>{
  it('height mismatch detected',()=>{ const iss=validateBoxes([{id:'1',name:'A',x:0,y:0,z:0,w:1000,d:1000,h:3000}],{frontH:3000,sideH:2850}); expect(iss.some(i=>i.message.includes('Height mismatch'))).toBe(true); });
  it('overlap flagged',()=>{ const iss=validateBoxes([{id:'1',name:'A',x:0,y:0,z:0,w:1000,d:1000,h:1000},{id:'2',name:'B',x:500,y:0,z:0,w:1000,d:1000,h:1000}]); expect(iss.length).toBeGreaterThan(0); });
});
describe('utilities',()=>{
  it('stair 2R+T',()=>{ expect(stairCalc(150,280,3000).going).toBe(580); });
  it('fsi',()=>{ expect(fsiCalc(1000,2400,1).far).toBeCloseTo(2.4); });
  it('solar noon ~ south/north plausible',()=>{ const s=solarPos(13.08,172,12); expect(s.altitude).toBeGreaterThan(40); });
});
describe('svg',()=>{
  it('roundtrip shape',()=>{ const svg=shapesToSvg([makeShape({kind:'line',points:[{x:0,y:0},{x:100,y:0}]})],500,500); expect(svg).toContain('<line'); const parsed=parseSvg(svg); expect(parsed.paths.length).toBe(1); });
  it('parse strips scripts',()=>{ const parsed=parseSvg('<svg><script>alert(1)</script><polyline points="0,0 10,10"/></svg>'); expect(parsed.paths.length).toBe(1); });
});

import { lessonProgress, LESSONS } from '../src/studios/learn/LearnStudio';
import { getPerfSettings } from '../src/core/perf';
import { newProject } from '../src/core/model/types';
describe('kid learn progress',()=>{
  it('starts at zero with no project',()=>{ expect(lessonProgress(null,{}).doneCount).toBe(0); expect(LESSONS.length).toBe(6); });
  it('ticks lessons as shapes appear',()=>{
    const p=newProject('Test');
    p.shapes=[makeShape({kind:'line',points:[{x:0,y:0},{x:10,y:0}]}), makeShape({kind:'rect',points:[{x:0,y:0},{x:10,y:10}]}), makeShape({kind:'circle',points:[{x:0,y:0},{x:5,y:0}]})];
    const r=lessonProgress(p,{sheets:true}); expect(r.done[0]).toBe(true); expect(r.done[1]).toBe(true); expect(r.done[5]).toBe(true);
  });
  it('perf settings always give sane caps',()=>{ const s=getPerfSettings(); expect(s.maxImageDim).toBeGreaterThan(0); expect(s.undoLimit).toBeGreaterThan(0); expect(s.traceMaxShapes).toBeGreaterThan(0); });
});

import { projectedEdges, bottomViews, rearViews, rightViews } from '../src/core/geometry/ortho';
describe('hidden lines + booleans primitives',()=>{
  it('edge behind a nearer box is hidden in front view',()=>{
    const boxes=[{id:'near',name:'Near',x:0,y:0,z:0,w:2000,d:1000,h:2000},{id:'far',name:'Far',x:0,y:3000,z:0,w:2000,d:1000,h:2000}];
    const edges=projectedEdges(boxes as any,'front');
    const farEdges=edges.filter(e=>e.boxId==='far');
    expect(farEdges.length).toBe(12);
    expect(farEdges.some(e=>e.hidden)).toBe(true); // directly behind near box
  });
  it('no occlusion when side by side',()=>{
    const boxes=[{id:'a',name:'A',x:0,y:0,z:0,w:1000,d:1000,h:1000},{id:'b',name:'B',x:3000,y:0,z:0,w:1000,d:1000,h:1000}];
    expect(projectedEdges(boxes as any,'front').every(e=>!e.hidden)).toBe(true);
  });
});

import { trimPath, extendPath } from '../src/core/geometry/utils';
describe('trim/extend + wasm fallback equivalence',()=>{
  it('trims tail at crossing',()=>{
    const cut=trimPath([{x:0,y:0},{x:100,y:0},{x:200,y:0}], [[{x:150,y:-10},{x:150,y:10}]]);
    expect(cut).not.toBeNull(); expect(cut![cut!.length-1].x).toBeCloseTo(150); expect(cut!.length).toBe(3);
  });
  it('no crossing -> null (no change)',()=>{ expect(trimPath([{x:0,y:0},{x:10,y:0}],[[{x:50,y:0},{x:60,y:0}]])).toBeNull(); });
  it('extends to meet a line',()=>{
    const ext=extendPath([{x:0,y:0},{x:100,y:0}], [[{x:150,y:-10},{x:150,y:10}]]);
    expect(ext).not.toBeNull(); expect(ext![ext!.length-1].x).toBeCloseTo(150);
  });
  it('extend away from target -> null',()=>{ expect(extendPath([{x:0,y:0},{x:-100,y:0}], [[{x:150,y:-10},{x:150,y:10}]])).toBeNull(); });
});

import { sectionRects } from '../src/core/geometry/ortho';
describe('sections',()=>{
  it('cuts only boxes spanning the plane',()=>{
    const boxes=[{id:'1',name:'A',x:0,y:0,z:0,w:3000,d:2000,h:3000},{id:'2',name:'B',x:5000,y:0,z:0,w:1000,d:1000,h:1000}];
    expect(sectionRects(boxes as any,1500).map(r=>r.name)).toEqual(['A']);
    expect(sectionRects(boxes as any,5500).map(r=>r.name)).toEqual(['B']);
    expect(sectionRects(boxes as any,4000)).toEqual([]);
    const r=sectionRects(boxes as any,1500)[0]; expect(r.d).toBe(2000); expect(r.h).toBe(3000);
  });
});

import { planSectionRects, planBBox } from '../src/core/geometry/ortho';
import { makeShape as mk2 } from '../src/core/model/types';
describe('plan section',()=>{
  const layers=[{id:'walls',name:'Walls',visible:true,locked:false,color:'#000',strokeWidthMm:0.5},{id:'doors',name:'Doors',visible:true,locked:false,color:'#000',strokeWidthMm:0.35}];
  it('rect wall cut at assumed height',()=>{
    const shapes=[mk2({kind:'rect',layerId:'walls',name:'Room',points:[{x:0,y:0},{x:4000,y:3000}]})];
    const r=planSectionRects(shapes,layers as any,2000,3000);
    expect(r.length).toBe(1); expect(r[0].y).toBe(0); expect(r[0].w).toBe(3000); expect(r[0].h).toBe(3000); expect(r[0].isWall).toBe(true);
  });
  it('misses when cut outside',()=>{ const shapes=[mk2({kind:'rect',layerId:'walls',name:'Room',points:[{x:0,y:0},{x:1000,y:1000}]})]; expect(planSectionRects(shapes,layers as any,5000,3000)).toEqual([]); });
  it('polygon even-odd intervals',()=>{
    const shapes=[mk2({kind:'polygon',layerId:'doors',name:'Poly',points:[{x:0,y:0},{x:4000,y:0},{x:4000,y:2000},{x:0,y:2000}]} )];
    const r=planSectionRects(shapes,layers as any,2000,3000); expect(r.length).toBe(1); expect(r[0].w).toBe(2000); expect(r[0].h).toBe(1500);
  });
  it('bbox spans shapes',()=>{ expect(planBBox([mk2({points:[{x:5,y:7},{x:50,y:70}]})]).x2).toBe(50); });
});

import { findHatchTarget } from '../src/core/geometry/utils';
import { elevationItems } from '../src/core/geometry/ortho';
describe('flood hatch + elevation heights',()=>{
  const layers=[{id:'walls',name:'Walls',visible:true,locked:false,color:'#000',strokeWidthMm:0.5},{id:'windows',name:'Windows',visible:true,locked:false,color:'#000',strokeWidthMm:0.35}];
  it('flood pick finds topmost closed shape only',()=>{
    const shapes=[mk2({kind:'rect',layerId:'walls',name:'Outer',points:[{x:0,y:0},{x:1000,y:1000}]}), mk2({kind:'rect',layerId:'walls',name:'Inner',points:[{x:200,y:200},{x:400,y:400}]}), mk2({kind:'line',layerId:'walls',name:'Line',points:[{x:0,y:0},{x:1000,y:1000}]})];
    expect(findHatchTarget(shapes as any,{x:300,y:300})?.name).toBe('Inner');
    expect(findHatchTarget(shapes as any,{x:900,y:900})?.name).toBe('Outer');
    expect(findHatchTarget(shapes as any,{x:5000,y:5000})).toBeNull();
  });
  it('explicit height overrides layer assumption',()=>{
    const shapes=[mk2({kind:'rect',layerId:'windows',name:'Window',heightMm:1200,points:[{x:0,y:0},{x:1500,y:100}]}), mk2({kind:'rect',layerId:'windows',name:'Vent',points:[{x:0,y:500},{x:1000,y:600}]})];
    const items=elevationItems(shapes as any,layers as any,3000);
    const win=items.find(i=>i.name==='Window')!, vent=items.find(i=>i.name==='Vent')!;
    expect(win.h).toBe(1200); expect(win.explicit).toBe(true);
    expect(vent.h).toBe(1800); expect(vent.explicit).toBe(false);
    expect(items[0].name).toBe('Vent'); // far (larger Y) first
  });
});

import { sanitizeId, opfsAvailable } from '../src/core/storage/opfs';
describe('OPFS storage backend',()=>{
  it('accepts normal ids, rejects traversal',()=>{
    expect(sanitizeId('abc123_-X')).toBe('abc123_-X');
    expect(sanitizeId('../evil')).toBeNull(); expect(sanitizeId('a/b')).toBeNull(); expect(sanitizeId('')).toBeNull();
  });
  it('reports availability boolean without crashing (jsdom: false)',()=>{ expect(typeof opfsAvailable()).toBe('boolean'); });
});

import { joinPaths, splitPath } from '../src/core/geometry/utils';
import { TA_LESSONS, LESSONS as LEARN_LESSONS } from '../src/studios/learn/LearnStudio';
describe('join/split + tamil lessons',()=>{
  it('joins closest endpoints and orients B',()=>{
    const m=joinPaths([{x:0,y:0},{x:100,y:0}],[{x:120,y:0},{x:200,y:0}]);
    expect(m).not.toBeNull(); expect(m![0].x).toBe(0); expect(m![m!.length-1].x).toBe(200);
    const m2=joinPaths([{x:0,y:0},{x:100,y:0}],[{x:200,y:0},{x:120,y:0}]); // B reversed
    expect(m2![m2!.length-1].x).toBe(200);
  });
  it('splits at middle sharing the point',()=>{
    const pts=[{x:0,y:0},{x:10,y:0},{x:20,y:0},{x:30,y:0},{x:40,y:0}];
    const [a,b]=splitPath(pts)!; expect(a[a.length-1]).toEqual(b[0]); expect(a.length+b.length).toBe(pts.length+1);
  });
  it('every lesson has a Tamil translation with same step count',()=>{
    for(const l of LEARN_LESSONS){ const t=TA_LESSONS[l.id]; expect(t, l.id).toBeTruthy(); expect(t.steps.length).toBe(l.steps.length); expect(t.title.length).toBeGreaterThan(3); }
  });
});

import { buildDemoProject } from '../src/core/demo';
describe('demo project + symbol',()=>{
  it('demo house has plan shapes, labels, north arrow, 2 sheets',()=>{
    const p=buildDemoProject();
    expect(p.shapes.length).toBeGreaterThan(12);
    expect(p.shapes.some(s=>s.name.includes('North'))).toBe(true);
    expect(p.shapes.some(s=>s.kind==='text'&&s.text==='LIVING')).toBe(true);
    expect(p.pages.length).toBe(2);
    expect(p.student.fullName).toContain('Demo');
  });
});

import { sheetShapes } from '../src/studios/sheets/SheetsStudio';
import { cloneShapesWithOffset } from '../src/core/geometry/utils';
import { HI_LESSONS, HI_GLOSSARY, TA_GLOSSARY7 } from '../src/studios/learn/LearnStudio';
describe('sheet filter / clone / hindi',()=>{
  it('sheetShapes respects per-sheet shapeIds',()=>{
    const p=newProject('T'); const a=mk2({name:'A',points:[{x:0,y:0},{x:1,y:1}]}); const b=mk2({name:'B',points:[{x:0,y:0},{x:1,y:1}]});
    p.shapes=[a,b]; (p.pages[0] as any).shapeIds=[b.id];
    expect(sheetShapes(p,p.pages[0].id).map(s=>s.name)).toEqual(['B']);
    (p.pages[0] as any).shapeIds=[];
    expect(sheetShapes(p,p.pages[0].id).length).toBe(2);
  });
  it('clone offsets with fresh ids, originals untouched',()=>{
    const src=[mk2({name:'X',points:[{x:10,y:10},{x:20,y:10}]})];
    const out=cloneShapesWithOffset(src as any,100,50,()=>'newid');
    expect(out[0].id).toBe('newid'); expect(out[0].points[0]).toEqual({x:110,y:60}); expect(src[0].points[0].x).toBe(10);
  });
  it('hindi lessons complete + glossaries aligned (7)',()=>{
    for(const l of LEARN_LESSONS){ const t=HI_LESSONS[l.id]; expect(t,l.id).toBeTruthy(); expect(t.steps.length).toBe(l.steps.length); }
    expect(HI_GLOSSARY.length).toBe(7); expect(TA_GLOSSARY7.length).toBe(7);
  });
});

import { parseDxf } from '../src/core/geometry/dxf';
import { analyzeGray } from '../src/core/geometry/imageTrace';
describe('DXF import',()=>{
  const dxf = [
    '0','SECTION','2','HEADER','9','$INSUNITS','70','4','0','ENDSEC',
    '0','SECTION','2','ENTITIES',
    '0','LINE','8','Walls','10','0.0','20','0.0','11','3000.0','21','0.0',
    '0','LWPOLYLINE','70','1','10','0.0','20','1000.0','10','2000.0','20','1000.0','10','2000.0','20','3000.0',
    '0','CIRCLE','10','5000.0','20','5000.0','40','250.0',
    '0','TEXT','10','100.0','20','200.0','1','Living Room',
    '0','ENDSEC','0','EOF'
  ].join('\n');
  it('parses line/polyline/circle/text with Y flip',()=>{
    const r=parseDxf(dxf);
    expect(r.insunits).toBe(4); expect(r.scaleToMm).toBe(1);
    expect(r.shapes.map(s=>s.kind)).toEqual(['line','polygon','circle','text']);
    expect(r.shapes[0].points[1].x).toBe(3000);
    expect(r.shapes[1].points[0].y).toBe(-1000); // flipped
    expect(r.shapes[2].points[1].x).toBe(250);
    expect(r.shapes[3].text).toBe('Living Room');
  });
  it('inch units scale x25.4',()=>{
    const inch = dxf.replace("'70','4'","'70','1'").replace("$INSUNITS","$INSUNITS");
    const txt = dxf.split('\n').join('\n').replace(/^4$/m,'1');
    expect(parseDxf(txt).scaleToMm).toBe(25.4);
  });
});
describe('photo quality',()=>{
  it('sharp checkerboard scores high, flat blur scores low',()=>{
    const w=32,h=32, sharp=new Uint8ClampedArray(w*h), flat=new Uint8ClampedArray(w*h).fill(128);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++) sharp[y*w+x]=80+((x*37+y*91)%120); // fine grain texture (central differences cancel on perfect checkerboards)
    expect(analyzeGray(sharp,w,h).score).toBeGreaterThan(70);
    expect(analyzeGray(flat,w,h).score).toBeLessThan(70);
    expect(analyzeGray(flat,w,h).hints.join(' ')).toMatch(/blurry|soft/i);
  });
  it('glare detected',()=>{
    const g=new Uint8ClampedArray(32*32).fill(255); g.fill(100,0,800);
    expect(analyzeGray(g,32,32).glarePct).toBeGreaterThan(5);
  });
});
describe('sill heights',()=>{
  it('window sill offsets elevation',()=>{
    const layers=[{id:'windows',name:'Windows',visible:true,locked:false,color:'#000',strokeWidthMm:0.35}];
    const shapes=[mk2({kind:'rect',layerId:'windows',name:'Win',heightMm:1200,sillMm:900,points:[{x:0,y:0},{x:1500,y:100}]})];
    const it=elevationItems(shapes as any,layers as any,3000)[0];
    expect(it.sill).toBe(900); expect(it.h).toBe(1200);
  });
});

import { translate, LANGS } from '../src/core/i18n';
describe('UI i18n completeness',()=>{
  it('every key used exists in en/ta/hi',()=>{
    const keys=['nav.home','nav.projects','nav.learn','nav.trace','nav.draw','nav.ortho','nav.sheets','nav.campus','nav.review','nav.utilities','nav.settings','common.save','home.heroTitle','projects.title','settings.language','trace.s3','tool.rect','draw.layers','ortho.front','sheets.exportPdf','campus.student','review.title','utilities.title'];
    for(const l of LANGS) for(const k of keys){ const v=translate(l.id,k); expect(v,k+' '+l.id).not.toBe(k); expect(v.length).toBeGreaterThan(1); }
    // spot-check distinct translations
    expect(translate('ta','nav.home')).toBe('முகப்பு');
    expect(translate('hi','nav.sheets')).toBe('शीट');
    expect(translate('en','missing.key.zzz')).toBe('missing.key.zzz');
  });
});

import { parseDxf as parseDxf2 } from '../src/core/geometry/dxf';
import { customStandards, saveCustomStandards, getAllStandards, STANDARDS as PRESETS } from '../src/standards/profiles';
describe('remaining-feature helpers',()=>{
  it('dxf with only header -> no shapes, no crash',()=>{ const r=parseDxf2('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n'); expect(r.shapes).toEqual([]); });
  it('custom standards round-trip through storage',()=>{
    if (typeof localStorage === 'undefined') { expect(getAllStandards().length).toBeGreaterThanOrEqual(PRESETS.length); return; }
    saveCustomStandards([]);
    const copy={...PRESETS[0],id:'custom-test',name:'My copy'};
    saveCustomStandards([copy as any]);
    expect(customStandards().length).toBe(1);
    expect(getAllStandards().some(s=>s.id==='custom-test')).toBe(true);
    saveCustomStandards([]);
  });
  it('bottom/rear views exist',()=>{
    const boxes=[{id:'1',name:'A',x:0,y:0,z:0,w:2000,d:1000,h:3000}];
    expect(bottomViews(boxes as any)[0].h).toBe(1000);
    expect(rearViews(boxes as any)[0].y).toBe(-3000);
    expect(projectedEdges(boxes as any,'rear').length).toBe(12);
    expect(projectedEdges(boxes as any,'bottom').length).toBe(12);
  });
});

import { deriveSkills, projectThumbnail } from '../src/studios/portfolio/PortfolioStudio';
import { computeRubric, DEFAULT_RUBRIC } from '../src/studios/review/ReviewStudio';
describe('jury rubric + portfolio',()=>{
  it('rubric totals and grades',()=>{
    expect(computeRubric(DEFAULT_RUBRIC).maxTotal).toBe(100);
    const r=computeRubric([{name:'A',max:20,score:18},{name:'B',max:20,score:10}]);
    expect(r).toMatchObject({total:28,maxTotal:40,percent:70,grade:'B (Good)'});
    const clamped=computeRubric([{name:'A',max:10,score:99}]); expect(clamped.total).toBe(10);
  });
  it('skills derived from contents only',()=>{
    const p=newProject('X'); p.orthoBoxes=[]; expect(deriveSkills(p)).toEqual([]);
    p.shapes=[mk2({kind:'dimension',name:'D',points:[{x:0,y:0},{x:1,y:1}]})]; p.orthoBoxes=[{id:'1',name:'B',x:0,y:0,z:0,w:1,d:1,h:1}];
    const sk=deriveSkills(p); expect(sk).toContain('Dimensioning'); expect(sk).toContain('Orthographic projection');
  });
  it('empty project thumbnail is a placeholder svg',()=>{
    expect(projectThumbnail(newProject('E'))).toContain('No drawings yet');
  });
});

import { snapPoint } from '../src/core/geometry/utils';
describe('perpendicular + tangent snap, right view',()=>{
  it('perpendicular foot-of-perpendicular snap',()=>{
    const shapes=[mk2({kind:'line',name:'L',points:[{x:0,y:0},{x:1000,y:0}]})];
    const r=snapPoint({x:500,y:30},shapes as any,{grid:0,endpoint:false,midpoint:false,center:false,intersection:false,perpendicular:true});
    expect(r.kind).toBe('perpendicular'); expect(r.p).toEqual({x:500,y:0});
  });
  it('tangent point on circle',()=>{
    const shapes=[mk2({kind:'circle',name:'C',points:[{x:0,y:0},{x:100,y:0}]})];
    const r=snapPoint({x:200,y:100},shapes as any,{grid:0,endpoint:false,midpoint:false,center:false,intersection:false,tangent:true});
    expect(r.kind).toBe('tangent'); expect(Math.hypot(r.p.x,r.p.y)).toBeCloseTo(100,0);
  });
  it('right-side projected edges = 12',()=>{
    const boxes=[{id:'1',name:'A',x:0,y:0,z:0,w:2000,d:1000,h:3000}];
    expect(projectedEdges(boxes as any,'right').length).toBe(12);
    expect(rightViews(boxes as any)[0].w).toBe(1000);
  });
});

import { detectPlatform, installSteps } from '../src/core/install';
describe('install helpers + native PWA',()=>{
  it('detects android/ios/desktop',()=>{
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 13; Pixel)')).toBe('android');
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('ios');
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64)')).toBe('desktop');
    expect(installSteps('ios').join(' ')).toMatch(/Add to Home Screen/);
    expect(installSteps('android').join(' ')).toMatch(/Install app/);
  });
});

import { findOverlapOffset } from '../src/core/geometry/imageTrace';
import { trueScaleViewBox, parseScaleDen } from '../src/studios/sheets/SheetsStudio';
import { mergePdfBuffers } from '../src/studios/utilities/UtilitiesStudio';
describe('scanner stitch + true scale + pdf merge (replacement features)',()=>{
  it('finds overlap between shifted halves',()=>{
    // master 100x40 pattern; A = left 70 cols, B = right 70 cols (overlap 40)
    const MW=100,MH=40, master=new Float32Array(MW*MH);
    for(let y=0;y<MH;y++)for(let x=0;x<MW;x++) master[y*MW+x]=(x*37+y*91)%251;
    const AW=70,BW=70, a=new Float32Array(AW*MH), b=new Float32Array(BW*MH);
    for(let y=0;y<MH;y++){ for(let x=0;x<AW;x++) a[y*AW+x]=master[y*MW+x]; for(let x=0;x<BW;x++) b[y*BW+x]=master[y*MW+30+x]; }
    const r=findOverlapOffset(a,AW,MH,b,BW,MH,'h');
    expect(r.overlap).toBeGreaterThanOrEqual(38); expect(r.overlap).toBeLessThanOrEqual(42); expect(r.error).toBeLessThan(2);
  });
  it('true scale viewBox maps paper mm at 1:50',()=>{
    expect(parseScaleDen('1:50')).toBe(50); expect(parseScaleDen('NTS')).toBe(50);
    const vb=trueScaleViewBox({x1:0,y1:0,x2:9000,y2:6000},420,297,50).split(' ').map(Number);
    expect(vb[2]).toBe(420*50); expect(vb[3]).toBe(297*50);
  });
  it('merges two PDFs into one with summed pages', async()=>{
    const { PDFDocument } = await import('pdf-lib');
    const d1=await PDFDocument.create(); d1.addPage([200,200]); const d2=await PDFDocument.create(); d2.addPage([200,200]); d2.addPage([200,200]);
    const out=await mergePdfBuffers([await d1.save(), await d2.save()]);
    expect(out.pages).toBe(3); expect(out.bytes.length).toBeGreaterThan(500);
  });
});


import { filletPath, alignDeltas } from '../src/core/geometry/utils';
describe('fillet + align (CAD tools)',()=>{
  it('fillets a right-angle corner at R100',()=>{
    const out=filletPath([{x:0,y:0},{x:1000,y:0},{x:1000,y:1000}],100,false);
    expect(out.length).toBeGreaterThan(3);
    expect(out[1]).toEqual({x:900,y:0});
    const mid=out.find(p=>Math.abs(p.x-975)<1&&Math.abs(p.y-25)<1); // quadratic bezier midpoint .25A+.5C+.25B
    expect(mid).toBeTruthy();
    expect(out[out.length-1]).toEqual({x:1000,y:1000});
  });
  it('align deltas: left/center/right/top/bottom',()=>{
    const boxes=[{x1:0,y1:0,x2:100,y2:100},{x1:200,y1:50,x2:400,y2:150}];
    expect(alignDeltas(boxes,'left')[1].dx).toBe(-200);
    expect(alignDeltas(boxes,'centerX')[1].dx).toBe((0+400)/2-300);
    expect(alignDeltas(boxes,'bottom')[0].dy).toBe(50);
  });
});

import { chaikin, joinPathsAt, shapesInMarquee } from '../src/core/geometry/utils';
describe('pencil smoothing + join-at-endpoints + marquee',()=>{
  it('chaikin preserves endpoints and adds points',()=>{
    const out=chaikin([{x:0,y:0},{x:100,y:0},{x:100,y:100}],2);
    expect(out[0]).toEqual({x:0,y:0}); expect(out[out.length-1]).toEqual({x:100,y:100}); expect(out.length).toBeGreaterThan(5);
  });
  it('joinAtEndpoints orients chosen ends together',()=>{
    const a=[{x:0,y:0},{x:100,y:0}]; const b=[{x:300,y:0},{x:200,y:0}];
    // join a.end (100,0) to b.end (200,0): B reversed so 200 first
    const m=joinPathsAt(a,'end',b,'end');
    expect(m).toEqual([{x:0,y:0},{x:100,y:0},{x:200,y:0},{x:300,y:0}]);
    const m2=joinPathsAt(a,'start',b,'start');
    expect(m2![0]).toEqual({x:100,y:0}); // A reversed
  });
  it('marquee selects intersecting shapes only',()=>{
    const shapes=[{points:[{x:0,y:0},{x:100,y:100}]},{points:[{x:900,y:900},{x:1000,y:1000}]}];
    expect(shapesInMarquee(shapes,{x1:-50,y1:-50,x2:200,y2:200}).length).toBe(1);
    expect(shapesInMarquee(shapes,{x1:2000,y1:2000,x2:3000,y2:3000}).length).toBe(0);
  });
});

import { buildProjectSvg, buildPrintHtml } from '../src/core/storage/arch';
describe('export formats (.arch + PDF + PNG)',()=>{
  it('buildProjectSvg wraps shapes with bbox viewBox',()=>{
    const p=newProject('Exp'); p.shapes=[mk2({kind:'line',name:'L',points:[{x:100,y:100},{x:3100,y:100}]})] as any;
    const svg=buildProjectSvg(p,2000);
    expect(svg).toContain('<svg'); expect(svg).toContain('viewBox="'); expect(svg).toContain('<line');
  });
  it('empty project svg has placeholder, print html lists sheets',()=>{
    expect(buildProjectSvg(newProject('E2'))).toContain('No drawings yet');
    const p=newProject('Sheets'); const html=buildPrintHtml(p);
    expect(html).toContain('page-break-after'); expect(html).toContain(p.name);
  });
});

import { wrapText, gradientDef } from '../src/core/geometry/svg';
import { snapToGuides } from '../src/studios/sheets/SheetsStudio';
describe('adobe-grade helpers (wrap/gradient/guides)',()=>{
  it('wraps words respecting box width',()=>{
    const lines=wrapText('one two three four five', 7);
    expect(lines.every(l=>l.length<=7)).toBe(true); expect(lines.join(' ')).toContain('five');
    expect(wrapText('a\nb',10)).toEqual(['a','b']);
  });
  it('gradient def only for gradient fills',()=>{
    expect(gradientDef(mk2({kind:'rect',fill:'gradient',gradFrom:'#111111',gradTo:'#ffffff'}) as any)).toContain('linearGradient');
    expect(gradientDef(mk2({kind:'rect',fill:'#fff'}) as any)).toBe('');
  });
  it('snapToGuides snaps within tolerance only',()=>{
    expect(snapToGuides(103,[100,200],6)).toEqual({value:100,guide:100});
    expect(snapToGuides(150,[100,200],6)).toEqual({value:150});
  });
});

import { shapesToDxf } from '../src/core/geometry/dxfExport';
describe('DXF export (AutoCAD bridge)',()=>{
  it('exports entities with Y flipped and mm units',()=>{
    const shapes=[
      mk2({kind:'line',layerId:'walls',name:'L',points:[{x:0,y:0},{x:3000,y:0}]}),
      mk2({kind:'rect',layerId:'walls',name:'R',points:[{x:0,y:0},{x:2000,y:1500}]}),
      mk2({kind:'circle',layerId:'walls',name:'C',points:[{x:5000,y:5000},{x:250,y:0}]}),
      mk2({kind:'text',layerId:'text',name:'T',points:[{x:100,y:200},{x:200,y:200}],text:'Living'}),
    ] as any[];
    const dxf=shapesToDxf(shapes);
    expect(dxf).toContain('ENTITIES'); expect(dxf).toContain('$INSUNITS');
    expect(dxf).toContain('LINE'); expect(dxf).toContain('LWPOLYLINE'); expect(dxf).toContain('CIRCLE'); expect(dxf).toContain('TEXT'); expect(dxf).toContain('Living');
    // round-trip through our own importer: Y-flip twice returns original Y signs
    const back=parseDxf2(dxf);
    expect(back.shapes.length).toBeGreaterThanOrEqual(3);
    const line=back.shapes.find(s=>s.kind==='line'); expect(line?.points[1].x).toBe(3000);
  });
  it('arc angles normalised 0..360 in DXF Y-up',()=>{
    const shapes=[mk2({kind:'arc',layerId:'walls',name:'A',points:[{x:0,y:0},{x:100,y:0},{x:100,y:0},{x:0,y:-100}]})] as any[];
    const dxf=shapesToDxf(shapes);
    expect(dxf).toContain('ARC');
    const m=dxf.match(/50\n([-\d.]+)/); expect(m).toBeTruthy(); const a=parseFloat(m![1]); expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(360);
  });
});

import { encodePreset, decodePreset, applyPresetToProject } from '../src/core/preset';
import { computeFit } from '../src/studios/utilities/UtilitiesStudio';
import { tracedRoomDims } from '../src/studios/trace/TraceStudio';
describe('class preset + fit simulator + site measure',()=>{
  it('preset round-trips unicode + applies to project',()=>{
    const p={college:'St. Mary’s College — Trichy',department:'Architecture',subjectCode:'AR-301',rollNo:'21ARC045',sheetNo:'3',projection:'third' as const,scale:'1:100',sheetSize:'A2',orientation:'landscape' as const,marginMm:15};
    const enc=encodePreset(p); const dec=decodePreset(enc); expect(dec).toEqual(p);
    const proj=applyPresetToProject(newProject('T'), dec!);
    expect(proj.projection).toBe('third'); expect(proj.scale).toBe('1:100'); expect(proj.student.rollNo).toBe('21ARC045');
    const pg=proj.pages[0]; expect(pg.size).toBe('A2'); expect(pg.widthMm).toBe(594); expect(pg.marginMm).toBe(15);
    expect(proj.subjects[0]?.subjectCode).toBe('AR-301'); expect(proj.subjects[0]?.sheetNumber).toBe('3');
  });
  it('bad preset string decodes null',()=>{ expect(decodePreset('!!!notbase64!!!')).toBeNull(); });
  it('fit: 15x10m 3 views on A1 landscape best is 1:50',()=>{
    const rows=computeFit(15,10,3,821,539,10);
    const r50=rows.find(r=>r.den===50)!; expect(r50.fits).toBe(true); expect(r50.viewWmm).toBe(300);
    const r20=rows.find(r=>r.den===20)!; expect(r20.fits).toBe(false); // 750mm per view x2 cols overflows
  });
  it('traced rooms: longest wall + area at factor x50',()=>{
    const shapes=[{kind:'rect',name:'Room',points:[{x:0,y:0},{x:60,y:40}]}];
    const [r]=tracedRoomDims(shapes as any,50);
    expect(r.longestM).toBeCloseTo(3,5); expect(r.areaM2).toBeCloseTo(6,5);
  });
});

import { computeCompliance, effectiveRuleset, withEdits, STATE_PRESETS, auditHash } from '../src/core/rulesets';
describe('pan-india rules engine',()=>{
  it('preset list covers TN MH DL KA KL + blank custom',()=>{
    const ids=STATE_PRESETS.map(r=>r.id); expect(ids).toEqual(expect.arrayContaining(['tn','mh','dl','ka','kl','custom-blank']));
  });
  it('FSI 480/300 = 1.60 with PASS vs TN max 1.5? -> FAIL by .10 honest math',()=>{
    const tn=STATE_PRESETS[0]; const c=computeCompliance(20,15,480,tn);
    expect(c.plotAreaM2).toBe(300); expect(c.achievedFSI).toBeCloseTo(1.6);
    expect(c.fsiStatus).toContain('FAIL');
  });
  it('setbacks shrink buildable footprint',()=>{
    const tn=STATE_PRESETS[0]; const c=computeCompliance(20,15,300,tn);
    expect(c.buildableW).toBeCloseTo(18); // 20 - 2*1.0 side
    expect(c.buildableD).toBeCloseTo(12.5); // 15 -1.5 -1.0
  });
  it('tier fallback: blank custom inherits NBC riser/tread/ramp',()=>{
    const blank=STATE_PRESETS.find(r=>r.id==='custom-blank')!; const e=effectiveRuleset(blank);
    expect(e.riserMaxMm).toBe(190); expect(e.treadMinMm).toBe(250); expect(e.rampDenominator).toBe(12); expect(e.maxFSI).toBeNull();
  });
  it('edits mark custom and hash changes with values',()=>{
    const edited=withEdits(STATE_PRESETS[0],{maxFSI:2.0});
    expect(edited.customEdited).toBe(true); expect(edited.tier).toBe(3);
    expect(auditHash({f:1.6})).not.toBe(auditHash({f:1.5}));
    expect(auditHash({f:1.6})).toBe(auditHash({f:1.6}));
  });
});

import { buildSample, SAMPLES } from '../src/core/demo';
describe('home samples (blank-canvas cure)',()=>{
  it('three samples build with content',()=>{
    expect(SAMPLES.map(s=>s.kind)).toEqual(['ortho','traced','jury']);
    const o=buildSample('ortho'); expect(o.orthoBoxes.length).toBe(2); expect(o.shapes.some(s=>s.name.includes('FRONT'))).toBe(true);
    const t=buildSample('traced'); expect(t.calibration).toBeTruthy(); expect(t.shapes.every(s=>s.name.startsWith('Trace')||s.name.startsWith('Trace:'))).toBe(true);
    const j=buildSample('jury'); expect(j.pages.length).toBe(2); expect(j.pages[0].size).toBe('A2');
  });
});

import { cadPrompt } from '../src/studios/vector/VectorStudio';
describe('cad prompt (live instruction bar)',()=>{
  it('tells the next step per tool/state',()=>{
    expect(cadPrompt('line',0,'')).toMatch(/tap start point/i);
    expect(cadPrompt('line',1,'')).toMatch(/type a length/i);
    expect(cadPrompt('line',1,'3500')).toContain('3500');
    expect(cadPrompt('eraser',0,'')).toMatch(/erase/i);
    expect(cadPrompt('join',0,'')).toMatch(/endpoint/i);
    expect(cadPrompt('pencil',0,'')).toMatch(/draw freely/i);
  });
});

import { blockShapes, BLOCK_DEFS, type BlockKind } from '../src/core/blocks';
import { wallPolygonPoints, angleDegAt } from '../src/core/geometry/utils';
import { shapeToSvg } from '../src/core/geometry/svg';
describe('block library + wall + angular (3.6)',()=>{
  it('every block kind yields finite, non-empty shapes at the origin offset',()=>{
    for(const def of BLOCK_DEFS){
      const shapes=blockShapes(def.kind as BlockKind,{x:1000,y:2000});
      expect(shapes.length,def.kind).toBeGreaterThan(0);
      for(const sh of shapes){
        expect(sh.points.length,def.kind).toBeGreaterThanOrEqual(2);
        for(const pt of sh.points){ expect(Number.isFinite(pt.x),def.kind).toBe(true); expect(Number.isFinite(pt.y),def.kind).toBe(true); }
        expect(Number.isFinite(sh.strokeWidthMm)).toBe(true);
      }
    }
  });
  it('door block spans 900mm, window 1500mm, stair has UP text',()=>{
    const door=blockShapes('door',{x:0,y:0});
    const xs=door.flatMap(s=>s.points.map(p=>p.x));
    expect(Math.max(...xs)-Math.min(...xs)).toBeGreaterThanOrEqual(900);
    const win=blockShapes('window',{x:0,y:0});
    const winRect=win.find(s=>s.kind==='rect')!;
    expect(Math.abs(winRect.points[1].x-winRect.points[0].x)).toBe(1500);
    expect(blockShapes('stairU',{x:0,y:0}).some(s=>s.kind==='text'&&s.text==='UP')).toBe(true);
    expect(blockShapes('stairL',{x:0,y:0}).some(s=>s.kind==='text'&&s.text==='UP')).toBe(true);
    // person stays ~1700 tall (head top ~20 to feet 1300 + head circle) and tree is centred on origin
    const person=blockShapes('person',{x:0,y:0});
    const ys=person.flatMap(s=>s.points.map(p=>p.y));
    expect(Math.max(...ys)).toBeLessThanOrEqual(1400);
    const tree=blockShapes('tree',{x:500,y:500});
    expect(tree[0].points[0]).toEqual({x:500,y:500});
  });
  it('wall polygon offsets ±t/2 perpendicular, length preserved',()=>{
    const w=wallPolygonPoints({x:0,y:0},{x:1000,y:0},200);
    expect(w).toEqual([{x:0,y:100},{x:1000,y:100},{x:1000,y:-100},{x:0,y:-100}]);
    const d=wallPolygonPoints({x:0,y:0},{x:300,y:400},100);
    const edge=Math.hypot(d[1].x-d[0].x,d[1].y-d[0].y); expect(edge).toBeCloseTo(500);
    const width=Math.hypot(d[3].x-d[0].x,d[3].y-d[0].y); expect(width).toBeCloseTo(100);
    // degenerate zero-length wall does not throw NaN
    const z=wallPolygonPoints({x:5,y:5},{x:5,y:5},200);
    expect(z.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))).toBe(true);
  });
  it('angleDegAt: right 90, straight 180, acute 45-ish',()=>{
    expect(angleDegAt({x:0,y:0},{x:100,y:0},{x:0,y:100})).toBeCloseTo(90,5);
    expect(angleDegAt({x:0,y:0},{x:100,y:0},{x:-100,y:0})).toBeCloseTo(180,5);
    expect(angleDegAt({x:0,y:0},{x:100,y:0},{x:100,y:100})).toBeCloseTo(45,5);
    expect(angleDegAt({x:50,y:50},{x:150,y:50},{x:50,y:-50})).toBeCloseTo(90,5);
  });
  it('angular shape renders arc + degree label',()=>{
    const svg=shapeToSvg(mk2({kind:'angular',name:'Angle',points:[{x:0,y:0},{x:1000,y:0},{x:0,y:1000}],text:'90.0°'}) as any);
    expect(svg).toContain('<polyline');
    expect(svg).toContain('90.0°');
  });
  it('wall shape as committed (polygon on walls layer) hit-tests as closed polygon',()=>{
    const wall=mk2({kind:'polygon',layerId:'walls',name:'Wall',points:wallPolygonPoints({x:0,y:0},{x:3000,y:0},200),fill:'url(#hatch-concrete)'});
    expect(wall.kind).toBe('polygon'); expect(wall.points.length).toBe(4);
    const svg=shapeToSvg(wall as any);
    expect(svg).toContain('<polygon');
  });
});

import { wallOpeningAt, wallCenterline } from '../src/core/geometry/utils';
import { titleBlockLines, sheetViewBoxFor, buildSheetPdf, lsSave, loadBackupProjects, findRecoveredProjects } from '../src/core/storage/arch';
describe('wall punch openings + direct pdf + autosave safety (3.7)',()=>{
  it('centreline recovered from wall quad',()=>{
    const c=wallCenterline(wallPolygonPoints({x:0,y:0},{x:3000,y:0},200))!;
    expect(c.a).toEqual({x:0,y:0}); expect(c.b).toEqual({x:3000,y:0}); expect(c.thickness).toBeCloseTo(200); expect(c.length).toBeCloseTo(3000);
    expect(wallCenterline([{x:0,y:0},{x:1,y:1}])).toBeNull();
  });
  it('door opening 900 splits 3000 wall into two pieces with correct gap',()=>{
    const wall=wallPolygonPoints({x:0,y:0},{x:3000,y:0},200);
    const op=wallOpeningAt(wall,{x:1500,y:0},900)!;
    expect(op.pieces.length).toBe(2);
    expect(op.gapStart).toEqual({x:1050,y:0}); expect(op.gapEnd).toEqual({x:1950,y:0});
    expect(op.angleDeg).toBeCloseTo(0); expect(op.perpDist).toBeCloseTo(0);
    const xs0=op.pieces[0]!.map(p=>p.x); expect(Math.min(...xs0)).toBe(0); expect(Math.max(...xs0)).toBe(1050);
    const xs1=op.pieces[1]!.map(p=>p.x); expect(Math.min(...xs1)).toBe(1950); expect(Math.max(...xs1)).toBe(3000);
    const ys=op.pieces[0]!.map(p=>p.y); expect(Math.max(...ys)-Math.min(...ys)).toBeCloseTo(200);
  });
  it('perpendicular distance + vertical wall angle 90 + end clamp drops tiny piece',()=>{
    const vw=wallPolygonPoints({x:0,y:0},{x:0,y:3000},100);
    const op=wallOpeningAt(vw,{x:0,y:1500},1500)!;
    expect(op.angleDeg).toBeCloseTo(90); expect(op.pieces.length).toBe(2);
    const far=wallOpeningAt(wallPolygonPoints({x:0,y:0},{x:3000,y:0},200),{x:1500,y:400},900)!;
    expect(far.perpDist).toBeCloseTo(400);
    const end=wallOpeningAt(wallPolygonPoints({x:0,y:0},{x:3000,y:0},200),{x:100,y:0},900)!;
    expect(end.pieces.length).toBe(1); // left piece would be 0mm -> dropped, gap clamped to wall start
    expect(end.gapStart.x).toBe(0);
    expect(wallOpeningAt([{x:0,y:0},{x:10,y:0},{x:10,y:10}],{x:5,y:5},900)).toBeNull();
  });
  it('title block lines carry drawing title, student, scale and projection',()=>{
    const p=newProject('TP'); p.student.fullName='Test Student'; p.student.registerNo='R1';
    p.subjects=[{id:'s1',subjectName:'Design',subjectCode:'AR101',faculty:'Prof X',assignmentTitle:'Studio 1',drawingTitle:'Library Plan',submissionDate:'2026-01-01',sheetNumber:'2',category:''}];
    p.activeSubjectId='s1'; p.projection='third';
    const rows=titleBlockLines(p,[]);
    expect(rows).toContainEqual(['Drawing title','Library Plan']);
    expect(rows).toContainEqual(['Student','Test Student']);
    expect(rows).toContainEqual(['Projection','Third-angle']);
    expect(rows).toContainEqual(['Scale · Sheet · Date','1:100 · 2 · 2026-01-01']); // smart default for new projects
  });
  it('sheet viewBox auto-fit pads bbox; true-scale uses scale denominator',()=>{
    const p=newProject('VB'); p.shapes=[mk2({kind:'line',points:[{x:1000,y:1000},{x:3000,y:2000}]})];
    const page=p.pages[0]!;
    const vb=sheetViewBoxFor(p,page,'auto').split(' ').map(Number);
    expect(vb[0]).toBeCloseTo(920); expect(vb[2]).toBeCloseTo(2160); expect(vb[3]).toBeCloseTo(1160);
    const vt=sheetViewBoxFor({...(p as any),scale:'1:50'},page,'true').split(' ').map(Number);
    expect(vt[2]).toBe(page.widthMm*50); expect(vt[3]).toBe(page.heightMm*50);
  });
  it('storage safety helpers never crash without IndexedDB (jsdom)',async()=>{
    expect(typeof lsSave([])).toBe('boolean');
    await expect(loadBackupProjects()).resolves.toEqual([]);
    await expect(findRecoveredProjects([])).resolves.toEqual([]);
  });
  it('direct PDF builder no longer needs canvas (v4 vector path works headless)',async()=>{
    const p=newProject('PDF'); p.shapes=[mk2({points:[{x:0,y:0},{x:100,y:0}]})];
    const blob=await buildSheetPdf(p,p.pages[0]!);
    const head=String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()).slice(0,5));
    expect(head).toBe('%PDF-');
  });
});

import { fingerTapAction } from '../src/studios/vector/VectorStudio';
describe('v3.8 guided workflow + gestures',()=>{
  it('two-finger tap undo, three-finger tap redo, slow taps ignored',()=>{
    expect(fingerTapAction(2,120)).toBe('undo');
    expect(fingerTapAction(3,120)).toBe('redo');
    expect(fingerTapAction(4,300)).toBe('redo');
    expect(fingerTapAction(2,600)).toBeNull();
    expect(fingerTapAction(1,100)).toBeNull();
    expect(cadPrompt('line',0,'',false)).toMatch(/tap start point/i);
  });
  it('new projects default to A3-mechanicals: A3 paper at 1:100 ready to draw',()=>{
    const p=newProject('Smart Default');
    expect(p.scale).toBe('1:100');
    expect(p.pages[0]!.size).toBe('A3'); expect(p.pages[0]!.orientation).toBe('landscape');
    expect(p.pages[0]!.widthMm).toBe(420); expect(p.pages[0]!.heightMm).toBe(297);
    expect(p.units).toBe('mm'); expect(p.shapes).toEqual([]);
  });
});

import { examQuestions, examGrade } from '../src/studios/orthographic/OrthoStudio';
import { distributeStarts, nudgeDelta } from '../src/studios/sheets/SheetsStudio';
import { canvasSummary } from '../src/studios/vector/VectorStudio';
describe('v3.9 exam mode + distribute + summary',()=>{
  it('exam questions: 5 steps, projection-dependent top placement, valid correct indices',()=>{
    const f=examQuestions('first'), th=examQuestions('third');
    expect(f).toHaveLength(5); expect(th).toHaveLength(5);
    expect(f.map(q=>q.step)).toEqual([1,2,3,4,5]);
    expect(f[2].options[f[2].correct]).toMatch(/Below/);
    expect(th[2].options[th[2].correct]).toMatch(/Above/);
    for(const q of [...f,...th]){ expect(q.options.length).toBe(3); expect(q.correct).toBeGreaterThanOrEqual(0); expect(q.correct).toBeLessThan(3); expect(q.explain.length).toBeGreaterThan(10); }
  });
  it('exam grade bands mirror rubric',()=>{
    expect(examGrade(95)).toBe('O (Outstanding)'); expect(examGrade(80)).toBe('A (Excellent)');
    expect(examGrade(70)).toBe('B (Good)'); expect(examGrade(55)).toBe('D (Pass)'); expect(examGrade(20)).toBe('Needs improvement');
  });
  it('distribute centres evenly between first and last',()=>{
    expect(distributeStarts([{start:0,size:100},{start:100,size:100},{start:300,size:100}])).toEqual([0,150,300]);
    expect(distributeStarts([{start:0,size:50},{start:200,size:50}])).toEqual([0,200]); // 2 items unchanged
    expect(distributeStarts([{start:10,size:10}])).toEqual([10]);
    const four=distributeStarts([{start:0,size:100},{start:50,size:100},{start:120,size:100},{start:400,size:100}]);
    const centers=four.map((st,i)=>st+50); expect(centers[1]-centers[0]).toBeCloseTo(centers[2]-centers[1]); expect(centers[3]-centers[2]).toBeCloseTo(centers[1]-centers[0]);
  });
  it('nudge: arrows 1mm, shift 10mm, other keys null',()=>{
    expect(nudgeDelta('ArrowLeft',false)).toEqual({dx:-1,dy:0});
    expect(nudgeDelta('ArrowDown',true)).toEqual({dx:0,dy:10});
    expect(nudgeDelta('ArrowUp',true)).toEqual({dx:0,dy:-10});
    expect(nudgeDelta('a',false)).toBeNull();
  });
  it('canvas summary groups walls/dims/labels and handles empty',()=>{
    expect(canvasSummary([])).toMatch(/empty canvas/);
    const sum=canvasSummary([
      {kind:'polygon',name:'Wall 3000 mm long'},{kind:'polygon',name:'Wall (opening door 1)'},
      {kind:'rect',name:'Room'},{kind:'line',name:'L1'},{kind:'line',name:'L2'},
      {kind:'dimension',name:'D'},{kind:'angular',name:'A'},{kind:'text',name:'T'},{kind:'circle',name:'C'},
    ] as any);
    expect(sum).toContain('9 shapes'); expect(sum).toContain('2 walls'); expect(sum).toContain('1 closed shape');
    expect(sum).toContain('2 dimensions'); expect(sum).toContain('2 lines'); expect(sum).toContain('1 label'); expect(sum).toContain('1 curve');
  });
});

import { traceShapeName } from '../src/studios/trace/TraceStudio';
import { encodePreset } from '../src/core/preset';
describe('v3.10 batch naming + preset QR payload',()=>{
  it('legacy single-trace names unchanged; batch names carry the page prefix',()=>{
    expect(traceShapeName(undefined,'line',0)).toBe('Trace line 1');
    expect(traceShapeName(undefined,'poche',2)).toBe('Poché 3');
    expect(traceShapeName('Trace p2','line',4)).toBe('Trace p2 line 5');
    expect(traceShapeName('Trace p3','poche',0)).toBe('Trace p3 poché 1');
  });
  it('preset QR payload is a decodable ARQORA url with round-tripping preset',async()=>{
    const preset={college:'Test College',department:'Architecture',subjectCode:'AR-301',rollNo:'21ARC045',sheetNo:'3',projection:'third' as const,scale:'1:100',sheetSize:'A2',orientation:'landscape' as const,marginMm:15};
    const url=`https://example.test/arqora/?preset=${encodePreset(preset)}`;
    expect(url).toContain('?preset=');
    const QR=await import('qrcode');
    const data=await QR.toDataURL(url,{width:560,margin:2});
    expect(data.startsWith('data:image/png;base64,')).toBe(true);
    expect(data.length).toBeGreaterThan(1000);
  });
});

import { pdfPathForShape, buildSheetPdf } from '../src/core/storage/arch';
describe('v4 vector PDF (pdf-lib primitives)',()=>{
  const T=(x:number,y:number):[number,number]=>[x*2, 1000-y*2];
  it('path data for line/polyline/rect/polygon/arc/angular/dimension; null for circle/text',()=>{
    expect(pdfPathForShape(mk2({kind:'line',points:[{x:0,y:0},{x:100,y:50}]}) as any,T)).toBe('M 0.00 1000.00 L 200.00 900.00');
    expect(pdfPathForShape(mk2({kind:'rect',points:[{x:0,y:0},{x:50,y:30}]}) as any,T)).toContain('Z');
    expect(pdfPathForShape(mk2({kind:'polygon',points:[{x:0,y:0},{x:10,y:0},{x:10,y:10}]}) as any,T)).toContain('Z');
    expect(pdfPathForShape(mk2({kind:'arc',points:[{x:0,y:0},{x:100,y:0},{x:100,y:0},{x:0,y:-100}]}) as any,T)).toContain('M');
    const ang=pdfPathForShape(mk2({kind:'angular',points:[{x:0,y:0},{x:100,y:0},{x:0,y:100}]}) as any,T);
    expect(ang).toBeTruthy(); expect((ang!.match(/M /g)||[]).length).toBeGreaterThanOrEqual(3);
    expect(pdfPathForShape(mk2({kind:'circle',points:[{x:0,y:0},{x:10,y:0}]}) as any,T)).toBeNull();
    expect(pdfPathForShape(mk2({kind:'text',points:[{x:0,y:0}]}) as any,T)).toBeNull();
  });
  it('buildSheetPdf emits a loadable PDF with exact A3 MediaBox and vector content (no canvas)',async()=>{
    const p=newProject('VecPDF');
    p.shapes=[
      mk2({kind:'rect',name:'Room',points:[{x:0,y:0},{x:3000,y:2000}],stroke:'#111827'}) as any,
      mk2({kind:'line',name:'L',points:[{x:0,y:0},{x:3000,y:2000}]}) as any,
      mk2({kind:'circle',name:'C',points:[{x:1500,y:1000},{x:400,y:0}]}) as any,
      mk2({kind:'text',name:'T',text:'Living Room',points:[{x:1200,y:900},{x:1800,y:900}],fontSizeMm:120}) as any,
      mk2({kind:'dimension',name:'D',points:[{x:0,y:2200},{x:3000,y:2200}],text:'3000'}) as any,
    ];
    const blob=await buildSheetPdf(p,p.pages[0]!);
    const bytes=new Uint8Array(await blob.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0,5))).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1200);
    const { PDFDocument } = await import('pdf-lib');
    const doc=await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width*25.4/72)).toBe(420); expect(Math.round(height*25.4/72)).toBe(297);
    // vector content present once object streams are inflated (not a full-page raster)
    const { inflateSync } = await import('zlib');
    const buf=Buffer.from(bytes); let inflated='';
    let idx=0; while(true){ const a=buf.indexOf('stream',idx); if(a<0) break; const b=buf.indexOf('endstream',a); if(b<0) break; let st=a+6; if(buf[st]===13) st++; if(buf[st]===10) st++; let en=b; while(en>st&&(buf[en-1]===10||buf[en-1]===13)) en--; try{ inflated+=inflateSync(buf.subarray(st,en)).toString('latin1'); }catch{} idx=b+9; }
    expect(inflated).toContain('Helvetica');
    expect(inflated).toMatch(/[0-9.]+ [0-9.]+ m/); // path moveto operators = real vectors, not a full-page raster
    expect(bytes.length).toBeLessThan(300000); // tiny vs a 300-DPI A3 raster
  });
});

import { rasterDestRect, CANVAS_LAYER_THRESHOLD } from '../src/studios/vector/VectorStudio';
describe('v4 hybrid canvas layer math',()=>{
  it('identity view covers exactly; pan exposes edge; zoom-in stays covered',()=>{
    expect(CANVAS_LAYER_THRESHOLD).toBe(600);
    const id=rasterDestRect({x:0,y:0,k:1},{x:0,y:0,k:1},1600,1000);
    expect(id.dx).toBe(0); expect(id.dy).toBe(0); expect(id.dw).toBe(1600); expect(id.dh).toBe(1000); expect(id.covers).toBe(true);
    const pan=rasterDestRect({x:0,y:0,k:1},{x:100,y:0,k:1},1600,1000);
    expect(pan.dx).toBe(-100); expect(pan.covers).toBe(false);
    const zoom=rasterDestRect({x:0,y:0,k:1},{x:0,y:0,k:2},1600,1000);
    expect(zoom.dw).toBe(3200); expect(zoom.covers).toBe(true);
    const letter=rasterDestRect({x:0,y:0,k:1},{x:0,y:0,k:1},800,1000); // meet: scale .5, vertical offset 250
    expect(letter.dw).toBe(800); expect(letter.dy).toBe(250);
  });
});
