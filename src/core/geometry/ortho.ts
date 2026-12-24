import type { OrthoBox, Vec } from '../model/types';
export interface ViewRect { boxId:string; name:string; x:number; y:number; w:number; h:number; hidden?:boolean; }
export function frontViews(boxes:OrthoBox[]): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x:b.x,y:-b.z-b.h,w:b.w,h:b.h})); }
export function topViews(boxes:OrthoBox[]): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x:b.x,y:b.y,w:b.w,h:b.d})); }
export function sideViews(boxes:OrthoBox[], side:'left'|'right'='left'): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x: side==='left'? b.y : -(b.y+b.d), y:-b.z-b.h, w:b.d, h:b.h})); }
export interface OrthoConflict { type:string; message:string; suggestion:string; severity:'error'|'warning'; boxId?:string; }
export function validateBoxes(boxes:OrthoBox[], manual?:{frontH?:number; sideH?:number; frontW?:number; topW?:number; depthD?:number; topD?:number}): OrthoConflict[] {
  const issues:OrthoConflict[]=[];
  boxes.forEach(b=>{
    if(b.w<=0||b.d<=0||b.h<=0) issues.push({type:'invalid',severity:'error',boxId:b.id,message:`${b.name}: width/depth/height must be positive (got ${b.w}×${b.d}×${b.h} mm).`,suggestion:'Set positive dimensions for every box.'});
  });
  for(let i=0;i<boxes.length;i++) for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i]!,b=boxes[j]!;
    const overlapX=a.x<b.x+b.w&&b.x<a.x+a.w, overlapY=a.y<b.y+b.d&&b.y<a.y+a.d, overlapZ=a.z<b.z+b.h&&b.z<a.z+a.h;
    if(overlapX&&overlapY&&overlapZ) issues.push({type:'overlap',severity:'warning',boxId:a.id,message:`${a.name} and ${b.name} overlap in 3D — their intersection is ambiguous without a boolean rule.`,suggestion:'Move them apart or confirm merged solid (union).'});
  }
  if(manual){
    if(manual.frontH!==undefined&&manual.sideH!==undefined&&Math.abs(manual.frontH-manual.sideH)>1)
      issues.push({type:'height',severity:'error',message:`Height mismatch: Front = ${manual.frontH} mm; Side = ${manual.sideH} mm.`,suggestion:'Both views must share the same height. Correct one view to match the other.'});
    if(manual.frontW!==undefined&&manual.topW!==undefined&&Math.abs(manual.frontW-manual.topW)>1)
      issues.push({type:'width',severity:'error',message:`Width mismatch: Front = ${manual.frontW} mm; Top = ${manual.topW} mm.`,suggestion:'Front width and top width are the same dimension — align them.'});
    if(manual.depthD!==undefined&&manual.topD!==undefined&&Math.abs(manual.depthD-manual.topD)>1)
      issues.push({type:'depth',severity:'error',message:`Depth mismatch: Side = ${manual.depthD} mm; Top = ${manual.topD} mm.`,suggestion:'Side depth and top depth are the same dimension — align them.'});
  }
  return issues;
}
export function isoProject(p:{x:number;y:number;z:number}): Vec {
  // isometric: x right-down, y left-down, z up
  return { x:(p.x-p.y)*0.866, y:(p.x+p.y)*0.5 - p.z };
}
export function boxEdges(b:OrthoBox): [Vec,Vec][] {
  const c:[number,number,number][]=[[b.x,b.y,b.z],[b.x+b.w,b.y,b.z],[b.x+b.w,b.y+b.d,b.z],[b.x,b.y+b.d,b.z],[b.x,b.y,b.z+b.h],[b.x+b.w,b.y,b.z+b.h],[b.x+b.w,b.y+b.d,b.z+b.h],[b.x,b.y+b.d,b.z+b.h]];
  const P=c.map(([x,y,z])=>isoProject({x,y,z}));
  const edges:[number,number][]=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  return edges.map(([a,c2])=>[P[a]!,P[c2]!]);
}
export function extrudeFrom2D(front:{w:number;h:number}, top:{w:number;d:number}): OrthoBox|null {
  if(Math.abs(front.w-top.w)>1) return null;
  return { id:'gen', name:'Extruded', x:0,y:0,z:0,w:front.w,d:top.d,h:front.h };
}
export function ambiguityNotes(boxes:OrthoBox[]): string[] {
  const notes:string[]=[];
  if(boxes.length===0) notes.push('No solids yet — add boxes or extrude from front+top rectangles.');
  boxes.forEach(b=>notes.push(`${b.name}: hidden edges behind this solid are inferred. Confirm hidden faces in the 3D view before treating the solid as verified.`));
  const zs=new Set(boxes.map(b=>b.z)); if(zs.size>1) notes.push('Multiple base levels detected — front/side alignment at the sight line should be checked against the 45° miter.');
  return notes;
}

