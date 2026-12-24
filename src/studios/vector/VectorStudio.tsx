import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ArqoraProject, Shape, Tool, Vec } from '../../core/model/types';
import { LINE_WEIGHTS, DASHES, makeShape, uid } from '../../core/model/types';
import { bbox, hitTest, snapPoint, dist, douglasPeucker, offsetPolyline, rotatePts, scalePts, mirrorPts, polygonArea, perimeter, trimPath, extendPath, findHatchTarget, joinPaths, splitPath, cloneShapesWithOffset, filletPath, alignDeltas, chaikin, joinPathsAt, shapesInMarquee, wallPolygonPoints, angleDegAt, wallOpeningAt, type WallOpening } from '../../core/geometry/utils';
import { simplifyPointsWasm } from '../../core/wasm/kernel';
import { useT } from '../../core/i18n';
import { parseDxf } from '../../core/geometry/dxf';
import { shapesToDxf } from '../../core/geometry/dxfExport';
import { shapeToSvg, shapesToSvg, parseSvg, gradientDef, shadowFilterDef, hatchDefs } from '../../core/geometry/svg';
import { BLOCK_DEFS, blockShapes, type BlockKind } from '../../core/blocks';

interface Props { project: ArqoraProject; update: (fn:(p:ArqoraProject)=>ArqoraProject, label?:string)=>void; updateLive?: (fn:(p:ArqoraProject)=>ArqoraProject)=>void; pushUndo?: (label?:string)=>void; commitLive?: (label?:string)=>void; mode: string; notify:(m:string)=>void; onOpenTrace:()=>void; onUndo?:()=>void; onRedo?:()=>void; onLoadSample?:()=>void; onLoadSampleKind?:(k:string)=>void; perfLight?: boolean; onPlaceOnSheet?: ()=>void; }

const TOOLS: {id:Tool; label:string; icon:string; hint:string}[] = [
  {id:'select',label:'Select',icon:'↖',hint:'Click a shape to select. Shift-click adds more. Drag to move together.'},
  {id:'pan',label:'Pan',icon:'✋',hint:'Drag to pan the canvas.'},
  {id:'node',label:'Nodes',icon:'◆',hint:'Drag points to reshape a path. Double-click a point to delete it.'},
  {id:'line',label:'Line',icon:'╱',hint:'Click start, click end.'},
  {id:'polyline',label:'Polyline',icon:'⌒',hint:'Click points, double-click or Enter to finish.'},
  {id:'rect',label:'Rectangle',icon:'▭',hint:'Drag a rectangle.'},
  {id:'circle',label:'Circle',icon:'○',hint:'Click centre, drag radius.'},
  {id:'ellipse',label:'Ellipse',icon:'⬯',hint:'Drag a bounding box for the ellipse.'},
  {id:'polygon',label:'Polygon',icon:'⬠',hint:'Click points, double-click to close.'},
  {id:'arc',label:'Arc',icon:'◠',hint:'Centre, start point, end point.'},
  {id:'bezier',label:'Bezier',icon:'∿',hint:'Click anchor points.'},
  {id:'freehand',label:'Freehand',icon:'✎',hint:'Draw freely.'},
  {id:'text',label:'Text',icon:'T',hint:'Click where text goes, then type in Properties.'},
  {id:'dimension',label:'Dimension',icon:'↔',hint:'Click two points to dimension.'},
  {id:'leader',label:'Leader',icon:'➤',hint:'Click points, then add label in Properties.'},
  {id:'hatch',label:'Hatch',icon:'▦',hint:'Click points of a closed region to hatch.'},
  {id:'measure',label:'Measure',icon:'📏',hint:'Click two points to measure the distance (no shape is drawn).'},
  {id:'pencil',label:'Pencil',icon:'✏️',hint:'Draw freely like a pencil — smooth, no snapping. Great for sketches.'},
  {id:'eraser',label:'Eraser',icon:'⌫',hint:'Click or drag over shapes to erase them. Undo brings them back.'},
  {id:'fill',label:'Fill',icon:'🪣',hint:'Click a closed shape to fill it with the fill colour.'},
  {id:'join',label:'Join',icon:'🔗',hint:'Click an endpoint dot, then the other shape’s endpoint dot, to join them.'},
  {id:'wall',label:'Wall',icon:'🧱',hint:'Click two points — a double-line wall with real thickness (set thickness in the bar above the canvas).'},
  {id:'angledim',label:'Angle Dimension',icon:'∠',hint:'Click the vertex, then a point on each edge — shows the angle in degrees.'},
];

const TOOL_GROUP: Record<string,string> = { select:'Edit', pan:'Edit', node:'Edit', eraser:'Edit', join:'Edit', line:'Basic', rect:'Basic', circle:'Basic', ellipse:'Basic', polygon:'Basic', pencil:'Basic', fill:'Basic', polyline:'Path', arc:'Path', bezier:'Path', freehand:'Path', text:'Annotate', dimension:'Annotate', angledim:'Annotate', leader:'Annotate', hatch:'Annotate', measure:'Annotate', wall:'Basic' };
export function cadPrompt(tool: string, draftCount: number, typed: string, joinFirst: boolean, blockKind?: string | null): string {
  if (blockKind) return 'Insert block: tap the canvas to place it — Esc cancels';
  if (typed) return 'Length: ' + typed + ' mm — Enter to place';
  if (joinFirst) return 'JOIN: pick second endpoint';
  if (draftCount > 0) return 'Specify next point — or type a length in mm + Enter';
  const m: Record<string,string> = {
    line: 'Line: tap start point — or type length in mm',
    polyline: 'Polyline: tap each corner, double-click to finish',
    rect: 'Rectangle: tap one corner, drag to the opposite corner',
    circle: 'Circle: tap centre, then tap the edge',
    ellipse: 'Ellipse: drag a bounding box',
    polygon: 'Polygon: tap corners, double-click to close',
    arc: 'Arc: centre, start point, end point',
    bezier: 'Bezier: tap anchor points',
    freehand: 'Freehand: draw freely, lift finger to finish',
    pencil: 'Pencil: draw freely — smooth sketch lines',
    text: 'Text: tap where the text goes, then type in Properties',
    dimension: 'Dimension: tap two points to measure between them',
    wall: 'Wall: tap start, then tap end (thickness from the bar above)',
    angledim: 'Angle: tap the vertex, then one point on each edge',
    leader: 'Leader: tap points, then add the note in Properties',
    hatch: 'Hatch: tap inside a closed shape to fill it',
    measure: 'Measure: tap two points',
    eraser: 'Eraser: tap or drag over shapes to erase',
    fill: 'Fill: tap inside a closed shape',
    join: 'Join: tap a glowing endpoint dot',
    node: 'Nodes: drag points — click a line to add a point',
    pan: 'Pan: drag to move the view',
  };
  return m[tool] || 'Command: pick a tool, then click / drag';
}
/** Multi-finger tap gestures (Procreate-style): 2-finger tap = undo, 3+ finger tap = redo. */
/** Plain-English canvas summary for screen readers + the status bar. Pure + exported for tests. */
/** Past this many visible shapes, static ink moves to a cached <canvas> raster;
 *  only selected shapes + live previews stay as SVG DOM (60fps pan/zoom on low-RAM phones). */