export interface ProjEdge { x1:number; y1:number; x2:number; y2:number; hidden:boolean; boxId:string; }
function boxCorners3D(b:OrthoBox): {x:number;y:number;z:number}[] {
  return ([[b.x,b.y,b.z],[b.x+b.w,b.y,b.z],[b.x+b.w,b.y+b.d,b.z],[b.x,b.y+b.d,b.z],[b.x,b.y,b.z+b.h],[b.x+b.w,b.y,b.z+b.h],[b.x+b.w,b.y+b.d,b.z+b.h],[b.x,b.y+b.d,b.z+b.h]] as [number,number,number][]).map(([x,y,z])=>({x:x!,y:y!,z:z!}));
}
const EDGE_IDX:[number,number][]=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
/** Projected edges with hidden-line detection by occlusion sampling.
 *  view: 'front' (viewer at -Y), 'top' (viewer at +Z), 'side' (viewer at -X for left side).
 *  A sample point is occluded if it falls inside another box's silhouette AND that box is nearer the viewer. */
export function projectedEdges(boxes:OrthoBox[], view:'front'|'top'|'side'|'bottom'|'rear'|'right'): ProjEdge[] {
  const proj=(p:{x:number;y:number;z:number})=>{
    if(view==='front') return {u:p.x, v:-p.z, depth:p.y};
    if(view==='top') return {u:p.x, v:p.y, depth:-p.z};
    if(view==='bottom') return {u:p.x, v:p.y, depth:p.z};
    if(view==='rear') return {u:-p.x, v:-p.z, depth:-p.y};
    if(view==='right') return {u:-p.y, v:-p.z, depth:-p.x};
    return {u:p.y, v:-p.z, depth:p.x};
  };
  const approxDepth=(u:number,v:number,view:'front'|'top'|'side')=>{ // nearest surface depth of a box at (u,v) or null outside
    return 0;
  };
  const silhouettes=boxes.map(b=>{
    const cs=boxCorners3D(b).map(proj);
    return { box:b, minU:Math.min(...cs.map(c=>c.u)), maxU:Math.max(...cs.map(c=>c.u)), minV:Math.min(...cs.map(c=>c.v)), maxV:Math.max(...cs.map(c=>c.v)), cs };
  });
  const nearDepth=(s:typeof silhouettes[number], u:number, v:number)=>{
    const b=s.box;
    if(view==='front') return b.y; // front face
    if(view==='top') return -(b.z+b.h); // top face nearest viewer above
    if(view==='bottom') return b.z; // bottom face nearest viewer below
    if(view==='rear') return -(b.y+b.d); // rear face nearest viewer behind
    if(view==='right') return -(b.x+b.w); // right face nearest viewer at +X
    return b.x; // left face
  };
  const edges:ProjEdge[]=[];
  for(const s of silhouettes){
    for(const [ia,ib] of EDGE_IDX){
      const A=s.cs[ia]!, B=s.cs[ib]!;
      let hiddenSamples=0; const N=9;
      for(let i=0;i<=N;i++){
        const t=i/N; const u=A.u+(B.u-A.u)*t, v=A.v+(B.v-A.v)*t, d=A.depth+(B.depth-A.depth)*t;
        for(const o of silhouettes){
          if(o.box.id===s.box.id) continue;
          if(u>=o.minU-1&&u<=o.maxU+1&&v>=o.minV-1&&v<=o.maxV+1){ // inclusive: coincident edges lie on the boundary
            if(nearDepth(o,u,v) < d-1e-6){ hiddenSamples++; break; }
          }
        }
      }
      edges.push({x1:A.u,y1:A.v,x2:B.u,y2:B.v,hidden:hiddenSamples> N/2, boxId:s.box.id});
    }
  }
  return edges;
}

export interface SectionRect { boxId:string; name:string; y:number; z:number; d:number; h:number; }
/** Section A–A: vertical plane x = cutX (looking along -X). Boxes spanning the plane contribute a poche rectangle in (Y,Z). */
export function sectionRects(boxes: OrthoBox[], cutX: number): SectionRect[] {
  return boxes.filter(b=> cutX>=b.x && cutX<=b.x+b.w).map(b=>({boxId:b.id,name:b.name,y:b.y,z:b.z,d:b.d,h:b.h}));
}
export function sectionNotes(boxes: OrthoBox[], cutX: number): string[] {
  const cut=sectionRects(boxes,cutX); const notes:string[]=[];
  if(!boxes.length) notes.push('No solids to section yet.');
  else if(!cut.length) notes.push(`Cut plane at x = ${cutX.toFixed(0)} mm misses every solid — slide the cut position into a box.`);
  else notes.push(`Plane x = ${cutX.toFixed(0)} mm cuts ${cut.length} solid(s): ${cut.map(c=>c.name).join(', ')}. Hatched poche = material intersected by the plane; outlines beyond the plane stay visible-only in Front/Top/Side views.`);
  return notes;
}

import type { Shape, Layer } from '../model/types';
import { bbox as ptsBbox } from './utils';
export interface PlanSectionRect { name:string; layer:string; y:number; w:number; h:number; isWall:boolean; }
/** Section profile from drawn plan shapes: vertical cut line x=cutX through plan (drawing mm coords).
 *  Heights are explicit teaching assumptions: Walls layer = wallH, others = wallH/2. */
export function planSectionRects(shapes: Shape[], layers: Layer[], cutX: number, wallH: number): PlanSectionRect[] {
  const out: PlanSectionRect[] = [];
  const layerOf = (id: string) => layers.find(l => l.id === id);
  const heightFor = (s: Shape) => { const l = layerOf(s.layerId); return l && l.name.toLowerCase().includes('wall') ? wallH : wallH / 2; };
  for (const s of shapes) {
    const layer = layerOf(s.layerId); const isWall = !!layer && layer.name.toLowerCase().includes('wall');
    const h = heightFor(s);
    if (s.kind === 'rect') {
      const b = ptsBbox(s.points);
      if (cutX >= b.x1 && cutX <= b.x2) out.push({ name: s.name, layer: layer?.name || s.layerId, y: b.y1, w: b.y2 - b.y1, h, isWall });
    } else if (s.kind === 'circle' && s.points[0]!) {
      const c = s.points[0]!, r = s.points[1]!?.x || 0; const dx = cutX - c.x;
      if (Math.abs(dx) <= r) { const half = Math.sqrt(Math.max(0, r * r - dx * dx)); out.push({ name: s.name, layer: layer?.name || s.layerId, y: c.y - half, w: half * 2, h, isWall }); }
    } else if ((s.kind === 'polygon' || s.kind === 'hatch') && s.points.length >= 3) {
      const ys: number[] = [];
      for (let i = 0; i < s.points.length; i++) {
        const a = s.points[i]!, b = s.points[(i + 1) % s.points.length]!;
        if ((a.x <= cutX && b.x > cutX) || (b.x <= cutX && a.x > cutX)) {
          const t = (cutX - a.x) / (b.x - a.x); ys.push(a.y + t * (b.y - a.y));
        }
      }
      ys.sort((p, q) => p - q);
      for (let i = 0; i + 1 < ys.length; i += 2) out.push({ name: s.name, layer: layer?.name || s.layerId, y: ys[i]!, w: ys[i + 1]! - ys[i]!, h, isWall });
    } else if (s.points.length >= 2) {
      // open paths: any segment crossing the cut line leaves a marker interval
      for (let i = 0; i < s.points.length - 1; i++) {
        const a = s.points[i]!, b = s.points[i + 1]!;
        if ((a.x <= cutX && b.x > cutX) || (b.x <= cutX && a.x > cutX)) {
          const t = (cutX - a.x) / ((b.x - a.x) || 1e-9); const y = a.y + t * (b.y - a.y);
          out.push({ name: s.name, layer: layer?.name || s.layerId, y: y - 50, w: 100, h, isWall });
        }
      }
    }
  }
  return out.sort((a, b) => a.y - b.y);
}
export function planBBox(shapes: Shape[]) { return ptsBbox(shapes.flatMap(s => s.points)); }

export interface ElevationItem { id:string; name:string; layer:string; x:number; w:number; h:number; sill:number; depthY:number; explicit:boolean; isWall:boolean; }
/** Elevation from plan: each plan shape becomes an elevation band over its X extent.
 *  Height = shape.heightMm when the user entered a true height, else layer assumption (Walls=wallH, others=wallH*0.6).
 *  Sorted far→near by plan Y for painter's order. */
export function elevationItems(shapes: Shape[], layers: Layer[], wallH: number): ElevationItem[] {
  const layerOf = (id: string) => layers.find(l => l.id === id);
  return shapes.filter(s => s.points.length >= 1 && s.kind !== 'text' && s.kind !== 'dimension').map(s => {
    const b = ptsBbox(s.points);
    const layer = layerOf(s.layerId);
    const isWall = !!layer && layer.name.toLowerCase().includes('wall');
    const explicit = typeof s.heightMm === 'number' && s.heightMm > 0;
    return { id: s.id, name: s.name, layer: layer?.name || s.layerId, x: b.x1, w: Math.max(10, b.x2 - b.x1), h: explicit ? (s.heightMm as number) : (isWall ? wallH : wallH * 0.6), sill: typeof s.sillMm==='number'&&s.sillMm>=0? s.sillMm:0, depthY: b.y1, explicit, isWall };
  }).sort((a, b) => b.depthY - a.depthY);
}

export function bottomViews(boxes:OrthoBox[]): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x:b.x,y:b.y,w:b.w,h:b.d})); }
export function rearViews(boxes:OrthoBox[]): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x:-(b.x+b.w),y:-b.z-b.h,w:b.w,h:b.h})); }
export function rightViews(boxes:OrthoBox[]): ViewRect[]{ return boxes.map(b=>({boxId:b.id,name:b.name,x:-(b.y+b.d),y:-b.z-b.h,w:b.d,h:b.h})); }