export const CANVAS_LAYER_THRESHOLD = 600;
/** Destination rect (css px) for a cached raster rendered at view c, drawn at view v. Pure + exported for tests. */
export function rasterDestRect(c: { x: number; y: number; k: number }, v: { x: number; y: number; k: number }, cssW: number, cssH: number) {
  const vbW0 = 1600 / c.k, vbH0 = 1000 / c.k;
  const vbW1 = 1600 / v.k, vbH1 = 1000 / v.k;
  const s1 = Math.min(cssW / vbW1, cssH / vbH1);
  const off1x = (cssW - vbW1 * s1) / 2, off1y = (cssH - vbH1 * s1) / 2;
  const dx = off1x + (c.x - v.x) * s1, dy = off1y + (c.y - v.y) * s1;
  const dw = vbW0 * s1, dh = vbH0 * s1;
  return { dx, dy, dw, dh, covers: dx <= 1 && dy <= 1 && dx + dw >= cssW - 1 && dy + dh >= cssH - 1 };
}
export function canvasSummary(shapes: { kind: string; name: string }[]): string {
  if (!shapes.length) return 'Canvas summary: empty canvas — no shapes yet.';
  const count=(pred:(s:{kind:string;name:string})=>boolean)=>shapes.filter(pred).length;
  const groups: [string, number][] = [
    ['walls', count(s=>s.name.startsWith('Wall'))],
    ['closed shapes', count(s=>!s.name.startsWith('Wall') && (s.kind==='rect'||s.kind==='polygon'||s.kind==='hatch'))],
    ['dimensions', count(s=>s.kind==='dimension'||s.kind==='angular')],
    ['curves', count(s=>s.kind==='circle'||s.kind==='ellipse'||s.kind==='arc')],
    ['lines', count(s=>s.kind==='line'||s.kind==='polyline'||s.kind==='path'||s.kind==='leader')],
    ['labels', count(s=>s.kind==='text')],
  ];
  const counted=groups.reduce((a,[,n])=>a+n,0);
  const other=shapes.length-counted;
  if (other>0) groups.push(['other shapes', other]);
  const parts=groups.filter(([,n])=>n>0).map(([label,n])=>`${n} ${n===1? label.replace(/s$/,'') : label}`);
  return `Canvas summary: ${shapes.length} shapes — ${parts.join(', ')}.`;
}
export function fingerTapAction(count: number, dtMs: number): 'undo' | 'redo' | null {
  if (dtMs > 350 || count < 2) return null;
  return count >= 3 ? 'redo' : 'undo';
}
export default function VectorStudio({project, update, updateLive, pushUndo, commitLive, mode, notify, onOpenTrace, onUndo, onRedo, onLoadSample, onLoadSampleKind, perfLight, onPlaceOnSheet}: Props){
  const tr=useT();
  const live = updateLive || update;
  const svgRef=useRef<SVGSVGElement>(null);
  const [tool,setTool]=useState<Tool>('select');
  const [selIds,setSelIds]=useState<string[]>([]);
  const selId=selIds[0]!||null;
  const setSelId=(id:string|null)=>setSelIds(id?[id]:[]);
  const [activeLayer,setActiveLayer]=useState('walls');
  const [view,setView]=useState({x:40,y:40,k:0.6}); // world->screen handled via viewBox approach below
  const [draft,setDraft]=useState<Shape|null>(null);
  const [draftPts,setDraftPts]=useState<Vec[]>([]);
  const [cursor,setCursor]=useState<Vec>({x:0,y:0});
  const [snapKind,setSnapKind]=useState('');
  const [snap,setSnap]=useState({grid:100, endpoint:true, midpoint:true, center:true, intersection:true, perpendicular:true, tangent:true});
  const [showGrid,setShowGrid]=useState(true);
  const [stroke,setStroke]=useState('#111827'); const [weight,setWeight]=useState(0.5); const [dashName,setDashName]=useState('Continuous');
  const [fill,setFill]=useState('none');
  const [hatchPat,setHatchPat]=useState('hatch-concrete');
  const [angleLock,setAngleLock]=useState<'off'|'hv'|'45'>('off');
  const [typedDist,setTypedDist]=useState('');
  const [marquee,setMarquee]=useState<{x1:number;y1:number;x2:number;y2:number}|null>(null);
  const [summaryOpen,setSummaryOpen]=useState(false);
  const [underlayOn,setUnderlayOn]=useState(false);
  const [moreOpen,setMoreOpen]=useState(false);
  const [openGroup,setOpenGroup]=useState<string|null>(null);
  const TOOL_KEYS: Record<string,string> = {line:'L',rect:'R',circle:'C',ellipse:'O',polyline:'',pencil:'P',freehand:'',text:'T',dimension:'D',leader:'',hatch:'H',measure:'M',select:'V',node:'',pan:'',eraser:'X',fill:'',join:'',wall:'W',angledim:'',arc:''};
  const [inspectorOpen,setInspectorOpen]=useState(false);
  const prevSelCount=useRef(0);
  useEffect(()=>{ if(selIds.length>0&&prevSelCount.current===0) setInspectorOpen(true); prevSelCount.current=selIds.length; },[selIds.length]);
  const [loupe,setLoupe]=useState<{cx:number;cy:number;wx:number;wy:number}|null>(null);
  const [joinFirst,setJoinFirst]=useState<{id:string;end:'start'|'end'}|null>(null);
  const [blockKind,setBlockKind]=useState<BlockKind|null>(null);
  const [wallT,setWallT]=useState(200);
  useEffect(()=>{ setBlockKind(null); },[tool]);
  const [fillColor,setFillColor]=useState('#fee2e2');
  const [arrN,setArrN]=useState(3); const [arrDx,setArrDx]=useState(500);
  const [rotDeg,setRotDeg]=useState(15); const [scaleF,setScaleF]=useState(1.25); const [offDist,setOffDist]=useState(100); const [filletR,setFilletR]=useState(100);
  const [numPt,setNumPt]=useState({x:'0',y:'0'});
  const [favTools,setFavTools]=useState<string[]>(()=>{ try{ return JSON.parse(localStorage.getItem('arqora:fav-tools')||'[]'); }catch{ return []; } });
  const toggleFav=(id:string)=>{ setFavTools(prev=>{ const next=prev.includes(id)? prev.filter(x=>x!==id):[...prev,id]; try{localStorage.setItem('arqora:fav-tools',JSON.stringify(next));}catch{} return next; }); };
  const [ctxMenu,setCtxMenu]=useState<{x:number;y:number;id:string}|null>(null);
  const pointersRef=useRef(new Map<number,{x:number;y:number}>());
  const pinchRef=useRef<{d:number;cx:number;cy:number}|null>(null);
  const longPressRef=useRef<any>(null);
  const [spaceDown,setSpaceDown]=useState(false);
  const tapRef=useRef<{t:number;d:number;count?:number}|null>(null);
  const sheetDragRef=useRef<number|null>(null);
  const [inspH,setInspH]=useState<'peek'|'half'|'full'>('half');
  const strokeStartRef=useRef(0); const prevSnapRef=useRef('');
  useEffect(()=>{ const dn=(e:KeyboardEvent)=>{ if(e.code==='Space'&&!(e.target instanceof HTMLInputElement)&&!(e.target instanceof HTMLTextAreaElement)){ setSpaceDown(true); } }; const up=(e:KeyboardEvent)=>{ if(e.code==='Space') setSpaceDown(false); }; window.addEventListener('keydown',dn); window.addEventListener('keyup',up); return ()=>{ window.removeEventListener('keydown',dn); window.removeEventListener('keyup',up); }; },[]);
  const dragRef=useRef<{mode:string; start:Vec; orig:Shape|null; origAll?:Record<string,Shape>; nodeIdx:number; shapeId:string; selIds?:string[]; handle?:string; center?:Vec; origCorner?:Vec; startAng?:number}|null>(null);
  const fileRef=useRef<HTMLInputElement>(null);
  const clipboardRef=useRef<Shape[]>([]);
  const dxfRef=useRef<HTMLInputElement>(null);

  const visibleShapes=useMemo(()=> project.shapes.filter(s=>{ const l=project.layers.find(x=>x.id===s.layerId); return !l||l.visible; }),[project.shapes,project.layers]);
  const useCanvasLayer = visibleShapes.length > CANVAS_LAYER_THRESHOLD;
  const staticShapes = useMemo(()=> useCanvasLayer? visibleShapes.filter(x=>!selIds.includes(x.id)) : [],[useCanvasLayer,visibleShapes,selIds]);
  const staticKey = useMemo(()=>{ let h=0; for(const sh of staticShapes){ h=(h*31 + sh.id.length*7 + sh.points.length*131 + Math.round(sh.strokeWidthMm*1000) + (sh.fill?.length||0) + (sh.text?.length||0)) | 0; } return `${staticShapes.length}:${h}:${project.layers.map(l=>l.id+(l.visible?'1':'0')+(l.opacity??1)+(l.blendMode||'normal')).join(',')}`; },[staticShapes,project.layers]);
  const rasterCanvasRef=useRef<HTMLCanvasElement|null>(null);
  const rasterCacheRef=useRef<{img:HTMLImageElement; key:string; view:{x:number;y:number;k:number}; w:number; h:number; dpr:number}|null>(null);
  const rasterPendingRef=useRef(false);
  const viewRefNow=useRef(view); viewRefNow.current=view;
  const staticRefNow=useRef<Shape[]>([]); staticRefNow.current=staticShapes;
  const staticKeyNow=useRef(''); staticKeyNow.current=staticKey;
  const drawRasterCached=useCallback(()=>{
    const cv=rasterCanvasRef.current; const cache=rasterCacheRef.current; if(!cv||!cache?.img) return false;
    const svg=svgRef.current; const cssW=svg?.clientWidth||cv.clientWidth; const cssH=svg?.clientHeight||cv.clientHeight; if(!cssW||!cssH) return false;
    const dpr=Math.min(2, window.devicePixelRatio||1);
    if(cv.width!==Math.round(cssW*dpr)||cv.height!==Math.round(cssH*dpr)){ cv.width=Math.round(cssW*dpr); cv.height=Math.round(cssH*dpr); }
    const r=rasterDestRect(cache.view, viewRefNow.current, cssW, cssH);
    const ctx=cv.getContext('2d'); if(!ctx) return false;
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,cssW,cssH);
    ctx.drawImage(cache.img, r.dx, r.dy, r.dw, r.dh);
    return r.covers;
  },[]);
  const rasterizeStatic=useCallback(()=>{
    if(rasterPendingRef.current) return; rasterPendingRef.current=true;
    const svgEl=svgRef.current; const cssW=svgEl?.clientWidth||800; const cssH=svgEl?.clientHeight||560;
    const dpr=Math.min(2, window.devicePixelRatio||1);
    const v=viewRefNow.current; const vbW=1600/v.k, vbH=1000/v.k;
    const statics=staticRefNow.current;
    const effFill=(sh:Shape)=> sh.kind==='hatch'? (sh.fill&&sh.fill!=='none'? sh.fill:'url(#hatch-concrete)') : sh.fill;
    const svgStr=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${vbW} ${vbH}" width="${Math.round(cssW*dpr)}" height="${Math.round(cssH*dpr)}" preserveAspectRatio="xMidYMid meet"><defs>${hatchDefs()}${statics.filter(sh=>sh.fill==='gradient').map(sh=>gradientDef(sh)).join('')}${statics.some(sh=>sh.shadow)? shadowFilterDef():''}</defs>${statics.map(sh=>shapeToSvg({...sh,fill:effFill(sh)},1.6/v.k)).join('')}</svg>`;
    const url=URL.createObjectURL(new Blob([svgStr],{type:'image/svg+xml'}));
    const im=new Image();
    im.onload=()=>{ URL.revokeObjectURL(url); rasterCacheRef.current={img:im, key:staticKeyNow.current, view:{...v}, w:cssW, h:cssH, dpr}; rasterPendingRef.current=false; drawRasterCached(); const c=rasterCacheRef.current; const vn=viewRefNow.current; if(c && (c.key!==staticKeyNow.current || vn.k/c.view.k<0.75 || vn.k/c.view.k>1.33 || Math.abs(vn.x-c.view.x)>1 || Math.abs(vn.y-c.view.y)>1)) rasterizeStatic(); };
    im.onerror=()=>{ URL.revokeObjectURL(url); rasterPendingRef.current=false; };
    im.src=url;
  },[drawRasterCached]);
  useEffect(()=>{
    if(!useCanvasLayer){ rasterCacheRef.current=null; const cv=rasterCanvasRef.current; if(cv){ const ctx=cv.getContext('2d'); ctx?.clearRect(0,0,cv.width,cv.height); } return; }
    const cache=rasterCacheRef.current;
    const drew=drawRasterCached();
    const ratio=cache? view.k/cache.view.k : 99;
    if(!cache || cache.key!==staticKey || ratio<0.75 || ratio>1.33 || !drew) rasterizeStatic();
  },[useCanvasLayer, staticKey, view.x, view.y, view.k, drawRasterCached, rasterizeStatic]);
  // Auto-fit view to the drawing when a project is opened (demo/traced/DXF imports can be far from origin)
  const fittedForRef=useRef<string>('');
  useEffect(()=>{ if(fittedForRef.current===project.id) return; fittedForRef.current=project.id;
    const pts=project.shapes.flatMap(sh=>sh.points); if(pts.length<2) return;
    const b=bbox(pts); const w=Math.max(200,b.x2-b.x1), h=Math.max(200,b.y2-b.y1);
    const k=Math.max(0.02,Math.min(2.5, Math.min(1500/w, 920/h)));
    setView({x:b.x1-w*0.06, y:b.y1-h*0.06, k});
  },[project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel=project.shapes.find(s=>s.id===selId)||null;

  const toWorld=useCallback((e:{clientX:number;clientY:number}):Vec=>{
    const svg=svgRef.current; if(!svg) return {x:0,y:0};
    const rect=svg.getBoundingClientRect(); const pt=svg.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY;
    const loc=pt.matrixTransform(svg.getScreenCTM()?.inverse()); return {x:loc.x,y:loc.y};
  },[]);

  const snapped=useCallback((p:Vec)=>{ let r=snapPoint(p, project.shapes,{grid: snap.grid, endpoint:snap.endpoint,midpoint:snap.midpoint,center:snap.center,intersection:snap.intersection,perpendicular:snap.perpendicular,tangent:snap.tangent}, draft?.id); let out=r.p;
    if(angleLock!=='off' && draftPts.length){ const base=draftPts[draftPts.length-1]!; const dx=out.x-base.x, dy=out.y-base.y;
      if(angleLock==='hv'){ out = Math.abs(dx)>=Math.abs(dy)? {x:out.x,y:base.y}:{x:base.x,y:out.y}; }
      else { const ang=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*(Math.PI/4); const len=Math.hypot(dx,dy); out={x:base.x+Math.cos(ang)*len, y:base.y+Math.sin(ang)*len};
        if(Math.abs(Math.cos(ang))<0.01) out.x=base.x; if(Math.abs(Math.sin(ang))<0.01) out.y=base.y; }
      r={p:out, kind:(r.kind||'')+' angle'};
    }
    setSnapKind(r.kind); return out; },[project.shapes,snap,draft,draftPts,angleLock]);

  const commitShape=(s:Shape)=>{ update(p=>{ const np={...p, shapes:[...p.shapes,s]}; return np; }); setSelId(s.id); };
  const placeBlock=(pt:Vec)=>{
    if(!blockKind) return;
    // Door/window blocks clicked ON a wall punch an opening and align to the wall direction.
    if(blockKind==='door'||blockKind==='doorDouble'||blockKind==='window'){
      const openingLen = blockKind==='door'? 900 : 1500;
      let best:{sh:Shape; op:WallOpening}|null=null;
      for(const sh of project.shapes){
        const isWall = sh.kind==='polygon' && sh.points.length===4 && (sh.name.startsWith('Wall') || (sh.layerId==='walls' && sh.fill==='url(#hatch-concrete)'));
        if(!isWall) continue;
        const op=wallOpeningAt(sh.points,pt,openingLen);
        if(op && op.perpDist<=op.thickness && (!best || op.perpDist<best.op.perpDist)) best={sh,op};
      }
      if(best){
        const op=best.op; const wallSh=best.sh;
        const resolveLayer=(id:string)=> project.layers.some(l=>l.id===id)? id : activeLayer;
        const layerColor=(id:string)=>{ const c=project.layers.find(l=>l.id===resolveLayer(id))?.color; return c&&c.startsWith('#')? c : '#111827'; };
        const def=BLOCK_DEFS.find(b=>b.kind===blockKind);
        const preTx = blockKind==='window'? {x:0,y:-75} : {x:0,y:0}; // centre window symbol on wall centreline
        const gid2=uid();
        const blockNews=blockShapes(blockKind,{x:0,y:0}).map(bs=>{
          const layerId=resolveLayer(bs.layerId);
          const moved=bs.points.map(q=>({x:q.x+preTx.x,y:q.y+preTx.y}));
          const placed=rotatePts(moved,op.angleDeg,{x:0,y:0}).map(q=>({x:q.x+op.gapStart.x,y:q.y+op.gapStart.y}));
          return makeShape({kind:bs.kind as Shape['kind'],layerId,name:`${def?.label||blockKind}`,points:placed,text:bs.text,fontSizeMm: bs.kind==='text'? 180 : undefined,stroke:layerColor(layerId),strokeWidthMm:bs.strokeWidthMm,fill:'none',dash:'',groupId:gid2});
        });
        const pieces=op.pieces.map((pts2,i)=>makeShape({...wallSh,id:uid(),name:`Wall (opening ${blockKind} ${i+1})`,points:pts2}));
        update(pr=>({...pr,shapes:[...pr.shapes.filter(x=>x.id!==wallSh.id),...pieces,...blockNews]}));
        setSelIds(blockNews.map(x=>x.id));
        notify(`Opening punched in “${wallSh.name}” — ${def?.label||blockKind} placed in the ${openingLen} mm gap, aligned to the wall. Undo restores the wall.`);
        return;
      }
    }
    const gid=uid();
    const resolveLayer=(id:string)=> project.layers.some(l=>l.id===id)? id : activeLayer;
    const layerColor=(id:string)=>{ const c=project.layers.find(l=>l.id===resolveLayer(id))?.color; return c&&c.startsWith('#')? c : '#111827'; };
    const def=BLOCK_DEFS.find(b=>b.kind===blockKind);
    const news=blockShapes(blockKind,pt).map(bs=>{
      const layerId=resolveLayer(bs.layerId);
      return makeShape({kind:bs.kind as Shape['kind'],layerId,name:`${def?.label||blockKind}`,points:bs.points,text:bs.text,fontSizeMm: bs.kind==='text'? 180 : undefined,stroke:layerColor(layerId),strokeWidthMm:bs.strokeWidthMm,fill:'none',dash:'',groupId:gid});
    });
    update(p=>({...p,shapes:[...p.shapes,...news]}));
    setSelIds(news.map(x=>x.id));
    notify(`${def?.label||blockKind} inserted (${news.length} shape(s), grouped) — tap again to place another, Esc to stop. Drag to move.`);
  };

  const scaleDen = parseFloat((project.scale||'1:50').split(':')[1]!||'50')||50;
  const feedPoint=(pt:Vec)=>{
    const base={layerId:activeLayer, stroke, strokeWidthMm: project.layers.find(l=>l.id===activeLayer)?.strokeWidthMm||weight, fill, dash:DASHES[dashName]!||''};
    if(tool==='line'&&draftPts.length===1){ commitShape(makeShape({...base,kind:'line',name:'Line '+(project.shapes.length+1),points:[draftPts[0]!,pt]})); setDraftPts([]); }
    else if(tool==='rect'&&draftPts.length===1){ commitShape(makeShape({...base,kind:'rect',name:'Rectangle',points:[draftPts[0]!,pt]})); setDraftPts([]); }
    else if(tool==='circle'&&draftPts.length===1){ commitShape(makeShape({...base,kind:'circle',name:'Circle',points:[draftPts[0]!,{x:dist(draftPts[0]!,pt),y:0}]})); setDraftPts([]); }
    else if(tool==='ellipse'&&draftPts.length===1){ commitShape(makeShape({...base,kind:'ellipse',name:'Ellipse',points:[draftPts[0]!,pt]})); setDraftPts([]); }
    else if(tool==='dimension'&&draftPts.length===1){ const len=dist(draftPts[0]!,pt); commitShape(makeShape({...base,kind:'dimension',layerId:'dimensions',name:'Dimension',points:[draftPts[0]!,pt],text:String(Math.round(len)),stroke:'#b45309'})); setDraftPts([]); }
    else if(tool==='measure'&&draftPts.length===1){ notify('Distance: '+dist(draftPts[0]!,pt).toFixed(0)+' mm ('+(dist(draftPts[0]!,pt)/1000).toFixed(3)+' m)'); setDraftPts([]); }
    else if(tool==='wall'&&draftPts.length===1){ const layerId=project.layers.some(l=>l.id==='walls')?'walls':activeLayer; commitShape(makeShape({...base,kind:'polygon',layerId,name:'Wall '+Math.round(dist(draftPts[0]!,pt))+' mm long',points:wallPolygonPoints(draftPts[0]!,pt,wallT),fill:'url(#hatch-concrete)',strokeWidthMm:0.5})); setDraftPts([]); }
    else if(tool==='angledim'&&draftPts.length===2){ const deg=angleDegAt(draftPts[0]!,draftPts[1]!,pt); commitShape(makeShape({...base,kind:'angular',layerId:'dimensions',name:'Angle '+deg.toFixed(1)+'°',points:[draftPts[0]!,draftPts[1]!,pt],text:deg.toFixed(1)+'°',stroke:'#b45309'})); setDraftPts([]); }
    else setDraftPts(prev=>[...prev,pt]);
  };
  const onDown=(e:React.PointerEvent)=>{
    pointersRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointersRef.current.size===2){ tapRef.current={t:Date.now(),d:0,count:2}; setDraftPts([]); setTypedDist(''); const pts=[...pointersRef.current.values()]; pinchRef.current={d:Math.hypot(pts[0]!.x-pts[1]!.x,pts[0]!.y-pts[1]!.y),cx:(pts[0]!.x+pts[1]!.x)/2,cy:(pts[0]!.y+pts[1]!.y)/2}; dragRef.current=null; return; }
    if(pointersRef.current.size>1){ if(tapRef.current) tapRef.current.count=Math.max(tapRef.current.count||0,pointersRef.current.size); return; }
    try{ svgRef.current?.setPointerCapture(e.pointerId); }catch{}
    if(longPressRef.current) clearTimeout(longPressRef.current);
    if(!blockKind&&(tool==='select'||tool==='node')){ const sx=e.clientX, sy=e.clientY; longPressRef.current=setTimeout(()=>{ const w0=toWorld({clientX:sx,clientY:sy}); for(let i2=project.shapes.length-1;i2>=0;i2--){ if(hitTest(project.shapes[i2]!,w0,10/view.k)){ setSelId(project.shapes[i2]!.id); const r=svgRef.current?.getBoundingClientRect(); setCtxMenu({x:sx-(r?.left||0),y:sy-(r?.top||0),id:project.shapes[i2]!.id}); break; } } },650); }
    const raw=toWorld(e); let p=snapped(raw); if(tool==='pencil') p=raw; setCursor(p);
    if(e.pointerType==='touch' && ((dragRef.current && ['node','move','transform','rotate'].includes(dragRef.current.mode)) || draftPts.length>0)) setLoupe({cx:e.clientX,cy:e.clientY,wx:p.x,wy:p.y});
    { const sk=snapKind; if(sk && sk!==prevSnapRef.current){ prevSnapRef.current=sk; try{ navigator.vibrate?.(10); }catch{} } if(!sk) prevSnapRef.current=''; }
    if(blockKind){ placeBlock(p); return; }
    if(tool==='pan'){ dragRef.current={mode:'pan',start:raw,orig:null,nodeIdx:-1,shapeId:''}; return; }
    if(tool==='eraser'){ let hit=false; for(let i2=project.shapes.length-1;i2>=0;i2--){ if(hitTest(project.shapes[i2]!,p,18/view.k)){ const nm=project.shapes[i2]!.name; const id2=project.shapes[i2]!.id; update(pr=>({...pr,shapes:pr.shapes.filter(x=>x.id!==id2)})); hit=true; notify('Erased '+nm+'. Undo to restore.'); break; } } dragRef.current={mode:'eraser',start:p,orig:null,nodeIdx:-1,shapeId:''}; return; }
    if(tool==='fill'){ for(let i2=project.shapes.length-1;i2>=0;i2--){ const sh=project.shapes[i2]!; if((sh.kind==='rect'||sh.kind==='polygon'||sh.kind==='hatch'||sh.kind==='ellipse'||sh.kind==='circle')&&hitTest(sh,p,18/view.k)){ update(pr=>({...pr,shapes:pr.shapes.map(x=>x.id===sh.id?{...x,fill:fillColor}:x)})); setSelId(sh.id); notify('Filled “'+sh.name+'”.'); return; } } notify('Fill needs a closed shape — click inside a rectangle, polygon or circle.'); return; }
    if(tool==='join'){ const findEnd=()=>{ let best:{id:string;end:'start'|'end';d:number}|null=null; for(const sh of project.shapes){ if(sh.kind==='rect'||sh.kind==='polygon'||sh.kind==='hatch'||sh.kind==='circle'||sh.kind==='ellipse') continue; const ends:[Vec,'start'|'end'][]=[[sh.points[0]!,'start'],[sh.points[sh.points.length-1]!,'end']]; for(const [pt,end] of ends){ const d=dist(pt,raw); if(d<40/view.k+14&&(!best||d<best.d)) best={id:sh.id,end,d}; } } return best; };
      const hitE=findEnd(); if(!hitE){ notify('Click exactly on a glowing endpoint dot.'); return; }
      if(!joinFirst){ setJoinFirst({id:hitE.id,end:hitE.end}); notify('First endpoint chosen — now click the other shape’s endpoint.'); return; }
      if(joinFirst.id===hitE.id){ notify('Pick an endpoint on a DIFFERENT shape.'); return; }
      const A=project.shapes.find(x=>x.id===joinFirst.id), B=project.shapes.find(x=>x.id===hitE.id);
      if(A&&B){ const merged=joinPathsAt(A.points,joinFirst.end,B.points,hitE.end); if(merged){ update(pr=>({...pr,shapes:[...pr.shapes.filter(x=>x.id!==A.id&&x.id!==B.id), makeShape({...A,id:uid(),name:A.name+' joined',points:merged})]})); notify('Joined at your chosen endpoints. Undo to restore.'); } }
      setJoinFirst(null); return; }
    if(spaceDown){ dragRef.current={mode:'pan',start:raw,orig:null,nodeIdx:-1,shapeId:''}; return; }
    if(tool==='select' && selIds.length){
      const selShapes0=project.shapes.filter(x=>selIds.includes(x.id));
      if(selShapes0.length){ const bb=bbox(selShapes0.flatMap(x=>x.points)); const cx0=(bb.x1+bb.x2)/2, cy0=(bb.y1+bb.y2)/2;
        const handles: Record<string,Vec> = { nw:{x:bb.x1,y:bb.y1}, n:{x:cx0,y:bb.y1}, ne:{x:bb.x2,y:bb.y1}, e:{x:bb.x2,y:cy0}, se:{x:bb.x2,y:bb.y2}, s:{x:cx0,y:bb.y2}, sw:{x:bb.x1,y:bb.y2}, w:{x:bb.x1,y:cy0} };
        const rotPt={x:cx0,y:bb.y1-46/view.k-14};
        if(dist(raw,rotPt) < 20/view.k+10){ pushUndo?.('rotate'); dragRef.current={mode:'rotate',start:p,orig:null,origAll:Object.fromEntries(selShapes0.map(x=>[x.id,JSON.parse(JSON.stringify(x))])),nodeIdx:-1,shapeId:'',selIds:[...selIds],center:{x:cx0,y:cy0},startAng:Math.atan2(p.y-cy0,p.x-cx0)} as any; return; }
        for(const hid of Object.keys(handles)){ if(dist(raw,handles[hid]!) < 18/view.k+8){ pushUndo?.('transform'); dragRef.current={mode:'transform',start:p,orig:null,origAll:Object.fromEntries(selShapes0.map(x=>[x.id,JSON.parse(JSON.stringify(x))])),nodeIdx:-1,shapeId:'',selIds:[...selIds],handle:hid,center:{x:cx0,y:cy0},origCorner:handles[hid]!} as any; return; } }
      }
    }
    if(tool==='select'||tool==='node'){ pushUndo?.('move shape');
      // node hit first
      if(tool==='node'&&selId){ const s=project.shapes.find(x=>x.id===selId); if(s){ const idx=s.points.findIndex(q=>dist(q,raw)<22/view.k+8); if(idx>=0){ dragRef.current={mode:'node',start:p,orig:JSON.parse(JSON.stringify(s)),nodeIdx:idx,shapeId:s.id}; return; }
        // click near a segment -> insert a new node there
        let bestSeg=-1,bestD=1e9; let bestPt:Vec=p; for(let i=0;i<s.points.length-1;i++){ const a=s.points[i]!,b=s.points[i+1]!; const dx=b.x-a.x,dy=b.y-a.y; const l2=dx*dx+dy*dy; if(!l2) continue; const t=Math.max(0,Math.min(1,((raw.x-a.x)*dx+(raw.y-a.y)*dy)/l2)); const foot={x:a.x+t*dx,y:a.y+t*dy}; const d=dist(raw,foot); if(d<bestD){bestD=d;bestSeg=i;bestPt=foot;} }
        if(bestSeg>=0&&bestD<12/view.k+4){ update(pr=>({...pr,shapes:pr.shapes.map(x=>x.id===s.id?{...x,points:[...x.points.slice(0,bestSeg+1),bestPt,...x.points.slice(bestSeg+1)]}:x)})); notify('Node added on the segment. Drag it to reshape.'); return; }
      } }
      for(let i=project.shapes.length-1;i>=0;i--){ const s=project.shapes[i]!; const layer=project.layers.find(l=>l.id===s.layerId); if(layer?.locked) continue; if(hitTest(s,p,18/view.k)){
        const nextIds = e.shiftKey ? (selIds.includes(s.id)? selIds.filter(x=>x!==s.id): [...selIds,s.id]) : (s.groupId? project.shapes.filter(x=>x.groupId===s.groupId).map(x=>x.id):[s.id]);
        setSelIds(nextIds);
        if(e.altKey){ const srcs=project.shapes.filter(x=>nextIds.includes(x.id)); const clones=cloneShapesWithOffset(srcs,0,0,uid); update(pr=>({...pr,shapes:[...pr.shapes,...clones]})); setSelIds(clones.map(x=>x.id)); dragRef.current={mode:'move',start:p,orig:JSON.parse(JSON.stringify(clones[0]!)),origAll:Object.fromEntries(clones.map(x=>[x.id,JSON.parse(JSON.stringify(x))])),nodeIdx:-1,shapeId:clones[0]!?.id||'',selIds:clones.map(x=>x.id)}; notify('Duplicated — drag to move the copy (Alt+drag).'); return; }
        dragRef.current={mode:'move',start:p,orig:JSON.parse(JSON.stringify(s)),origAll:Object.fromEntries(project.shapes.filter(x=>nextIds.includes(x.id)).map(x=>[x.id,JSON.parse(JSON.stringify(x))])),nodeIdx:-1,shapeId:s.id,selIds:nextIds}; return; } }
      dragRef.current={mode:'marquee',start:p,orig:null,nodeIdx:-1,shapeId:''}; setMarquee({x1:p.x,y1:p.y,x2:p.x,y2:p.y}); return;
    }
    // drawing tools
    const base={layerId:activeLayer, stroke, strokeWidthMm: project.layers.find(l=>l.id===activeLayer)?.strokeWidthMm||weight, fill, dash:DASHES[dashName]!||''};
    switch(tool){
      case 'line': if(draftPts.length===0) setDraftPts([p]); else { commitShape(makeShape({...base,kind:'line',name:`Line ${project.shapes.length+1}`,points:[draftPts[0]!,p]})); setDraftPts([]); } break;
      case 'rect': if(draftPts.length===0) setDraftPts([p]); else { commitShape(makeShape({...base,kind:'rect',name:'Rectangle',points:[draftPts[0]!,p]})); setDraftPts([]); } break;
      case 'circle': if(draftPts.length===0) setDraftPts([p]); else { const r=dist(draftPts[0]!,p); commitShape(makeShape({...base,kind:'circle',name:'Circle',points:[draftPts[0]!,{x:r,y:0}]})); setDraftPts([]); } break;
      case 'measure' as any: if(draftPts.length===0) setDraftPts([p]); else { const len=dist(draftPts[0]!,p); notify(`Distance: ${len.toFixed(0)} mm (${(len/1000).toFixed(3)} m · ${(len/25.4/12).toFixed(2)} ft)`); setDraftPts([]); } break;
      case 'ellipse': if(draftPts.length===0) setDraftPts([p]); else { commitShape(makeShape({...base,kind:'ellipse',name:'Ellipse',points:[draftPts[0]!,p]})); setDraftPts([]); } break;
      case 'dimension': if(draftPts.length===0) setDraftPts([p]); else { const len=dist(draftPts[0]!,p); commitShape(makeShape({...base,kind:'dimension',layerId:'dimensions',name:'Dimension',points:[draftPts[0]!,p],text:`${len.toFixed(0)}`,stroke:'#b45309'})); setDraftPts([]); } break;
      case 'wall': if(draftPts.length===0) setDraftPts([p]); else { const layerId=project.layers.some(l=>l.id==='walls')?'walls':activeLayer; commitShape(makeShape({...base,kind:'polygon',layerId,name:'Wall '+Math.round(dist(draftPts[0]!,p))+' mm long',points:wallPolygonPoints(draftPts[0]!,p,wallT),fill:'url(#hatch-concrete)',strokeWidthMm:0.5})); setDraftPts([]); } break;
      case 'angledim': { const np=[...draftPts,p]; if(np.length<3){ setDraftPts(np); break; } const deg=angleDegAt(np[0]!,np[1]!,np[2]!); commitShape(makeShape({...base,kind:'angular',layerId:'dimensions',name:'Angle '+deg.toFixed(1)+'°',points:[np[0]!,np[1]!,np[2]!],text:deg.toFixed(1)+'°',stroke:'#b45309'})); setDraftPts([]); } break;
      case 'text': { const s=makeShape({...base,kind:'text',layerId:'text',name:'Text',points:[p,{x:p.x+80,y:p.y}],text:'New text'}); commitShape(s); } break;
      case 'hatch': {
        if(draftPts.length===0){ const tgt=findHatchTarget(project.shapes,p); if(tgt){ const pat=`url(#${hatchPat})`; update(pr=>({...pr,shapes:pr.shapes.map(x=>x.id===tgt.id?{...x,kind:'hatch' as const,fill:pat}:x)})); setSelId(tgt.id); notify(`Hatched “${tgt.name}” with ${hatchPat.replace('hatch-','')} pattern. Click inside another closed shape to hatch it too.`); break; } }
        setDraftPts(prev=>[...prev,p]); break; }
      case 'polyline': case 'polygon': case 'bezier': case 'leader': setDraftPts(prev=>[...prev,p]); break;
      case 'arc': { const np=[...draftPts,p]; setDraftPts(np); if(np.length===3){ const c=np[0]!,r=dist(c,np[1]!); commitShape(makeShape({...base,kind:'arc',name:'Arc',points:[c,{x:r,y:0},np[1]!,np[2]!]})); setDraftPts([]); } } break;
      case 'freehand': case 'pencil': { strokeStartRef.current=Date.now(); dragRef.current={mode:'freehand',start:p,orig:null,nodeIdx:-1,shapeId:''}; setDraftPts([p]); } break;
    }
  };
  const onMove=(e:React.PointerEvent)=>{
    if(pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointersRef.current.size>=2&&pinchRef.current){ const pts=[...pointersRef.current.values()]; const d=Math.hypot(pts[0]!.x-pts[1]!.x,pts[0]!.y-pts[1]!.y); const cx=(pts[0]!.x+pts[1]!.x)/2, cy=(pts[0]!.y+pts[1]!.y)/2; const pr=pinchRef.current; if(pr.d>0&&d>0){ const svg=svgRef.current; const rect=svg?.getBoundingClientRect(); const scale=(rect? rect.width/ (1600/Math.max(0.05,view.k)) : 1); setView(v=>{ const nk=Math.max(0.05,Math.min(8,v.k*(d/pr.d))); return {x:v.x+(cx-pr.cx)/Math.max(0.05,v.k)*0.6, y:v.y+(cy-pr.cy)/Math.max(0.05,v.k)*0.6, k:nk}; }); } pinchRef.current={d,cx,cy}; return; }
    const raw=toWorld(e); let p=snapped(raw); if(tool==='pencil') p=raw; setCursor(p);
    if(e.pointerType==='touch' && ((dragRef.current && ['node','move','transform','rotate'].includes(dragRef.current.mode)) || draftPts.length>0)) setLoupe({cx:e.clientX,cy:e.clientY,wx:p.x,wy:p.y});
    { const sk=snapKind; if(sk && sk!==prevSnapRef.current){ prevSnapRef.current=sk; try{ navigator.vibrate?.(10); }catch{} } if(!sk) prevSnapRef.current=''; }
    const drag=dragRef.current;
    if(drag?.mode==='pan'){ setView(v=>({...v,x:v.x+(raw.x-drag.start.x),y:v.y+(raw.y-drag.start.y)})); drag.start=raw; return; }
    if((drag?.mode==='transform'||drag?.mode==='rotate')&&drag.origAll&&drag.center){
      const c=drag.center; const origAll=drag.origAll; const ids=drag.selIds||Object.keys(origAll);
      if(drag.mode==='rotate'){ let dAng=Math.atan2(p.y-c.y,p.x-c.x)-(drag.startAng||0); if(e.shiftKey){ const step=Math.PI/4; dAng=Math.round(dAng/step)*step; } const deg=dAng*180/Math.PI; live(pr=>({...pr,shapes:pr.shapes.map(sh=>{ const o=origAll[sh.id]!; if(!o) return sh; return {...sh,points:rotatePts(o.points,deg,c)}; })})); }
      else { const oc=drag.origCorner||c; const opp={x: oc.x===c.x? oc.x : (Math.abs(oc.x-c.x)<1? c.x : 2*c.x-oc.x), y: oc.y===c.y? oc.y : (Math.abs(oc.y-c.y)<1? c.y : 2*c.y-oc.y)};
        let sx=(p.x-opp.x)/Math.max(1e-9,(oc.x-opp.x)||1e-9), sy=(p.y-opp.y)/Math.max(1e-9,(oc.y-opp.y)||1e-9);
        const hnd=drag.handle||'se';
        if(e.altKey||e.metaKey){ const m=(Math.abs(sx)+Math.abs(sy))/2; sx=m; sy=m; }
        else if(e.shiftKey && hnd.length===2){ const m=(Math.abs(sx)+Math.abs(sy))/2; sx=Math.sign(sx||1)*m; sy=Math.sign(sy||1)*m; }
        if(!hnd.includes('e')&&!hnd.includes('w')) sx=1; if(!hnd.includes('n')&&!hnd.includes('s')) sy=1;
        if(hnd==='n'||hnd==='s') sx=1; if(hnd==='e'||hnd==='w') sy=1;
        live(pr=>({...pr,shapes:pr.shapes.map(sh=>{ const o=origAll[sh.id]!; if(!o) return sh; return {...sh,points:o.points.map(q=>({x:opp.x+(q.x-opp.x)*sx, y:opp.y+(q.y-opp.y)*sy}))}; })}));
      }
      return; }
    if(drag?.mode==='move'&&drag.orig){ const dx=p.x-drag.start.x, dy=p.y-drag.start.y; const ids=drag.selIds&&drag.selIds.length?drag.selIds:[drag.shapeId]; live(pr=>({...pr,shapes:pr.shapes.map(s=>{ if(!ids.includes(s.id)) return s; const o=drag.origAll?.[s.id]||drag.orig!; return {...s,points:o.points.map(q=>({x:q.x+dx,y:q.y+dy}))}; })})); return; }
    if(drag?.mode==='node'&&drag.orig){ live(pr=>({...pr,shapes:pr.shapes.map(s=>{ if(s.id!==drag.shapeId) return s; const pts=s.points.map((q,i)=> i===drag.nodeIdx? {...p}:q); return {...s,points:pts}; })})); return; }
    if(drag?.mode==='marquee'){ setMarquee(m=> m? {...m,x2:p.x,y2:p.y}: {x1:drag.start.x,y1:drag.start.y,x2:p.x,y2:p.y}); return; }
    if(drag?.mode==='eraser'){ if(dist(p,drag.start)>14/view.k){ drag.start=p; for(let i2=project.shapes.length-1;i2>=0;i2--){ if(hitTest(project.shapes[i2]!,p,18/view.k)){ const id2=project.shapes[i2]!.id; update(pr=>({...pr,shapes:pr.shapes.filter(x=>x.id!==id2)})); break; } } } return; }
    if(drag?.mode==='freehand'){ setDraftPts(prev=> prev.length===0||dist(prev[prev.length-1]!,p)>(tool==='pencil'?4:2)? [...prev,p]:prev); return; }
  };
  const onUp=(e:React.PointerEvent)=>{
    if(longPressRef.current) clearTimeout(longPressRef.current);
    pointersRef.current.delete(e.pointerId); if(pointersRef.current.size<2) pinchRef.current=null;
    if(pointersRef.current.size===0&&tapRef.current){ const tap=tapRef.current; tapRef.current=null; const act=fingerTapAction(tap.count||2, Date.now()-tap.t); if(act==='undo'){ onUndo?.(); notify('Undone (two-finger tap).'); } else if(act==='redo'){ onRedo?.(); notify('Redone (three-finger tap).'); } }
    const drag=dragRef.current; dragRef.current=null; if(drag?.mode==='move'||drag?.mode==='node'||drag?.mode==='transform'||drag?.mode==='rotate') commitLive?.('transform');
    if(drag?.mode==='marquee'&&marquee){ const hits=shapesInMarquee(project.shapes,marquee); const ids=hits.map(x=>x.id); setSelIds(e.shiftKey? [...new Set([...selIds,...ids])] : ids); if(ids.length) notify(ids.length+' shape(s) selected. Drag to move them together.'); setMarquee(null); }
    setLoupe(null);
    if(drag?.mode==='freehand'&&draftPts.length>3&&(Date.now()-strokeStartRef.current>=40||draftPts.length>14)){ const base={layerId:activeLayer,stroke,strokeWidthMm:weight,fill:'none',dash:''}; const pts = tool==='pencil'? chaikin(draftPts,2) : douglasPeucker(draftPts,1); commitShape(makeShape({...base,kind:'path',name: tool==='pencil'?'Pencil sketch':'Freehand',points:pts})); }
    setDraftPts(prev=> drag?.mode==='freehand'? []:prev);
  };
  const fitView=()=>{ const pts=project.shapes.flatMap(sh=>sh.points); if(pts.length<2) return; const b=bbox(pts); const w=Math.max(200,b.x2-b.x1), h=Math.max(200,b.y2-b.y1); const k=Math.max(0.02,Math.min(2.5,Math.min(1500/w,920/h))); setView({x:b.x1-w*0.06,y:b.y1-h*0.06,k}); };
  const onDouble=()=>{ if(!draftPts.length&&tool==='select'){ for(let i=project.shapes.length-1;i>=0;i--){ const sh=project.shapes[i]!; if(sh.kind==='text'&&hitTest(sh,cursor,20/view.k)){ setSelId(sh.id); setInspectorOpen(true); setTimeout(()=>{ document.getElementById('draw-text-edit')?.focus(); },60); notify('Editing text — type in the Properties panel.'); return; } } }
    if(!draftPts.length&&(tool==='select'||tool==='pan')){ const hitAny=project.shapes.some(sh=>hitTest(sh,cursor,20/view.k)); if(!hitAny){ fitView(); } return; }
    if(tool==='node'&&sel){ const idx=sel.points.findIndex(q=>dist(q,cursor)<16/Math.max(0.2,view.k)); if(idx>=0&&sel.points.length>2){ mutateSel(x=>({...x,points:x.points.filter((_,i)=>i!==idx)})); notify('Node deleted. Undo to restore.'); return; } }
    if(['polyline','polygon','bezier','leader','hatch'].includes(tool)&&draftPts.length>=2){ const base={layerId:activeLayer,stroke,strokeWidthMm:weight,fill: tool==='hatch'?`url(#${hatchPat})`:(tool==='polygon'?fill:'none'),dash:DASHES[dashName]!||''}; const kind= tool==='polygon'?'polygon': tool==='hatch'?'hatch': tool==='leader'?'leader':'polyline'; if(tool==='bezier'){ commitShape(makeShape({...base,kind:'path',name:'Bezier path',points:draftPts})); } else commitShape(makeShape({...base,kind:kind as any,name:kind,points:draftPts,text: tool==='leader'?'Note':undefined})); setDraftPts([]); } };
  const onWheel=(e:React.WheelEvent)=>{ const f=e.deltaY<0?1.12:0.89; setView(v=>({x:v.x* f,y:v.y*f,k:Math.max(0.05,Math.min(8,v.k*f))})); };

  const mutateSel=(fn:(s:Shape)=>Shape)=>{ if(!selIds.length) return; update(p=>({...p,shapes:p.shapes.map(s=>selIds.includes(s.id)?fn(s):s)})); };
  const delSel=()=>{ if(!selIds.length) return; const n=selIds.length; update(p=>({...p,shapes:p.shapes.filter(s=>!selIds.includes(s.id))})); setSelIds([]); notify(`${n} shape(s) deleted. Undo to restore.`); };
  const dupSel=()=>{ if(!selIds.length) return; const srcs=project.shapes.filter(x=>selIds.includes(x.id)); const copies=srcs.map(x=>makeShape({...x,id:uid(),name:x.name+' copy',points:x.points.map(q=>({x:q.x+100,y:q.y+100}))})); update(p=>({...p,shapes:[...p.shapes,...copies]})); setSelIds(copies.map(c=>c.id)); notify(`Duplicated ${copies.length} shape(s).`); };
  const copySel=()=>{ if(!selIds.length) return notify('Select a shape first (Shift-click adds more).'); clipboardRef.current=JSON.parse(JSON.stringify(project.shapes.filter(x=>selIds.includes(x.id)))); notify(`Copied ${clipboardRef.current.length} shape(s) — Ctrl+V or Paste to place them.`); };
  const pasteSel=()=>{ if(!clipboardRef.current.length) return notify('Clipboard is empty — Copy something first.'); const pasted=cloneShapesWithOffset(clipboardRef.current,150,150,uid); update(pr=>({...pr,shapes:[...pr.shapes,...pasted]})); setSelIds(pasted.map(x=>x.id)); notify(`Pasted ${pasted.length} shape(s). Drag to position.`); };
  const groupSel=()=>{ if(selIds.length<2) return notify('Select at least 2 shapes (Shift-click adds shapes) to group them.'); const gid=uid(); update(p=>({...p,shapes:p.shapes.map(x=>selIds.includes(x.id)?{...x,groupId:gid}:x)})); notify('Grouped — clicking any one now selects the whole group.'); };
  const ungroupSel=()=>{ update(p=>({...p,shapes:p.shapes.map(x=>selIds.includes(x.id)?{...x,groupId:undefined}:x)})); notify('Ungrouped.'); };
  const transformSel=(kind:string)=>{ if(!sel) return; const b=bbox(sel.points); const c={x:(b.x1+b.x2)/2,y:(b.y1+b.y2)/2};
    if(kind==='rotate') mutateSel(s=>({...s,points:rotatePts(s.points,15,c)}));
    if(kind==='mirrorV') mutateSel(s=>({...s,points:mirrorPts(s.points,'v',c)}));
    if(kind==='mirrorH') mutateSel(s=>({...s,points:mirrorPts(s.points,'h',c)}));
    if(kind==='scale') mutateSel(s=>({...s,points:scalePts(s.points,1.25,c)}));
    if(kind==='offset') mutateSel(s=>({...s,points:offsetPolyline(s.points,100)}));
    if(kind==='simplify'){ (async()=>{ const w=await simplifyPointsWasm(sel.points,3); mutateSel(x=>({...x,points: w&&w.length>=2? w : douglasPeucker(sel.points,3)})); notify(w?`Simplified with Rust/WASM kernel (${sel.points.length} → ${w.length} points).`:'Simplified (TypeScript fallback — WASM unavailable here).'); })(); }
    if(kind==='join') notify('Join: select a polyline and use Node tool to extend points, or draw a new polyline over the gap.');
  };
  const trimSel=()=>{ if(!sel) return; const others=project.shapes.filter(o=>o.id!==sel.id).map(o=>o.points); const cut=trimPath(sel.points,others); if(!cut) return notify('Trim: no crossing line found — draw another shape crossing this one, then Trim. Nothing changed.'); mutateSel(x=>({...x,points:cut})); notify('Trimmed at the crossing line. Undo to restore.'); };
  const extendSel=()=>{ if(!sel) return; const others=project.shapes.filter(o=>o.id!==sel.id).map(o=>o.points); const ext=extendPath(sel.points,others); if(!ext) return notify('Extend: the last segment direction does not meet another shape. Nothing changed.'); mutateSel(x=>({...x,points:ext})); notify('Extended to the next line. Undo to restore.'); };
  const alignSel=(mode:'left'|'centerX'|'right'|'top'|'middleY'|'bottom')=>{ if(selIds.length<2) return notify('Select at least 2 shapes (Shift-click) to align them.'); const selShapes=project.shapes.filter(x=>selIds.includes(x.id)); const boxes=selShapes.map(x=>bbox(x.points)); const deltas=alignDeltas(boxes,mode); update(pr=>({...pr,shapes:pr.shapes.map(sh=>{ const i=selShapes.findIndex(x=>x.id===sh.id); if(i<0) return sh; const d=deltas[i]!; return {...sh,points:sh.points.map(q=>({x:q.x+d.dx,y:q.y+d.dy}))}; })})); notify('Aligned '+mode+'. Undo to restore.'); };
  const filletSel=()=>{ if(!sel) return; const pts = sel.kind==='rect'? (()=>{ const b=bbox(sel.points); return [{x:b.x1,y:b.y1},{x:b.x2,y:b.y1},{x:b.x2,y:b.y2},{x:b.x1,y:b.y2}]; })() : sel.points; const closed=sel.kind==='rect'||sel.kind==='polygon'||sel.kind==='hatch'; const out=filletPath(pts,Math.max(1,filletR),closed); if(out.length<3) return notify('Fillet needs a path with corners.'); mutateSel(x=>({...x,kind: closed? 'polygon' as const : x.kind, points:out})); notify('Corners filleted at R'+filletR+' mm. Undo to restore.'); };
  const joinSel=()=>{ const ids=selIds.length>=2? selIds: project.shapes.filter(x=>x.id!==sel?.id).slice(0,1).map(x=>x.id); const a=project.shapes.find(x=>x.id===selIds[0]!); const b=project.shapes.find(x=>x.id===(selIds[1]!||ids[0]!)); if(!a||!b||a.id===b.id) return notify('Join: select the path plus one more shape (Shift-click), then Join.'); const merged=joinPaths(a.points,b.points); if(!merged) return notify('Join needs two open paths with at least 2 points each.'); update(p=>({...p,shapes:[...p.shapes.filter(x=>x.id!==a.id&&x.id!==b.id), makeShape({...a,id:uid(),name:a.name+' joined',points:merged})]})); setSelIds([]); notify('Paths joined at their closest ends. Undo to restore.'); };
  const splitSel=()=>{ if(!sel) return; const parts=splitPath(sel.points); if(!parts) return notify('Split needs a path with at least 4 points.'); const s1=makeShape({...sel,id:uid(),name:sel.name+' A',points:parts[0]!}); const s2=makeShape({...sel,id:uid(),name:sel.name+' B',points:parts[1]!}); update(p=>({...p,shapes:[...p.shapes.filter(x=>x.id!==sel.id),s1,s2]})); setSelIds([s1.id,s2.id]); notify('Path split into two at its middle point.'); };
  const ringOf=(sh:Shape): [number,number][][]|null=>{
    const pts = sh.kind==='rect' ? (()=>{ const b=bbox(sh.points); return [[b.x1,b.y1],[b.x2,b.y1],[b.x2,b.y2],[b.x1,b.y2]] as [number,number][]; })()
      : (sh.kind==='polygon'||sh.kind==='hatch'||sh.kind==='path') && sh.points.length>=3 ? sh.points.map(q=>[q.x,q.y] as [number,number]) : null;
    if(!pts) return null;
    const ring=[...pts, pts[0]!] as [number,number][];
    return [ring];
  };
  const booleanOp=async(op:string)=>{
    if(!sel) return notify('Select a closed shape (rectangle/polygon) first.');
    const A=ringOf(sel); if(!A) return notify('Boolean needs a closed shape — rectangles, polygons and hatched regions work. Circles/lines do not.');
    const bb=bbox(sel.points);
    const other=project.shapes.find(o=>{ if(o.id===sel.id) return false; const R=ringOf(o); if(!R) return false; const ob=bbox(o.points); return !(ob.x2<bb.x1||ob.x1>bb.x2||ob.y2<bb.y1||ob.y1>bb.y2); });
    if(!other) return notify('No other closed shape overlaps the selected one. Draw a second rectangle/polygon overlapping it, then try again — nothing was changed.');
    const B=ringOf(other)!;
    try{
      const pc:any=(await import('polygon-clipping')).default;
      const fn = op==='union'? pc.union : op==='intersect'? pc.intersection : pc.difference;
      const res:any = op==='subtract'? fn(A,B) : fn(A,B);
      if(!res||!res.length) return notify(`Boolean ${op} produced no area (shapes may only touch at an edge). Originals kept.`);
      const newShapes=res.flatMap((poly:any,pi:number)=> poly.map((ring:any,ri:number)=> makeShape({kind:'polygon',layerId:sel.layerId,name:`${op} ${pi+1}.${ri+1}`,points:ring.slice(0,-1).map(([x,y]:[number,number])=>({x,y})),stroke:sel.stroke,strokeWidthMm:sel.strokeWidthMm,fill:sel.fill==='none'?'#e2e8f0':sel.fill}))).filter((x:any)=>x.points.length>=3);
      update(p=>({...p,shapes:[...p.shapes.filter(x=>x.id!==sel.id&&x.id!==other.id),...newShapes]}));
      setSelId(newShapes[0]!?.id||null);
      notify(`Boolean ${op} applied: “${sel.name}” ${op} “${other.name}” → ${newShapes.length} shape(s). Undo to restore.`); 
    }catch(e:any){ notify(`Boolean failed (${e?.message||'invalid/self-intersecting polygon'}). Originals kept — simplify the shapes and retry.`); }
  };

  const onKey=(e:React.KeyboardEvent)=>{ const typing=e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement;
    if(!typing && draftPts.length && /^[0-9.]$/.test(e.key)){ setTypedDist(v=>v+e.key); return; }
    if(!typing && e.key==='Enter' && typedDist){ const v=parseFloat(typedDist); setTypedDist(''); if(isFinite(v)&&v>0&&draftPts.length){ const base=draftPts[draftPts.length-1]!; let dx=cursor.x-base.x, dy=cursor.y-base.y; const l=Math.hypot(dx,dy); if(l<1e-6){dx=1;dy=0;}else{dx/=l;dy/=l;} feedPoint({x:base.x+dx*v,y:base.y+dy*v}); notify('Point placed at '+v+' mm (typed distance).'); } return; }
    if(e.key==='Backspace'&&typedDist&&!typing){ setTypedDist(v=>v.slice(0,-1)); return; }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&!typing){ e.preventDefault(); setSelIds(project.shapes.map(x=>x.id)); notify('All shapes selected.'); return; }
    if((e.key==='Delete'||e.key==='Backspace')&&sel && !typing){ e.preventDefault(); delSel(); } if(e.key==='Enter') onDouble(); if(e.key==='Escape'){ setDraftPts([]); setTypedDist(''); setSelId(null); if(blockKind) setBlockKind(null); } };

  const importSvg=async(f:File)=>{ const text=await f.text(); const {paths}=parseSvg(text); if(!paths.length) return notify('No supported paths found in that SVG.'); update(p=>({...p,shapes:[...p.shapes,...paths.map((x,i)=>makeShape({kind:'polyline',layerId:'walls',name:`Imported ${i+1}`,points:x.points}))]})); notify(`Imported ${paths.length} path(s) from SVG.`); };
  const importDxf=async(f:File)=>{ try{ const text=await f.text(); if(!text.includes('ENTITIES')) return notify('That does not look like an ASCII DXF (binary DXF is not supported). Save/export as ASCII DXF from your CAD.'); const res=parseDxf(text); if(!res.shapes.length) return notify('No supported entities found in that DXF.'); const capped=res.shapes.slice(0,2000); const unitNote=res.insunits===1? ' Inches converted to mm (×25.4).': res.insunits===4? ' Units mm.':' Units unspecified — assumed mm.'; update(p=>({...p,shapes:[...p.shapes,...capped.map((d,i)=>makeShape({kind:d.kind as any,layerId:'walls',name:`DXF ${d.kind} ${i+1}`,points:d.points,text:d.text,fill:d.kind==='polygon'?'none':'none'}))]})); notify(`Imported ${capped.length} DXF entit${capped.length===1?'y':'ies'} (skipped ${res.skipped}).${unitNote} DXF Y-up was flipped to drawing Y-down.`); }catch(e:any){ notify(`DXF import failed: ${e?.message||e}`); } };
  const exportSvg=()=>{ const svg=shapesToSvg(visibleShapes,2000,1400,project.name); const b=new Blob([svg],{type:'image/svg+xml'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${project.name.replace(/\s+/g,'-')}.svg`; a.click(); };

  // hatch defs for fill preview
  const hatchUrl = (s:Shape)=> s.fill && s.fill.startsWith('url(#') ? s.fill : (s.kind==='hatch' ? 'url(#hatch-concrete)' : s.fill);

  const _pick=(tid:Tool)=>{ setTool(tid); setDraftPts([]); setOpenGroup(null); try{ navigator.vibrate?.(8);}catch{} };
  const previewDraft: Shape|null = tool==='wall'&&draftPts.length===1 ? makeShape({kind:'polygon', points:wallPolygonPoints(draftPts[0]!,cursor,wallT), stroke:'#f59e0b', strokeWidthMm:0.5, layerId:activeLayer, fill:'url(#hatch-concrete)'})
    : tool==='angledim'&&draftPts.length>=2 ? makeShape({kind:'angular', points:[draftPts[0]!,draftPts[1]!,cursor], stroke:'#f59e0b', strokeWidthMm:0.5, layerId:activeLayer, text:angleDegAt(draftPts[0]!,draftPts[1]!,cursor).toFixed(1)+'°'})
    : draftPts.length>1 ? makeShape({kind: tool==='hatch'?'hatch': tool==='polygon'?'polygon':'polyline', points:[...draftPts,cursor], stroke:'#f59e0b', strokeWidthMm:0.5, layerId:activeLayer}) : null;

  const vbW=1600/view.k, vbH=1000/view.k;

  return (
    <div tabIndex={0} onKeyDown={onKey} aria-label="Vector studio canvas" className="draw-root">
 {(tool==='wall'||tool==='angledim'||blockKind||tool==='fill'||tool==='hatch') && <div className="toolbar no-print" style={{marginBottom:10,padding:'8px 12px'}} role="region" aria-label="Active placement options">
        {(tool==='fill'||tool==='hatch') && <><span className="muted small" style={{fontWeight:700}}>Poché presets — tap inside a closed wall or room:</span><button className="btn small secondary" onClick={()=>{ setTool('fill'); setFillColor('#111827'); notify('Solid poché armed — tap inside a closed wall polygon or room loop to fill it black.'); }}>⬛ Solid poché</button><button className="btn small secondary" onClick={()=>{ setTool('hatch'); notify('45° hatch armed — tap inside a closed wall or room to hatch it.'); }}>▦ 45° hatch</button><button className="btn small secondary" onClick={()=>{ setTool('fill'); setFillColor('#bfd4de'); notify('Pale wash armed — tap inside a closed shape for a light watercolor-style wash.'); }}>💧 Pale wash</button></>}
        {tool==='wall' && <><span className="muted small" style={{fontWeight:700}}>🧱 Wall thickness</span><label style={{margin:0}}>Thickness<select aria-label="Wall thickness in millimetres" value={wallT} onChange={e=>setWallT(+e.target.value)} style={{width:110,marginLeft:6}}>{[100,115,200,230,300].map(t2=><option key={t2} value={t2}>{t2} mm{t2===200?' (external)':t2===100?' (internal)':''}</option>)}</select></label><span className="muted small">Tap start → tap end. Walls land on the Walls layer as a filled polygon. To add an opening: pick a Door/Window block (▦ Blocks), then tap ON the wall — the opening is punched and the block aligns to the wall automatically.</span></>}
        {tool==='angledim' && <span className="muted small" style={{fontWeight:700}}>∠ Angle: step {(draftPts.length+1)}/3 — {draftPts.length===0?'tap the vertex':draftPts.length===1?'tap a point on edge 1':'tap a point on edge 2'}</span>}
        {blockKind && <><span className="muted small" style={{fontWeight:700}}>Placing: {BLOCK_DEFS.find(b=>b.kind===blockKind)?.label} — tap the canvas to insert (snaps to grid/endpoints)</span><button className="btn small danger" onClick={()=>setBlockKind(null)}>Cancel (Esc)</button></>}
      </div>}
      <div className="vec-grid vec-area">
        <div className="canvas-wrap draw-canvas">
                <div className="primary-strip no-print" role="toolbar" aria-label="Studio dock — drawing tools">
        <span style={{position:'relative',display:'inline-block'}}>
          <button className={`icon-btn ${(tool==='select'||tool==='node'||tool==='pan'||tool==='eraser')?'active':''}`} style={{minHeight:52}} onClick={()=>setOpenGroup(openGroup==='select'?null:'select')} aria-expanded={openGroup==='select'} aria-haspopup="menu" title="Select / Edit — move, reshape, pan, erase, modify">↖ Select ▾</button>
          {openGroup==='select' && <span className="flyout-menu" role="menu" onMouseLeave={()=>setOpenGroup(null)}>
            {(['select','node','pan','eraser'] as Tool[]).map(tid=>{ const ft=TOOLS.find(x=>x.id===tid)!; const sc=TOOL_KEYS[tid]||''; return <button key={tid} className={`flyout-item ${tool===tid?'active':''}`} onClick={()=>_pick(tid)}><span aria-hidden>{ft.icon}</span>{tr('tool.'+tid)}{sc && <span className="flyout-key">{sc}</span>}</button>; })}
            <span className="tool-group-label" aria-hidden>Modify selection</span>
            {([['Rotate +15°','rotate'],['Mirror ↔','mirrorV'],['Mirror ↕','mirrorH'],['Offset','offset'],['Trim at crossing','trim'],['Extend to line','extend'],['Join paths','join'],['Split path','split']] as [string,string][]).map(([lab,act])=>(
              <button key={act} className="flyout-item" onClick={()=>{ setOpenGroup(null); if(act==='trim') trimSel(); else if(act==='extend') extendSel(); else if(act==='join') joinSel(); else if(act==='split') splitSel(); else transformSel(act); }}>{lab}</button>))}
          </span>}
        </span>
        <span style={{position:'relative',display:'inline-block'}}>
          <button className={`icon-btn ${(tool==='wall'||blockKind==='door'||blockKind==='doorDouble'||blockKind==='window')?'active':''}`} style={{minHeight:52}} onClick={()=>setOpenGroup(openGroup==='wall'?null:'wall')} aria-expanded={openGroup==='wall'} aria-haspopup="menu" title="Wall & Openings — wall tool + door/window blocks (tap a wall to punch)">🧱 Wall ▾</button>
          {openGroup==='wall' && <span className="flyout-menu" role="menu" onMouseLeave={()=>setOpenGroup(null)}>
            <button className={`flyout-item ${tool==='wall'?'active':''}`} onClick={()=>_pick('wall')}><span aria-hidden>🧱</span>Wall tool<span className="flyout-key">W</span></button>
            <span className="tool-group-label" aria-hidden>Openings — tap ON a wall to punch</span>
            {BLOCK_DEFS.filter(bd=>['door','doorDouble','window'].includes(bd.kind)).map(bd=>(
              <button key={bd.kind} className={`flyout-item ${blockKind===bd.kind?'active':''}`} aria-pressed={blockKind===bd.kind} onClick={()=>{ setBlockKind(blockKind===bd.kind? null: bd.kind); setOpenGroup(null); }}><span aria-hidden>{bd.icon}</span>{bd.label}<span className="muted small">{bd.hint}</span></button>))}
          </span>}
        </span>
        <span style={{position:'relative',display:'inline-block'}}>
          <button className={`icon-btn ${(['line','polyline','rect','circle','ellipse','polygon','arc','bezier','pencil','freehand'] as string[]).includes(tool)?'active':''}`} style={{minHeight:52}} onClick={()=>setOpenGroup(openGroup==='pen'?null:'pen')} aria-expanded={openGroup==='pen'} aria-haspopup="menu" title="Pen & Shapes">✎ {(['line','polyline','rect','circle','ellipse','polygon','arc','bezier','pencil','freehand'] as Tool[]).includes(tool)? tr('tool.'+tool) : 'Pen & Shapes'} ▾</button>
          {openGroup==='pen' && <span className="flyout-menu" role="menu" onMouseLeave={()=>setOpenGroup(null)}>
            {(['line','polyline','rect','circle','ellipse','polygon','arc','bezier','pencil','freehand'] as Tool[]).map(tid=>{ const ft=TOOLS.find(x=>x.id===tid)!; const sc=TOOL_KEYS[tid]||''; return <button key={tid} className={`flyout-item ${tool===tid?'active':''}`} onClick={()=>_pick(tid)}><span aria-hidden>{ft.icon}</span>{tr('tool.'+tid)}{sc && <span className="flyout-key">{sc}</span>}</button>; })}
          </span>}
        </span>
        <span style={{position:'relative',display:'inline-block'}}>
          <button className={`icon-btn ${(tool==='hatch'||tool==='fill'||['stairU','stairL','wc','basin','tree','person'].includes(blockKind||''))?'active':''}`} style={{minHeight:52}} onClick={()=>setOpenGroup(openGroup==='entourage'?null:'entourage')} aria-expanded={openGroup==='entourage'} aria-haspopup="menu" title="Entourage & Poché — hatch, fill, stairs, sanitary, trees, people, north arrow">🌳 Entourage ▾</button>
          {openGroup==='entourage' && <span className="flyout-menu" role="menu" onMouseLeave={()=>setOpenGroup(null)}>
            <button className={`flyout-item ${tool==='hatch'?'active':''}`} onClick={()=>_pick('hatch')}><span aria-hidden>▦</span>Hatch (tap inside)</button>
            <button className={`flyout-item ${tool==='fill'?'active':''}`} onClick={()=>_pick('fill')}><span aria-hidden>⬛</span>Poché fill (tap inside)</button>
            <span className="tool-group-label" aria-hidden>Stamps — tap canvas to place</span>
            {BLOCK_DEFS.filter(bd=>['stairU','stairL','wc','basin','tree','person'].includes(bd.kind)).map(bd=>(
              <button key={bd.kind} className={`flyout-item ${blockKind===bd.kind?'active':''}`} aria-pressed={blockKind===bd.kind} onClick={()=>{ setBlockKind(blockKind===bd.kind? null: bd.kind); setOpenGroup(null); }}><span aria-hidden>{bd.icon}</span>{bd.label}<span className="muted small">{bd.hint}</span></button>))}
            <button className="flyout-item" onClick={()=>{ setOpenGroup(null); const cx=view.x+vbW/2, cy=view.y+vbH/2; commitShape(makeShape({kind:'polyline',layerId:'annotations',name:'North arrow',points:[{x:cx,y:cy-300},{x:cx+90,y:cy-560},{x:cx,y:cy-430},{x:cx-90,y:cy-560},{x:cx,y:cy-300}],stroke:'#111827',strokeWidthMm:0.5,fill:'none'})); notify('North arrow stamped at the centre of your view — drag to move it, rotate with the handle.'); }}><span aria-hidden>🧭</span>North arrow stamp</button>
          </span>}
        </span>
        <span style={{position:'relative',display:'inline-block'}}>
          <button className={`icon-btn ${(['dimension','angledim','text','leader','measure'] as string[]).includes(tool)?'active':''}`} style={{minHeight:52}} onClick={()=>setOpenGroup(openGroup==='dim'?null:'dim')} aria-expanded={openGroup==='dim'} aria-haspopup="menu" title="Dimension & Text">↔ {(['dimension','angledim','text','leader','measure'] as Tool[]).includes(tool)? tr('tool.'+tool) : 'Dimension/Text'} ▾</button>
          {openGroup==='dim' && <span className="flyout-menu" role="menu" onMouseLeave={()=>setOpenGroup(null)}>
            {(['dimension','angledim','text','leader','measure'] as Tool[]).map(tid=>{ const ft=TOOLS.find(x=>x.id===tid)!; const sc=TOOL_KEYS[tid]||''; return <button key={tid} className={`flyout-item ${tool===tid?'active':''}`} onClick={()=>_pick(tid)}><span aria-hidden>{ft.icon}</span>{tr('tool.'+tid)}{sc && <span className="flyout-key">{sc}</span>}</button>; })}
          </span>}
        </span>
        <button className="icon-btn" style={{minHeight:52}} onClick={()=>setMoreOpen(v=>!v)} aria-expanded={moreOpen} title="All tools + canvas settings (layer, weight, scale, snap)">⋯ More</button>
        <span className="spacer"/>
        <button className={`icon-btn ${inspectorOpen?'active':''}`} style={{minHeight:52}} onClick={()=>setInspectorOpen(v=>!v)} aria-pressed={inspectorOpen} title="Properties panel">☰ Properties</button>
      </div>
      {moreOpen && <div className="toolbar draw-toolbar more-sheet draw-more no-print" role="toolbar" aria-label="All drawing tools">
        {favTools.length>0 && <div className="row wrap no-print" style={{marginBottom:8}} aria-label="Favourite tools"><strong className="muted small">★ Favourites:</strong>{favTools.map(fid=>{ const ft=TOOLS.find(x=>x.id===fid); if(!ft) return null; return <button key={fid} className={`btn small ${tool===fid?'':'secondary'}`} onClick={()=>setTool(ft.id)}>{ft.icon} {tr('tool.'+ft.id)}</button>; })}</div>}
        {TOOLS.filter(t=> mode==='advanced' || ['select','line','rect','circle','ellipse','pencil','eraser','fill','join','text','measure','wall'].includes(t.id) || mode!=='beginner').map((t,ti,arr)=>{ const grp=TOOL_GROUP[t.id]!||''; const prevGrp=ti>0? (TOOL_GROUP[arr[ti-1]!.id]||''):''; return (<>{grp!==prevGrp && <span className="tool-group-label" aria-hidden>{grp}</span>}
          <span key={t.id} style={{display:'inline-flex',gap:2}}><button className={`icon-btn ${tool===t.id?'active':''}`} title={`${t.label} — ${t.hint}`} aria-pressed={tool===t.id} onClick={()=>{ setTool(t.id); setDraftPts([]); try{ navigator.vibrate?.(8); }catch{} }}>{t.icon} {tr('tool.'+t.id)}</button><button className="icon-btn" style={{padding:'7px 8px'}} aria-label={`Favourite ${t.label}`} aria-pressed={favTools.includes(t.id)} title={favTools.includes(t.id)?'Remove from favourites':'Add to favourites ★'} onClick={()=>toggleFav(t.id)}>{favTools.includes(t.id)?'★':'☆'}</button></span></>); })}
        <span className="spacer"/>
        <label style={{margin:0}}>Layer
          <select aria-label="Active layer" value={activeLayer} onChange={e=>setActiveLayer(e.target.value)} style={{width:140,marginLeft:6}}>{project.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
        </label>
        <label style={{margin:0}}>Weight
          <select aria-label="Line weight" value={weight} onChange={e=>setWeight(+e.target.value)} style={{width:90,marginLeft:6}}>{LINE_WEIGHTS.map(w=><option key={w} value={w}>{w} mm</option>)}</select>
        </label>
        <span className="row" style={{gap:4}} role="group" aria-label="Visual line weight preview (true relative thickness)">
          {([['Proj',0.18,2],['Vis',0.5,5],['Cut',0.7,9]] as [string,number,number][]).map(([lab,wv,px])=>(
            <button key={lab} className={`icon-btn ${weight===wv?'active':''}`} style={{display:'flex',flexDirection:'column',alignItems:'center',gap:3,minWidth:54}} onClick={()=>setWeight(wv)} title={`${lab} ${wv} mm`} aria-pressed={weight===wv}><span style={{display:'block',width:34,height:Math.max(1.5,px*(wv/0.5)*0.9),background:'currentColor'}}/><span style={{fontSize:10,lineHeight:1}}>{lab} {wv}</span></button>))}
        </span>
        <input aria-label="Stroke colour" type="color" value={stroke} onChange={e=>setStroke(e.target.value)} style={{width:44,padding:2}} title="Stroke colour"/>
        <input aria-label="Fill colour" type="color" value={fillColor} onChange={e=>setFillColor(e.target.value)} style={{width:44,padding:2}} title="Fill colour (Fill tool bucket)"/>
        <select aria-label="Drawing scale" value={project.scale} onChange={e=>update(p=>({...p,scale:e.target.value}))} style={{width:92}} title="Drawing scale (paper = real / denominator)">{['1:1','1:2','1:5','1:10','1:20','1:50','1:100','1:200','1:500'].map(sc=><option key={sc}>{sc}</option>)}</select>
        <select aria-label="Angle lock" value={angleLock} onChange={e=>setAngleLock(e.target.value as any)} style={{width:120,borderColor: angleLock!=='off'?'var(--accent)':'',background: angleLock!=='off'?'var(--accent-soft)':''}} title="Lock angles to horizontal/vertical or 45 degrees from the last point"><option value="off">Angle: free</option><option value="hv">Angle: H/V lock</option><option value="45">Angle: 45° lock</option></select>
        <span className="row" style={{gap:4}} role="group" aria-label="Numeric coordinate entry">
          <input aria-label="Point X in millimetres" type="number" placeholder="X mm" value={numPt.x} onChange={e=>setNumPt(s2=>({...s2,x:e.target.value}))} style={{width:86}}/>
          <input aria-label="Point Y in millimetres" type="number" placeholder="Y mm" value={numPt.y} onChange={e=>setNumPt(s2=>({...s2,y:e.target.value}))} style={{width:86}}/>
          <button className="btn small secondary" onClick={()=>{ const x=parseFloat(numPt.x), y=parseFloat(numPt.y); if(!isFinite(x)||!isFinite(y)) return notify('Enter X and Y numbers first.'); const pt={x,y}; setCursor(pt); if(selIds.length&&tool==='select'){ const sel0=project.shapes.find(z=>z.id===selIds[0]!); if(sel0){ const b=bbox(sel0.points); const dx=pt.x-(b.x1+b.x2)/2, dy=pt.y-(b.y1+b.y2)/2; update(pr=>({...pr,shapes:pr.shapes.map(z=>selIds.includes(z.id)?{...z,points:z.points.map(q=>({x:q.x+dx,y:q.y+dy}))}:z)})); notify('Selection moved to that centre point.'); return; } } setDraftPts(prev=>[...prev,pt]); notify(`Point (${x}, ${y}) set — click the next point visually to finish the shape.`); }}>Set point / move here</button>
        </span>
        <select aria-label="Line pattern" value={dashName} onChange={e=>setDashName(e.target.value)} style={{width:120}}>{Object.keys(DASHES).map(d=><option key={d}>{d}</option>)}</select>
        {tool==='hatch' && <select aria-label="Hatch pattern for flood pick" value={hatchPat} onChange={e=>setHatchPat(e.target.value)} style={{width:150}} title="Click inside a closed shape to flood-fill it with this pattern">
          {['hatch-brick','hatch-concrete','hatch-earth','hatch-timber','hatch-glass','hatch-stone','hatch-insulation'].map(hp=><option key={hp} value={hp}>{hp.replace('hatch-','')}</option>)}</select>}
      </div>}
          {onPlaceOnSheet && <div className="mode-toggle next-step-pill no-print" role="group" aria-label="Draft or Sheet mode"><button className="active" aria-pressed={true}>Draft</button><button aria-pressed={false} onClick={()=>onPlaceOnSheet()} title="Place on Sheet — layout, title block, print">Sheet →</button></div>}
          {mode==='beginner' && <div className="beginner-dock no-print" role="status"><div className="row wrap" aria-label="Quick tools for beginners">
        {([['pencil','✏️ Pencil'],['eraser','⌫ Eraser'],['line','╱ Line'],['rect','▭ Rectangle'],['circle','○ Circle'],['ellipse','⬯ Ellipse'],['wall','🧱 Wall'],['text','T Text'],['measure','📏 Measure']] as [Tool,string][]).map(([tid,lab])=><button key={tid} className={`icon-btn ${tool===tid?'active':''}`} style={{minHeight:56,fontSize:15}} onClick={()=>setTool(tid)}>{lab}</button>)}
        <button className="icon-btn" style={{minHeight:56,fontSize:15}} onClick={()=>{ setInspectorOpen(true); setTimeout(()=>document.getElementById('block-library')?.scrollIntoView({behavior:'smooth',block:'start'}),60); }}>▦ Blocks</button>
        <button className="btn secondary" style={{minHeight:56}} onClick={onUndo}>↩ Undo</button>
        <button className="btn secondary" style={{minHeight:56}} onClick={onOpenTrace}>📷 Trace a photo</button>
      </div>
      {project.shapes.length<3 && <div className="beginner-newhere"><strong>New here?</strong> <span className="muted">Start easy:</span> <button className="btn small" style={{marginLeft:8}} onClick={()=>{ const cx=view.x+(1600/view.k)/2, cy=view.y+(1000/view.k)/2; commitShape(makeShape({kind:'rect',layerId:'walls',name:'My first room',points:[{x:cx-1500,y:cy-1000},{x:cx+1500,y:cy+1000}],strokeWidthMm:0.5})); notify('Room rectangle added — click it and drag to move, or press Delete to remove.'); }}>Draw a room for me</button> <button className="btn small secondary" onClick={onOpenTrace}>Or trace a photo →</button> <span className="muted small">Tip: type a number while drawing, then Enter, to place a point at an exact distance.</span></div>}</div>}
          {useCanvasLayer && <canvas ref={rasterCanvasRef} data-testid="static-raster" aria-hidden style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}}/>}
          <svg ref={svgRef} viewBox={`${view.x} ${view.y} ${vbW} ${vbH}`} width="100%" height={560} style={{background: useCanvasLayer? 'transparent':'var(--surface)',cursor: tool==='pan'?'grab':'crosshair',height:'100%'}}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={e=>{ pointersRef.current.delete(e.pointerId); if(pointersRef.current.size<2) pinchRef.current=null; if(longPressRef.current) clearTimeout(longPressRef.current); }} onDoubleClick={onDouble} onWheel={onWheel} onContextMenu={e=>{ e.preventDefault(); const w=toWorld(e); for(let i=project.shapes.length-1;i>=0;i--){ if(hitTest(project.shapes[i]!,w,10/view.k)){ setSelId(project.shapes[i]!.id); const r=svgRef.current?.getBoundingClientRect(); setCtxMenu({x:e.clientX-(r?.left||0),y:e.clientY-(r?.top||0),id:project.shapes[i]!.id}); return; } } setCtxMenu(null); }} role="img" aria-label="Drawing canvas">
            <defs>
              <pattern id="gridp" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100" fill="none" stroke="var(--gridline)" strokeWidth="1"/></pattern>
              <pattern id="hatch-brick" width="40" height="20" patternUnits="userSpaceOnUse"><path d="M0 10H40 M20 0V10 M0 20V10 M40 10V20" stroke="#374151" strokeWidth="1" fill="none"/></pattern>
              <pattern id="hatch-concrete" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 0L16 16 M16 0L0 16" stroke="#6b7280" strokeWidth="1"/></pattern>
              <pattern id="hatch-earth" width="24" height="16" patternUnits="userSpaceOnUse"><path d="M0 16L6 4L12 16L18 4L24 16" stroke="#92400e" strokeWidth="1" fill="none"/></pattern>
              <pattern id="hatch-timber" width="20" height="12" patternUnits="userSpaceOnUse"><path d="M0 6H20 M0 12H20" stroke="#b45309" strokeWidth="1"/></pattern>
              <pattern id="hatch-glass" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 16L16 0" stroke="#2563eb" strokeWidth="1"/></pattern>
              <pattern id="hatch-stone" width="28" height="20" patternUnits="userSpaceOnUse"><path d="M0 10L10 0L20 10L28 2 M0 20L8 12L18 20" stroke="#4b5563" strokeWidth="1" fill="none"/></pattern>
              <pattern id="hatch-insulation" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M2 10Q7 2 12 10Q17 18 18 10" stroke="#7c3aed" strokeWidth="1" fill="none"/></pattern>
{visibleShapes.filter(sh=>sh.fill==='gradient').map(sh=><g key={'gd'+sh.id} dangerouslySetInnerHTML={{__html: gradientDef(sh)}}/>)}
              {visibleShapes.some(sh=>sh.shadow) && <g dangerouslySetInnerHTML={{__html: shadowFilterDef()}}/>}
            </defs>
            {showGrid && <rect x={view.x-500} y={view.y-500} width={vbW+1000} height={vbH+1000} fill="url(#gridp)"/>}
            {underlayOn && (()=>{ const pgU=project.pages.find(pg2=>pg2.id===project.activePageId)||project.pages[0]; const imU=pgU? project.images.find(i2=>i2.pageId===pgU.id):undefined; if(!imU) return null; const ptsU=visibleShapes.flatMap(x=>x.points); if(!ptsU.length) return null; const bbU=bbox(ptsU); const padX=(bbU.x2-bbU.x1)*0.02+60, padY=(bbU.y2-bbU.y1)*0.02+60; return <image href={imU.knockoutWhite&&imU.processedDataUrl? imU.processedDataUrl: imU.dataUrl} x={bbU.x1-padX} y={bbU.y1-padY} width={(bbU.x2-bbU.x1)+padX*2} height={(bbU.y2-bbU.y1)+padY*2} opacity={0.35*(imU.opacity??1)} preserveAspectRatio="xMidYMid slice"/>; })()}
{project.layers.filter(l=>l.visible).map(layer=>{ const layerShapes=visibleShapes.filter(x=>x.layerId===layer.id); if(!layerShapes.length) return null; return <g key={layer.id} opacity={layer.opacity??1} style={layer.blendMode&&layer.blendMode!=='normal'?{mixBlendMode:layer.blendMode}:undefined}>
            {layerShapes.map(s=>{
              const b=bbox(s.points); const isSel=selIds.includes(s.id);
              if(useCanvasLayer && !isSel) return null; // static ink lives on the cached canvas
              const effFill = s.kind==='hatch' ? (s.fill && s.fill!=='none'? s.fill:'url(#hatch-concrete)') : s.fill;
              const renderShape={...s, fill:effFill};
              return <g key={s.id}>
                <g dangerouslySetInnerHTML={{__html: shapeToSvg(renderShape,1/view.k*1.6)}} />
                {isSel && <rect x={b.x1-15} y={b.y1-15} width={Math.max(20,b.x2-b.x1+30)} height={Math.max(20,b.y2-b.y1+30)} fill="none" stroke="#B4552D" strokeWidth={2/view.k} strokeDasharray="8 4"/>}
                {isSel && tool==='node' && s.points.map((q,i)=><circle key={i} cx={q.x} cy={q.y} r={16/view.k+5} fill="#fff" stroke="#B4552D" strokeWidth={2/view.k}/>)}
                {(s.kind==='line'||s.kind==='polyline'||s.kind==='path'||s.kind==='arc') && s.points.length>=2 && <g pointerEvents="none">{[s.points[0]!,s.points[s.points.length-1]!].map((q,qi)=><circle key={qi} cx={q.x} cy={q.y} r={(tool==='join'||draftPts.length? 13:8)/view.k+3} fill={(tool==='join'||draftPts.length)? '#B4552D':'#ffffff'} stroke="#B4552D" strokeWidth={2.2/view.k}/>)}</g>}
                {isSel && joinFirst?.id===s.id && <circle cx={(joinFirst.end==='start'? s.points[0]!: s.points[s.points.length-1]!).x} cy={(joinFirst.end==='start'? s.points[0]!: s.points[s.points.length-1]!).y} r={20/view.k+6} fill="none" stroke="#B4552D" strokeWidth={3/view.k}/>}
              </g>;
            })}
            </g>; })}
            {visibleShapes.filter(x=>!project.layers.some(l=>l.id===x.layerId) && (!useCanvasLayer || selIds.includes(x.id))).map(s=>{ const b=bbox(s.points); const isSel=selIds.includes(s.id); const effFill=s.fill; return <g key={s.id}><g dangerouslySetInnerHTML={{__html: shapeToSvg({...s,fill:effFill},1/view.k*1.6)}} />{isSel && <rect x={b.x1-15} y={b.y1-15} width={Math.max(20,b.x2-b.x1+30)} height={Math.max(20,b.y2-b.y1+30)} fill="none" stroke="#B4552D" strokeWidth={2/view.k} strokeDasharray="8 4"/>}</g>; })}
{tool==='select' && selIds.length>0 && (()=>{ const selSh=project.shapes.filter(x=>selIds.includes(x.id)); if(!selSh.length) return null; const bb=bbox(selSh.flatMap(x=>x.points)); const cx=(bb.x1+bb.x2)/2, cy=(bb.y1+bb.y2)/2; const hs:Vec[]=[{x:bb.x1,y:bb.y1},{x:cx,y:bb.y1},{x:bb.x2,y:bb.y1},{x:bb.x2,y:cy},{x:bb.x2,y:bb.y2},{x:cx,y:bb.y2},{x:bb.x1,y:bb.y2},{x:bb.x1,y:cy}]; const rot={x:cx,y:bb.y1-46/view.k-14};
        return <g pointerEvents="none"><rect x={bb.x1} y={bb.y1} width={Math.max(10,bb.x2-bb.x1)} height={Math.max(10,bb.y2-bb.y1)} fill="none" stroke="#B4552D" strokeWidth={1.6/view.k}/><line x1={cx} y1={bb.y1} x2={rot.x} y2={rot.y} stroke="#B4552D" strokeWidth={1.6/view.k}/><circle cx={rot.x} cy={rot.y} r={11/view.k+4} fill="#fff" stroke="#B4552D" strokeWidth={2/view.k}/><text x={rot.x} y={rot.y+5/view.k+2} textAnchor="middle" fontSize={13/view.k+3} fill="#B4552D" fontWeight="700">↻</text>{hs.map((h,i)=><rect key={i} x={h.x-(8/view.k+2)} y={h.y-(8/view.k+2)} width={(8/view.k+2)*2} height={(8/view.k+2)*2} fill="#fff" stroke="#B4552D" strokeWidth={1.8/view.k}/>)}</g>; })()}
            {previewDraft && <g dangerouslySetInnerHTML={{__html: shapeToSvg(previewDraft)}}/>}
            {blockKind && <g pointerEvents="none" opacity="0.9" aria-hidden>{blockShapes(blockKind,cursor).map((bs,bi)=><g key={bi} dangerouslySetInnerHTML={{__html: shapeToSvg(makeShape({kind:bs.kind as Shape['kind'],points:bs.points,text:bs.text,fontSizeMm: bs.kind==='text'?180:undefined,stroke:'#D94E1F',strokeWidthMm:bs.strokeWidthMm,fill:'none',dash:'8 4'}))}}/>)}</g>}
            {draftPts.length>0 && (tool==='line'||tool==='polyline'||tool==='rect'||tool==='dimension'||tool==='measure'||tool==='circle'||tool==='polygon'||tool==='ellipse'||tool==='wall') && (()=>{ const a=draftPts[draftPts.length-1]!; const d=dist(a,cursor); const ang=((Math.atan2(-(cursor.y-a.y),cursor.x-a.x)*180/Math.PI)+360)%360; const label=`${d.toFixed(0)} mm · ${ang.toFixed(0)}° · ${(d/scaleDen).toFixed(1)} on paper`; const fs2=Math.max(28,60/view.k*0.6); return <g pointerEvents="none"><rect x={cursor.x+18/view.k} y={cursor.y-44/view.k} width={label.length*fs2*0.62} height={fs2*1.7} rx={8/view.k} fill="#111827" opacity="0.92"/><text className="dyn-label" x={cursor.x+28/view.k} y={cursor.y-44/view.k+fs2*1.25} fontSize={fs2} fill="#ffffff" fontFamily="Inter,system-ui,sans-serif">{typedDist? typedDist+' mm ⏎' : label}</text></g>; })()}
            {draftPts.length===1 && <circle cx={draftPts[0]!.x} cy={draftPts[0]!.y} r={5/view.k+2} fill="#f59e0b"/>}
            {marquee && <rect x={Math.min(marquee.x1,marquee.x2)} y={Math.min(marquee.y1,marquee.y2)} width={Math.abs(marquee.x2-marquee.x1)} height={Math.abs(marquee.y2-marquee.y1)} fill="rgba(180,85,45,0.10)" stroke="#B4552D" strokeWidth={2/view.k} strokeDasharray={`${10/view.k} ${6/view.k}`}/>}
            {snapKind && <circle cx={cursor.x} cy={cursor.y} r={16/view.k+5} fill="none" stroke="#dc2626" strokeWidth={2/view.k}/>}
          </svg>
          {loupe && (()=>{ const r=svgRef.current?.getBoundingClientRect(); const lx=loupe.cx-(r?.left||0), ly=loupe.cy-(r?.top||0); return <div className="touch-crosshair" style={{left:lx,top:ly}} aria-label={`Snap point ${loupe.wx.toFixed(0)}, ${loupe.wy.toFixed(0)} millimetres`}><span className="dot" aria-hidden/><span className="coord" aria-hidden>{loupe.wx.toFixed(0)}, {loupe.wy.toFixed(0)} mm</span></div>; })()}
{ctxMenu && <div role="menu" style={{position:'absolute',left:ctxMenu.x,top:ctxMenu.y,zIndex:5,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:8,display:'flex',flexDirection:'column',gap:6,minWidth:170}} onPointerDown={e=>e.stopPropagation()}>
            <strong className="small">{project.shapes.find(x=>x.id===ctxMenu.id)?.name||'Shape'}</strong>
            <button className="btn small secondary" onClick={()=>{ setSelId(ctxMenu.id); dupSel(); setCtxMenu(null); }}>Duplicate</button>
            <button className="btn small secondary" onClick={()=>{ setSelId(ctxMenu.id); setTool('node'); setCtxMenu(null); }}>Edit nodes</button>
            <button className="btn small danger" onClick={()=>{ setSelId(ctxMenu.id); setTimeout(delSel,0); setCtxMenu(null); }}>Delete</button>
            <button className="btn small secondary" onClick={()=>setCtxMenu(null)}>Close</button>
          </div>}
          <div className="undo-dock no-print" role="toolbar" aria-label="Quick undo redo">
            <button className="icon-btn small" onClick={onUndo} aria-label="Undo" title="Undo (Ctrl+Z)">↩</button>
            <button className="icon-btn small" onClick={onRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">↪</button>
          </div>
          {(()=>{ const clientW=svgRef.current?.clientWidth||800; const pxPerMm=clientW/Math.max(1,vbW); const cand=[100,250,500,1000,2000,5000,10000]; const seg=cand.reduce((best,c)=> Math.abs(c*pxPerMm-110)<Math.abs(best*pxPerMm-110)? c:best,1000); const segPx=Math.round(seg*pxPerMm); return <div className="no-print" style={{position:'absolute',left:12,bottom:44,zIndex:5,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'6px 10px'}} aria-label={`Scale bar: segment ${seg} millimetres`}>
            <div style={{display:'flex',height:8}}><span style={{width:segPx,background:'#1C1B17',display:'block'}}/><span style={{width:segPx,background:'#fff',border:'1px solid #1C1B17',display:'block'}}/></div>
            <div className="mono" style={{display:'flex',justifyContent:'space-between',fontSize:10,marginTop:3}}><span>0</span><span>{seg>=1000? (seg/1000)+' m' : seg+' mm'}</span><span>{seg>=1000? (2*seg/1000)+' m' : (2*seg)+' mm'}</span></div>
          </div>; })()}
          <p className="sr-only" role="status" aria-live="polite">{canvasSummary(visibleShapes)}</p>
          {summaryOpen && <div className="no-print" style={{position:'absolute',left:10,right:10,bottom:44,zIndex:6,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'10px 14px',boxShadow:'0 12px 32px rgba(28,27,23,.16)'}} role="region" aria-label="Canvas summary">{canvasSummary(visibleShapes)}<span className="muted small"> · Live for screen readers as you draw.</span></div>}
          <div className="statusbar" style={{position:'absolute',left:0,right:0,bottom:0}} role="status" aria-label="Drawing status">
            <span style={{color:'#B4552D',fontWeight:700}}>{cadPrompt(tool,draftPts.length,typedDist,!!joinFirst,blockKind)}</span>
            <button type="button" className="mode-badge" style={{cursor:'pointer'}} aria-pressed={summaryOpen} onClick={()=>setSummaryOpen(v=>!v)} title="Show a plain-English summary of everything on this canvas">📋 Summary</button>
            {(snap.endpoint||snap.midpoint||snap.center||snap.intersection||snap.perpendicular||snap.tangent||snap.grid>0) && <span className="mode-badge on" title="Snapping is active — points lock to endpoints, midpoints, centres, intersections and grid">◎ Snap ON</span>}
            {angleLock!=='off' && <span className="mode-badge accent" title="Angle lock is on — lines lock to horizontal/vertical or 45 degrees">∠ Angle lock {angleLock==='hv'?'H/V':'45°'}</span>}
            {perfLight && <span className="mode-badge accent" title="Light mode for 2 GB phones — trace shape caps and image sizes are reduced so the phone stays fast">⚡ Light mode</span>}
            <span className="muted">2-finger tap ↩ · 3-finger tap ↪</span>
            <span>Cursor <strong>{cursor.x.toFixed(0)}, {cursor.y.toFixed(0)} mm</strong></span>
            <span>Real <strong>{draftPts.length? dist(draftPts[draftPts.length-1]!,cursor).toFixed(0):'0'} mm</strong> · Paper @ {project.scale} <strong>{draftPts.length? (dist(draftPts[draftPts.length-1]!,cursor)/scaleDen).toFixed(1):'0'} mm</strong></span>
            {snapKind && <span>Snap: <strong>{snapKind}</strong></span>}
            {typedDist && <span>Typed: <strong>{typedDist} mm ⏎</strong></span>}
            <span>Layer <strong>{project.layers.find(l=>l.id===activeLayer)?.name}</strong></span>
            <span>{project.shapes.length} shapes</span>
            <span style={{marginLeft:'auto'}}>Zoom {Math.round(view.k*100)}% · {project.scale}</span>
          </div>
{sel && <div className="mobile-context-pill" style={{position:'fixed',left:'50%',transform:'translateX(-50%)',bottom:'calc(72px + env(safe-area-inset-bottom))',zIndex:90,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:999,padding:'6px 8px',gap:6,alignItems:'center',boxShadow:'0 10px 30px rgba(0,0,0,0.18)',maxWidth:'94vw',overflowX:'auto'}}>
            <span className="muted small" style={{whiteSpace:'nowrap'}}>{sel.name}</span>
            <select aria-label="Quick line weight" value={sel.strokeWidthMm} onChange={e=>mutateSel(x=>({...x,strokeWidthMm:+e.target.value}))} style={{width:84,minHeight:44}}>{LINE_WEIGHTS.map(w=><option key={w} value={w}>{w} mm</option>)}</select>
            <select aria-label="Quick layer" value={sel.layerId} onChange={e=>mutateSel(x=>({...x,layerId:e.target.value}))} style={{width:110,minHeight:44}}>{project.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
            <button className="btn small secondary" style={{minHeight:44}} onClick={dupSel}>Duplicate</button>
            <button className="btn small danger" style={{minHeight:44}} onClick={delSel}>Delete</button>
          </div>}
          <div style={{position:'absolute',right:10,bottom:44}} className="row no-print">
            <button className="icon-btn" onClick={()=>setView(v=>({...v,k:Math.min(8,v.k*1.25)}))} aria-label="Zoom in">+</button>
            <button className="icon-btn" onClick={()=>setView(v=>({...v,k:Math.max(0.05,v.k*0.8)}))} aria-label="Zoom out">−</button>
            <button className="icon-btn" onClick={fitView}>Fit</button>
            <span className="chip">{Math.round(view.k*100)}%</span>
          </div>
        </div>

        {inspectorOpen && <div className="vec-inspector draw-inspector" data-h={inspH} style={{display:'flex',flexDirection:'column',gap:12}}>
          <div className="sheet-handle" role="button" tabIndex={0} aria-label="Drag panel up or down to resize" title="Drag to resize panel"
            onPointerDown={e=>{ sheetDragRef.current=e.clientY; try{(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);}catch{} }}
            onPointerUp={e=>{ const dy=e.clientY-(sheetDragRef.current??e.clientY); sheetDragRef.current=null; const order=["peek","half","full"] as const; const i=order.indexOf(inspH); if(dy<-40&&i<2) setInspH(order[i+1]!); else if(dy>40&&i>0) setInspH(order[i-1]!); }}><i aria-hidden/></div>
          <div className="row"><strong className="small">Properties</strong><span className="spacer"/><button className="icon-btn small" onClick={()=>setInspectorOpen(false)} aria-label="Close properties">✕</button></div>
          <div className="panel" id="block-library" aria-label="Block Library">
            <h4>▦ Block Library</h4>
            <p className="muted small">Tap a block, then tap the canvas to insert it — grouped, on its proper layer (doors/windows/furniture), snapped to grid &amp; endpoints. Door/Window blocks tapped ON a wall punch an opening and align to it. Tap again to place more; Esc stops.</p>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:6}}>
              {BLOCK_DEFS.map(bd=>(
                <button key={bd.kind} className={`btn small ${blockKind===bd.kind?'':'secondary'}`} style={{minHeight:56,display:'flex',flexDirection:'column',alignItems:'center',gap:2,padding:'8px 4px'}} aria-pressed={blockKind===bd.kind} title={`${bd.label} — ${bd.hint}`} onClick={()=>{ setBlockKind(blockKind===bd.kind? null: bd.kind); try{navigator.vibrate?.(8);}catch{} }}>
                  <span aria-hidden style={{fontSize:18}}>{bd.icon}</span><span>{bd.label}</span><span className="muted small" style={{fontSize:10}}>{bd.hint}</span>
                </button>))}
            </div>
            <div className="row wrap" style={{marginTop:8}}>
              <button className={`btn small ${tool==='wall'?'':'secondary'}`} onClick={()=>setTool('wall')}>🧱 Wall tool</button>
              <button className={`btn small ${tool==='angledim'?'':'secondary'}`} onClick={()=>setTool('angledim')}>∠ Angle dimension</button>
              {blockKind && <button className="btn small danger" onClick={()=>setBlockKind(null)}>Stop placing</button>}
            </div>
          </div>
          <details className="panel" open={!sel}>
            <summary style={{cursor:'pointer',fontWeight:700}}>{tr('draw.snapping')} <span className="muted small">(canvas settings)</span> {(snap.endpoint||snap.midpoint||snap.center||snap.intersection||snap.perpendicular||snap.tangent||snap.grid>0) && <span className="mode-badge on">Snap ON</span>}</summary>
            {(['endpoint','midpoint','center','intersection','perpendicular','tangent'] as const).map(k=>(
              <label key={k} style={{display:'flex',gap:8,alignItems:'center',textTransform:'capitalize'}}><input type="checkbox" style={{width:'auto'}} checked={(snap as any)[k]!} onChange={e=>setSnap(s=>({...s,[k]:e.target.checked}))}/> {k}</label>
            ))}
            <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" style={{width:'auto'}} checked={showGrid} onChange={e=>setShowGrid(e.target.checked)}/> Show grid</label>
            <label>Grid size (mm)<select value={snap.grid} onChange={e=>setSnap(s=>({...s,grid:+e.target.value}))}>{[0,10,50,100,250,500].map(g=><option key={g} value={g}>{g===0?'Off':g+' mm'}</option>)}</select></label>

          </details>
          {sel ? (
          <div className="panel" aria-label="Selected shape properties">
            <h4>{sel.name} <span className="chip">{sel.kind}</span>{selIds.length>1 && <span className="chip ok">{selIds.length} selected</span>}{sel.groupId && <span className="chip">group</span>}</h4>
            <div className="grid2" style={{gap:8}}>
              <div><label>Stroke</label><input type="color" value={sel.stroke.startsWith('#')?sel.stroke:'#111827'} onChange={e=>mutateSel(s=>({...s,stroke:e.target.value}))}/></div>
              <div><label>Rapidograph nib</label><div className="row" style={{gap:4}} role="group" aria-label="Rapidograph nib presets">{([0.13,0.25,0.35,0.5,0.7] as number[]).map(w=><button key={w} type="button" className={`nib-preset ${Math.abs(sel.strokeWidthMm-w)<0.001?'active':''}`} aria-pressed={Math.abs(sel.strokeWidthMm-w)<0.001} aria-label={`Nib ${w} millimetres`} title={`Rapidograph ${w} mm`} onClick={()=>mutateSel(s=>({...s,strokeWidthMm:w}))}><span aria-hidden style={{display:'block',width:34,height:Math.max(1.5,w*9),background:'currentColor'}}/><span style={{fontSize:11}}>{w}</span></button>)}</div><select aria-label="All line weights" value={sel.strokeWidthMm} onChange={e=>mutateSel(s=>({...s,strokeWidthMm:+e.target.value}))} style={{marginTop:4}}>{LINE_WEIGHTS.map(w=><option key={w} value={w}>{w} mm</option>)}</select></div>
              <div><label>Fill</label><select value={sel.fill} onChange={e=>mutateSel(s=>({...s,fill:e.target.value}))}><option value="none">None</option><option value="#111827">Solid black</option><option value="url(#hatch-brick)">Brick hatch</option><option value="url(#hatch-concrete)">Concrete hatch</option><option value="url(#hatch-earth)">Earth hatch</option><option value="url(#hatch-timber)">Timber hatch</option><option value="url(#hatch-glass)">Glass hatch</option><option value="url(#hatch-stone)">Stone hatch</option><option value="url(#hatch-insulation)">Insulation</option><option value="gradient">Gradient fill</option><option value="#fee2e2">Light red fill</option></select></div>
              {sel.fill==='gradient' && <div className="grid3" style={{gap:8}}><div><label>Gradient from</label><input type="color" value={sel.gradFrom||'#f59e0b'} onChange={e=>mutateSel(x=>({...x,gradFrom:e.target.value}))}/></div><div><label>Gradient to</label><input type="color" value={sel.gradTo||'#0f766e'} onChange={e=>mutateSel(x=>({...x,gradTo:e.target.value}))}/></div><div><label>Angle °</label><input type="number" value={sel.gradAngle??90} onChange={e=>mutateSel(x=>({...x,gradAngle:+e.target.value}))}/></div></div>}
            <label style={{display:'flex',gap:8,alignItems:'center',marginTop:8}}><input type="checkbox" style={{width:'auto'}} checked={!!sel.shadow} onChange={e=>mutateSel(x=>({...x,shadow:e.target.checked}))}/> Drop shadow</label>
            <div><label>Opacity ({Math.round((sel.opacity??1)*100)}%)</label><input type="range" min={0.1} max={1} step={0.05} value={sel.opacity??1} onChange={e=>mutateSel(x=>({...x,opacity:+e.target.value}))}/></div>
              <div><label>Pattern</label><select value={Object.entries(DASHES).find(([,v])=>v===sel.dash)?.[0]||'Continuous'} onChange={e=>mutateSel(s=>({...s,dash:DASHES[e.target.value]!}))}>{Object.keys(DASHES).map(d=><option key={d}>{d}</option>)}</select>
        {tool==='hatch' && <select aria-label="Hatch pattern for flood pick" value={hatchPat} onChange={e=>setHatchPat(e.target.value)} style={{width:150}} title="Click inside a closed shape to flood-fill it with this pattern">
          {['hatch-brick','hatch-concrete','hatch-earth','hatch-timber','hatch-glass','hatch-stone','hatch-insulation'].map(hp=><option key={hp} value={hp}>{hp.replace('hatch-','')}</option>)}</select>}</div>
            </div>
            {(sel.kind==='text'||sel.kind==='dimension'||sel.kind==='leader'||sel.kind==='angular') && <div style={{marginTop:8}}><label>{sel.kind==='dimension'?'Dimension label':sel.kind==='angular'?'Angle label':'Text (multi-line supported)'}</label>{sel.kind==='text'? <textarea id="draw-text-edit" rows={3} value={sel.text||''} onChange={e=>mutateSel(x=>({...x,text:e.target.value}))}/> : <input value={sel.text||''} onChange={e=>mutateSel(x=>({...x,text:e.target.value}))}/>}</div>}
            {sel.kind==='text' && <div className="grid3" style={{gap:8,marginTop:8}}><div><label>Line spacing mm</label><input type="number" value={sel.lineHeightMm??''} placeholder="auto" onChange={e=>mutateSel(x=>({...x,lineHeightMm:e.target.value?+e.target.value:undefined}))}/></div><div><label>Box width mm (wrap)</label><input type="number" value={sel.textBoxWmm??''} placeholder="no wrap" onChange={e=>mutateSel(x=>({...x,textBoxWmm:e.target.value?+e.target.value:undefined}))}/></div><div><label>Align</label><select value={sel.textAlign||'left'} onChange={e=>mutateSel(x=>({...x,textAlign:e.target.value as any}))}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></div></div>}
            {sel.kind==='text' && <div style={{marginTop:8}}><label>Font size (mm)</label><input type="number" value={sel.fontSizeMm||3.5} onChange={e=>mutateSel(s=>({...s,fontSizeMm:+e.target.value}))}/></div>}
            <div style={{marginTop:8}}><label>True height for Elevation (mm, optional)</label><input type="number" placeholder="e.g. window 1200, wall 3000" value={sel.heightMm??''} onChange={e=>mutateSel(s=>({...s,heightMm: e.target.value? +e.target.value: undefined}))}/><span className="muted small">Used in Orthographic Lab → Elevation. Blank = assumed from layer.</span></div>
            <div style={{marginTop:8}}><label>Sill height (mm from ground, openings)</label><input type="number" placeholder="0" value={sel.sillMm??''} onChange={e=>mutateSel(s2=>({...s2,sillMm:e.target.value?+e.target.value:undefined}))}/></div>
            {sel.kind==='dimension' && <div style={{marginTop:8}}><label>Dimension ends</label><select value={sel.dimStyle||'arrow'} onChange={e=>mutateSel(s2=>({...s2,dimStyle:e.target.value as any}))}><option value="arrow">Arrows</option><option value="tick">Ticks (45° slashes)</option></select><div className="muted small">= {(perimeter(sel.points)/1000).toFixed(3)} m · {(perimeter(sel.points)/25.4/12).toFixed(2)} ft</div></div>}
            <div className="muted small" style={{marginTop:8}}>
              {sel.points.length>1?<>Length (path): {perimeter(sel.points).toFixed(0)} mm<br/></>:null}
              {(sel.kind==='polygon'||sel.kind==='rect'||sel.kind==='hatch')?<>Area: {(polygonArea(sel.kind==='rect'?[{x:bbox(sel.points).x1,y:bbox(sel.points).y1},{x:bbox(sel.points).x2,y:bbox(sel.points).y1},{x:bbox(sel.points).x2,y:bbox(sel.points).y2},{x:bbox(sel.points).x1,y:bbox(sel.points).y2}]:sel.points)/1e6).toFixed(3)} m²<br/></>:null}
            </div>
            <div className="row wrap" style={{marginTop:10}}>
              <button className="btn small secondary" onClick={dupSel}>Duplicate</button>
              <button className="btn small secondary" onClick={copySel} title="Ctrl+C">Copy</button>
              <button className="btn small secondary" onClick={pasteSel} title="Ctrl+V">Paste</button>
              <button className="btn small secondary" onClick={groupSel} title="Select 2+ shapes with Shift-click, then group">Group</button>
              <span className="row" style={{gap:4}}><input type="number" aria-label="Array count" value={arrN} min={2} max={20} onChange={e=>setArrN(Math.max(2,Math.min(20,+e.target.value||2)))} style={{width:56}}/><input type="number" aria-label="Array spacing mm" value={arrDx} onChange={e=>setArrDx(+e.target.value||0)} style={{width:84}}/><button className="btn small secondary" onClick={()=>{ if(!selIds.length) return; const srcs=project.shapes.filter(x=>selIds.includes(x.id)); const copies:Shape[]=[]; for(let i=1;i<arrN;i++) copies.push(...cloneShapesWithOffset(srcs,arrDx*i,0,uid)); update(p=>({...p,shapes:[...p.shapes,...copies]})); setSelIds(copies.map(c=>c.id)); notify('Array: '+arrN+' copies at '+arrDx+' mm spacing.'); }}>Array →</button></span>
              <button className="btn small secondary" onClick={ungroupSel}>Ungroup</button>
              <button className="btn small secondary" onClick={()=>transformSel('rotate')}>Rotate 15°</button>
              <button className="btn small secondary" onClick={()=>transformSel('mirrorV')}>Mirror ↔</button>
              <button className="btn small secondary" onClick={()=>transformSel('mirrorH')}>Mirror ↕</button>
              <button className="btn small secondary" onClick={()=>transformSel('scale')}>Scale ×1.25</button>
              <button className="btn small secondary" onClick={()=>transformSel('offset')}>Offset 100</button>
              <button className="btn small secondary" onClick={()=>transformSel('simplify')}>Simplify (WASM)</button>
              <button className="btn small secondary" onClick={trimSel}>Trim at crossing</button>
              <button className="btn small secondary" onClick={extendSel}>Extend to line</button>
              <button className="btn small secondary" onClick={joinSel}>Join paths</button>
              <button className="btn small secondary" onClick={splitSel}>Split path</button>
              <button className="btn small secondary" onClick={()=>setTool('node')}>Edit nodes</button>
              <button className="btn small danger" onClick={delSel}>Delete</button>
            </div>
            <div style={{marginTop:10,borderTop:'1px solid var(--border)',paddingTop:10}}>
              <strong className="small">Exact transforms (CAD-style)</strong>
              <div className="row wrap" style={{marginTop:6}}>
                <label style={{margin:0}}>Rotate °<input type="number" value={rotDeg} onChange={e=>setRotDeg(+e.target.value)} style={{width:76}}/></label>
                <button className="btn small secondary" onClick={()=>{ const b=bbox(sel.points); const c={x:(b.x1+b.x2)/2,y:(b.y1+b.y2)/2}; mutateSel((x:Shape)=>({...x,points:rotatePts(x.points,rotDeg,c)})); }}>Rotate</button>
                <label style={{margin:0}}>Scale ×<input type="number" step={0.05} value={scaleF} onChange={e=>setScaleF(+e.target.value)} style={{width:76}}/></label>
                <button className="btn small secondary" onClick={()=>{ const b=bbox(sel.points); const c={x:(b.x1+b.x2)/2,y:(b.y1+b.y2)/2}; mutateSel((x:Shape)=>({...x,points:scalePts(x.points,Math.max(0.01,scaleF),c)})); }}>Scale</button>
                <label style={{margin:0}}>Offset mm<input type="number" value={offDist} onChange={e=>setOffDist(+e.target.value)} style={{width:84}}/></label>
                <button className="btn small secondary" onClick={()=>mutateSel((x:Shape)=>({...x,points:offsetPolyline(x.points,offDist)}))}>Offset</button>
                <label style={{margin:0}}>Fillet R mm<input type="number" value={filletR} onChange={e=>setFilletR(+e.target.value)} style={{width:84}}/></label>
                <button className="btn small secondary" onClick={filletSel}>Fillet corners</button>
              </div>
              {sel.kind==='rect' && <label style={{marginTop:6}}>Corner radius (mm)<input type="number" value={sel.cornerRadiusMm??''} placeholder="0 = square" onChange={e=>mutateSel(x=>({...x,cornerRadiusMm:e.target.value?+e.target.value:undefined}))}/></label>}
              {selIds.length>=2 && <div style={{marginTop:8}}><span className="muted small">Align selection: </span><span className="row wrap" style={{display:'inline-flex'}}>{(['left','centerX','right','top','middleY','bottom'] as const).map(m=><button key={m} className="btn small secondary" onClick={()=>alignSel(m)}>{m}</button>)}</span></div>}
            </div>
            <div className="row wrap" style={{marginTop:8}}>
              <span className="muted small">Boolean:</span>
              {['union','subtract','intersect'].map(op=><button key={op} className="btn small secondary" onClick={()=>booleanOp(op)}>{op}</button>)}
              <span className="muted small">with nearest overlapping closed shape</span>
            </div>
          </div>) : <div className="panel"><h4>{tr('draw.nothing')}</h4><p className="muted">Pick Select, then click a shape. Beginner tip: start with Rectangle or Line on the Walls layer.</p><button className="btn secondary small" onClick={onOpenTrace}>Trace a hand sketch instead →</button></div>}

          <div className="panel">
            <h4>{tr('draw.layers')}</h4>
            <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" style={{width:'auto'}} checked={underlayOn} onChange={e=>setUnderlayOn(e.target.checked)}/> Butter-paper underlay — active sheet photo at 35% under your ink</label>
            <p className="muted small">Each butter sheet is a layer: eye toggles visibility, sliders set its translucency over the sheet below.</p>
            <div style={{display:'flex',flexDirection:'column',gap:5}}>
              {project.layers.map((l,idx)=>(
                <React.Fragment key={l.id}><div className="row" style={{fontSize:'.88em'}}>
                  <button className="icon-btn small" style={{padding:'2px 7px'}} onClick={()=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,visible:!x.visible}:x)}))} aria-label={`Toggle ${l.name}`}>{l.visible?'👁':'—'}</button>
                  <input type="color" aria-label={`Colour for layer ${l.name}`} value={l.color.startsWith('#')?l.color:'#111827'} onChange={e=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,color:e.target.value}:x)}))} style={{width:28,height:26,padding:1}}/>
                  <select aria-label={`Line weight for layer ${l.name}`} value={l.strokeWidthMm} onChange={e=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,strokeWidthMm:+e.target.value}:x)}))} style={{width:76,padding:'2px'}}>{[0.13,0.18,0.25,0.35,0.5,0.7,1].map(w=><option key={w} value={w}>{w}</option>)}</select>
                  <button className="icon-btn small" style={{padding:'2px 6px'}} aria-label={`Move layer ${l.name} up`} disabled={idx===0} onClick={()=>update(p2=>{ const ls=[...p2.layers]; const j=ls.findIndex(x=>x.id===l.id); if(j>0){ [ls[j-1]!,ls[j]!]=[ls[j]!,ls[j-1]!]; } return {...p2,layers:ls}; })}>↑</button>
                  <button className="icon-btn small" style={{padding:'2px 6px'}} aria-label={`Move layer ${l.name} down`} disabled={idx===project.layers.length-1} onClick={()=>update(p2=>{ const ls=[...p2.layers]; const j=ls.findIndex(x=>x.id===l.id); if(j<ls.length-1){ [ls[j+1]!,ls[j]!]=[ls[j]!,ls[j+1]!]; } return {...p2,layers:ls}; })}>↓</button>
                  <input value={l.name} aria-label={`Layer ${idx+1} name`} onChange={e=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,name:e.target.value}:x)}))} style={{flex:1,padding:'4px 8px'}}/>
                  <button className="icon-btn small" style={{padding:'2px 7px'}} onClick={()=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,locked:!x.locked}:x)}))} aria-label={`Lock ${l.name}`}>{l.locked?'🔒':'🔓'}</button>
                  <button className="icon-btn small" style={{padding:'2px 6px'}} onClick={()=>setActiveLayer(l.id)} aria-pressed={activeLayer===l.id} title="Set active">●</button>
                </div>
                <div className="row" style={{margin:'2px 0 8px 34px',fontSize:'0.78em'}}>
                  <span className="muted">Opacity</span><input type="range" aria-label={`Opacity for layer ${l.name}`} min={0.1} max={1} step={0.05} value={l.opacity??1} onChange={e=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,opacity:+e.target.value}:x)}))} style={{width:90,minHeight:28}}/>
                  <select aria-label={`Blend mode for layer ${l.name}`} value={l.blendMode||'normal'} onChange={e=>update(p=>({...p,layers:p.layers.map(x=>x.id===l.id?{...x,blendMode:e.target.value as any}:x)}))} style={{width:112,minHeight:30}}><option value="normal">Normal</option><option value="multiply">Multiply</option><option value="overlay">Overlay</option><option value="screen">Screen</option><option value="darken">Darken</option></select>
                </div></React.Fragment>
              ))}
            </div>
            <div className="row" style={{marginTop:10}}>
              <button className="btn small secondary" onClick={()=>update(p=>({...p,layers:[...p.layers,{id:uid(),name:`Layer ${p.layers.length+1}`,visible:true,locked:false,color:'#B4552D',strokeWidthMm:0.35}]}))}>+ Layer</button>
              <button className="btn small secondary" onClick={()=>{ if(project.layers.length<=1) return notify('Keep at least one layer.'); update(p=>({...p,layers:p.layers.slice(0,-1)})); }}>Remove last</button>
            </div>
            <p className="muted small">Active layer: <strong>{project.layers.find(l=>l.id===activeLayer)?.name}</strong> · {project.shapes.length} shapes</p>
          </div>

          <details className="panel">
            <summary style={{cursor:'pointer',fontWeight:700}}>{tr('draw.outliner')}</summary>
            <p className="muted small">Keyboard/screen-reader friendly list. Click a name to select it.</p>
            <button className="btn small secondary" style={{marginBottom:8}} onClick={()=>setSelIds(project.shapes.map(x=>x.id))}>Select all (Ctrl+A)</button>
            <div style={{display:'flex',flexDirection:'column',gap:4,maxHeight:260,overflow:'auto'}}>
              {project.shapes.length===0? <span className="muted small">No shapes yet.</span> : project.shapes.map(sh=>(
                <button key={sh.id} className={`icon-btn small ${selIds.includes(sh.id)?'active':''}`} style={{textAlign:'left'}} onClick={()=>setSelId(sh.id)} aria-pressed={selIds.includes(sh.id)}>{sh.name} <span className="muted">· {sh.kind} · {project.layers.find(l=>l.id===sh.layerId)?.name||sh.layerId}</span></button>))}
            </div>
          </details>
          <details className="panel">
            <summary style={{cursor:'pointer',fontWeight:700}}>{tr('draw.svgio')}</summary>
            <input ref={fileRef} type="file" accept=".svg,image/svg+xml" hidden onChange={e=>{ const f=e.target.files?.[0]; if(f) importSvg(f); e.target.value=''; }}/>
            <div className="row wrap">
              <button className="btn small secondary" onClick={()=>fileRef.current?.click()}>Import SVG</button>
              <button className="btn small secondary" onClick={exportSvg}>Export SVG</button>
              <button className="btn small secondary" onClick={()=>{ const dxf=shapesToDxf(project.shapes); const b=new Blob([dxf],{type:'application/dxf'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download=`${project.name.replace(/\s+/g,'-')}.dxf`; a.click(); notify('DXF exported (ASCII, mm) — open it directly in AutoCAD. Y is flipped back to DXF Y-up.'); }}>Export DXF (AutoCAD)</button>
              <input ref={dxfRef} type="file" accept=".dxf,text/plain" hidden onChange={e=>{ const f=e.target.files?.[0]; if(f) importDxf(f); e.target.value=''; }}/>
              <button className="btn small secondary" onClick={()=>dxfRef.current?.click()}>Import DXF (ASCII)</button>
            </div>
            <p className="muted small">Import strips scripts and event handlers. Supported: line, polyline, polygon, path points.</p>
          </details>
        </div>}
      </div>
      <style>{`@media(max-width:900px){.vec-grid{grid-template-columns:1fr!important}}`}</style>
    </div>
  );
}
