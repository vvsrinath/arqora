import type { Vec, Shape } from '../model/types';
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x-b.x, a.y-b.y);
export const bbox = (pts: Vec[]) => {
  if (!pts.length) return { x1:0,y1:0,x2:0,y2:0 };
  return { x1: Math.min(...pts.map(p=>p.x)), y1: Math.min(...pts.map(p=>p.y)), x2: Math.max(...pts.map(p=>p.x)), y2: Math.max(...pts.map(p=>p.y)) };
};
export function shapePoints(s: Shape): Vec[] {
  if (s.kind==='rect'||s.kind==='circle') return s.points.slice(0,2);
  return s.points;
}
export function pointSegDist(p: Vec, a: Vec, b: Vec): number {
  const dx=b.x-a.x, dy=b.y-a.y, l2=dx*dx+dy*dy;
  if (l2===0) return dist(p,a);
  let t=((p.x-a.x)*dx+(p.y-a.y)*dy)/l2; t=Math.max(0,Math.min(1,t));
  return dist(p,{x:a.x+t*dx,y:a.y+t*dy});
}
export function hitTest(s: Shape, p: Vec, tol=8): boolean {
  const pts=s.points; if(!pts.length) return false;
  if(s.kind==='circle'){ const c=pts[0]!, r=pts[1]!?pts[1]!.x:0; return Math.abs(dist(p,c)-r)<tol || dist(p,c)<r; }
  if(s.kind==='rect'){ const b=bbox(pts); return p.x>=b.x1-tol&&p.x<=b.x2+tol&&p.y>=b.y1-tol&&p.y<=b.y2+tol; }
  if(s.kind==='ellipse'){ const b=bbox(pts); const rx=(b.x2-b.x1)/2, ry=(b.y2-b.y1)/2; if(!rx||!ry) return false; const cx=(b.x1+b.x2)/2, cy=(b.y1+b.y2)/2; const v=((p.x-cx)*(p.x-cx))/(rx*rx)+((p.y-cy)*(p.y-cy))/(ry*ry); return v<=1.15; }
  if(s.kind==='text'){ const b=bbox(pts); const estW=Math.max(80,(s.text?.length||1)*(s.fontSizeMm||3.5)*0.62); const lh=(s.lineHeightMm||(s.fontSizeMm||3.5)*1.35)*((s.text||'').split('\n').length||1); return p.x>=b.x1-4&&p.x<=b.x1+estW+8&&p.y>=b.y1-lh&&p.y<=b.y1+10; }
  for(let i=0;i<pts.length-1;i++) if(pointSegDist(p,pts[i]!,pts[i+1]!)<tol) return true;
  if(pts.length===1) return dist(p,pts[0]!)<tol;
  if(s.kind==='polygon'||s.kind==='hatch'){ // inside test
    let inside=false; const b=bbox(pts);
    if(p.x<b.x1||p.x>b.x2||p.y<b.y1||p.y>b.y2) return false;
    for(let i=0,j=pts.length-1;i<pts.length;j=i++){ const xi=pts[i]!.x,yi=pts[i]!.y,xj=pts[j]!.x,yj=pts[j]!.y; if(((yi>p.y)!==(yj>p.y))&&(p.x<(xj-xi)*(p.y-yi)/(yj-yi)+xi)) inside=!inside; }
    return inside;
  }
  return false;
}
export function snapPoint(p: Vec, shapes: Shape[], opts:{grid:number; endpoint:boolean; midpoint:boolean; center:boolean; intersection:boolean; perpendicular?:boolean; tangent?:boolean}, excludeId?:string): {p:Vec; kind:string} {
  let best:{p:Vec;kind:string;d:number}|null=null;
  const consider=(q:Vec,kind:string)=>{ const d=dist(p,q); if(d<12 && (!best||d<best.d)) best={p:q,kind,d}; };
  for(const s of shapes){
    if(s.id===excludeId) continue;
    if(opts.endpoint) s.points.forEach(q=>consider(q,'endpoint'));
    if(opts.midpoint) for(let i=0;i<s.points.length-1;i++) consider({x:(s.points[i]!.x+s.points[i+1]!.x)/2,y:(s.points[i]!.y+s.points[i+1]!.y)/2},'midpoint');
    if(opts.center && s.kind==='circle' && s.points[0]!) consider(s.points[0]!,'center');
    if(opts.center && s.kind==='rect' && s.points.length>=2){ const b=bbox(s.points); consider({x:(b.x1+b.x2)/2,y:(b.y1+b.y2)/2},'center'); }
  }
  if(opts.intersection){
    const segs:{a:Vec;b:Vec}[]=[];
    for(const s of shapes){ if(s.id===excludeId) continue; for(let i=0;i<s.points.length-1;i++) segs.push({a:s.points[i]!,b:s.points[i+1]!}); }
    for(let i=0;i<segs.length;i++) for(let j=i+1;j<segs.length;j++){
      const ip=segIntersect(segs[i]!.a,segs[i]!.b,segs[j]!.a,segs[j]!.b); if(ip) consider(ip,'intersection');
    }
  }
  if(opts.perpendicular){
    for(const sh of shapes){ if(sh.id===excludeId) continue; for(let i=0;i<sh.points.length-1;i++){
      const a=sh.points[i]!, b=sh.points[i+1]!; const dx=b.x-a.x, dy=b.y-a.y; const l2=dx*dx+dy*dy; if(l2===0) continue;
      const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/l2)); const foot={x:a.x+t*dx,y:a.y+t*dy};
      const dd=dist(p,foot); if(dd<60 && (!best||dd<best.d)) best={p:foot,kind:'perpendicular',d:dd};
    } }
  }
  if(opts.tangent){
    for(const sh of shapes){ if(sh.id===excludeId||sh.kind!=='circle'||!sh.points[0]!) continue; const c=sh.points[0]!, r=sh.points[1]!?.x||0; const d=dist(p,c); if(d<=r||r<=0) continue;
      const base=Math.atan2(p.y-c.y,p.x-c.x); const alpha=Math.acos(r/d);
      for(const sgn of [1,-1]){ const a=base+sgn*alpha; const tp={x:c.x+r*Math.cos(a),y:c.y+r*Math.sin(a)}; const dd=dist(p,tp); if(dd<300 && (!best||dd<best.d)) best={p:tp,kind:'tangent',d:dd}; }
    }
  }
  if(best) return {p:(best as any).p, kind:(best as any).kind};
  if(opts.grid>0){ return {p:{x:Math.round(p.x/opts.grid)*opts.grid, y:Math.round(p.y/opts.grid)*opts.grid}, kind:'grid'}; }
  return {p, kind:''};
}
export function segIntersect(a:Vec,b:Vec,c:Vec,d:Vec): Vec|null {
  const r={x:b.x-a.x,y:b.y-a.y}, s={x:d.x-c.x,y:d.y-c.y}, den=r.x*s.y-r.y*s.x;
  if(Math.abs(den)<1e-9) return null;
  const t=((c.x-a.x)*s.y-(c.y-a.y)*s.x)/den, u=((c.x-a.x)*r.y-(c.y-a.y)*r.x)/den;
  if(t>=0&&t<=1&&u>=0&&u<=1) return {x:a.x+t*r.x,y:a.y+t*r.y}; return null;
}
export function perimeter(pts:Vec[], closed=false): number { let s=0; for(let i=0;i<pts.length-1;i++) s+=dist(pts[i]!,pts[i+1]!); if(closed&&pts.length>2) s+=dist(pts[pts.length-1]!,pts[0]!); return s; }
export function polygonArea(pts:Vec[]): number { let a=0; for(let i=0;i<pts.length;i++){ const p=pts[i]!,q=pts[(i+1)%pts.length]!; a+=p.x*q.y-q.x*p.y; } return Math.abs(a/2); }
export function douglasPeucker(pts:Vec[], eps:number): Vec[] {
  if(pts.length<3) return pts;
  let maxd=0, idx=0; const a=pts[0]!,b=pts[pts.length-1]!;
  for(let i=1;i<pts.length-1;i++){ const d=pointSegDist(pts[i]!,a,b); if(d>maxd){maxd=d;idx=i;} }
  if(maxd>eps){ const l=douglasPeucker(pts.slice(0,idx+1),eps), r=douglasPeucker(pts.slice(idx),eps); return [...l.slice(0,-1),...r]; }
  return [a,b];
}
export function offsetPolyline(pts:Vec[], d:number): Vec[] {
  // simple miter offset (open polyline average normals)
  const out:Vec[]=[];
  for(let i=0;i<pts.length;i++){
    const p=pts[i]!; const prev=pts[Math.max(0,i-1)]!, next=pts[Math.min(pts.length-1,i+1)]!;
    let dx=next.x-prev.x, dy=next.y-prev.y; const len=Math.hypot(dx,dy)||1; dx/=len; dy/=len;
    out.push({x:p.x-dy*d, y:p.y+dx*d});
  } return out;
}
export function rotatePts(pts:Vec[], deg:number, c:Vec): Vec[] { const r=deg*Math.PI/180, cos=Math.cos(r), sin=Math.sin(r); return pts.map(p=>({x:c.x+(p.x-c.x)*cos-(p.y-c.y)*sin, y:c.y+(p.x-c.x)*sin+(p.y-c.y)*cos})); }
export function scalePts(pts:Vec[], f:number, c:Vec): Vec[] { return pts.map(p=>({x:c.x+(p.x-c.x)*f, y:c.y+(p.y-c.y)*f})); }
export function mirrorPts(pts:Vec[], axis:'v'|'h', c:Vec): Vec[] { return pts.map(p=> axis==='v'?{x:2*c.x-p.x,y:p.y}:{x:p.x,y:2*c.y-p.y}); }
export function homography(src:Vec[], dst:Vec[]): number[] | null {
  // 4 point homography via Gaussian elimination (h33=1)
  const A:number[][]=[], b:number[]=[];
  for(let i=0;i<4;i++){ const {x,y}=src[i]!,{x:u,y:v}=dst[i]!;
    A.push([x,y,1,0,0,0,-u*x,-u*y]); b.push(u);
    A.push([0,0,0,x,y,1,-v*x,-v*y]); b.push(v);
  }
  const n=8;
  for(let i=0;i<n;i++){ let piv=i; for(let r=i;r<n;r++) if(Math.abs(A[r]![i]!)>Math.abs(A[piv]![i]!)) piv=r; [A[i]!,A[piv]!]=[A[piv]!,A[i]!]; const tmp=b[i]!; b[i]=b[piv]!; b[piv]=tmp;
    const div=A[i]![i]!; if(Math.abs(div)<1e-12) return null;
    for(let c=i;c<n;c++) A[i]![c]!/=div; b[i]!/=div;
    for(let r=0;r<n;r++){ if(r===i) continue; const f=A[r]![i]!; for(let c=i;c<n;c++) A[r]![c]!-=f*A[i]![c]!; b[r]!-=f*b[i]!; } }
  return [...b,1];
}
export function applyH(h:number[], p:Vec): Vec { const d=h[6]!*p.x+h[7]!*p.y+h[8]!; return {x:(h[0]!*p.x+h[1]!*p.y+h[2]!)/d, y:(h[3]!*p.x+h[4]!*p.y+h[5]!)/d}; }

/** Trim an open path at the first intersection (searching from its tail) with any other shape. Returns truncated points or null. */
export function trimPath(pts: Vec[], others: Vec[][]): Vec[] | null {
  if (pts.length < 2) return null;
  const otherSegs: [Vec, Vec][] = [];
  others.forEach(o => { for (let i = 0; i < o.length - 1; i++) otherSegs.push([o[i]!, o[i + 1]!]); });
  for (let i = pts.length - 2; i >= 0; i--) {
    let best: { p: Vec; t: number } | null = null;
    for (const [c, d] of otherSegs) {
      const ip = segIntersect(pts[i]!, pts[i + 1]!, c, d);
      if (ip) { const t = dist(pts[i]!, ip) / Math.max(1e-9, dist(pts[i]!, pts[i + 1]!)); if (!best || t > best.t) best = { p: ip, t }; }
    }
    if (best) {
      const cut = pts.slice(0, i + 1);
      // avoid duplicate if intersection == existing point
      if (dist(cut[cut.length - 1]!, best.p) > 1e-6) cut.push(best.p);
      return cut.length >= 2 && cut.length < pts.length ? cut : (cut.length >= 2 ? cut : null);
    }
  }
  return null;
}
/** Extend the last segment's direction until it meets another shape. Returns new points or null. */
export function extendPath(pts: Vec[], others: Vec[][]): Vec[] | null {
  if (pts.length < 2) return null;
  const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!;
  const dx = b.x - a.x, dy = b.y - a.y; const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  const ux = dx / len, uy = dy / len;
  let bestT = Infinity; let bestP: Vec | null = null;
  for (const o of others) for (let i = 0; i < o.length - 1; i++) {
    const c = o[i]!, d = o[i + 1]!;
    const sx = d.x - c.x, sy = d.y - c.y;
    const den = ux * sy - uy * sx;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((c.x - b.x) * sy - (c.y - b.y) * sx) / den;
    const u = ((c.x - b.x) * uy - (c.y - b.y) * ux) / den;
    if (t > 1e-6 && u >= 0 && u <= 1 && t < bestT) { bestT = t; bestP = { x: b.x + ux * t, y: b.y + uy * t }; }
  }
  return bestP ? [...pts, bestP] : null;
}

/** Flood-hatch target: topmost closed shape containing the point (rect bbox / polygon inside test). */
export function findHatchTarget(shapes: Shape[], p: Vec): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]!;
    const closed = s.kind === 'rect' || s.kind === 'polygon' || s.kind === 'hatch' || (s.kind === 'path' && s.points.length >= 3);
    if (!closed) continue;
    if (hitTest(s, p, 0)) return s;
  }
  return null;
}

/** Join two open paths by their closest endpoints (reversing B when needed). Returns merged points or null. */
export function joinPaths(a: Vec[], b: Vec[]): Vec[] | null {
  if (a.length < 2 || b.length < 2) return null;
  const ends: { pa: Vec; pb: Vec; revA: boolean; revB: boolean; d: number }[] = [];
  const aEnds = [{ p: a[0]!, rev: true }, { p: a[a.length - 1]!, rev: false }];
  const bEnds = [{ p: b[0]!, rev: false }, { p: b[b.length - 1]!, rev: true }];
  for (const ae of aEnds) for (const be of bEnds) ends.push({ pa: ae.p, pb: be.p, revA: ae.rev, revB: be.rev, d: dist(ae.p, be.p) });
  ends.sort((x, y) => x.d - y.d);
  const best = ends[0]!;
  const A = best.revA ? [...a].reverse() : a;
  const B = best.revB ? [...b].reverse() : b;
  return [...A, ...B];
}
/** Split a path into two at its middle point (shared). Returns [first, second] or null. */
export function splitPath(pts: Vec[]): [Vec[], Vec[]] | null {
  if (pts.length < 4) return null;
  const mid = Math.floor(pts.length / 2);
  return [pts.slice(0, mid + 1), pts.slice(mid)];
}

/** Deep-copy shapes with new ids and an offset (for copy/paste & duplicate). */
export function cloneShapesWithOffset(shapes: Shape[], dx: number, dy: number, idGen: () => string): Shape[] {
  return shapes.map(s => ({ ...s, id: idGen(), name: s.name + ' copy', points: s.points.map(q => ({ x: q.x + dx, y: q.y + dy })) }));
}

/** Fillet interior corners of a path with radius r (quadratic arc sampled at 1/4,1/2,3/4). */
export function filletPath(pts: Vec[], r: number, closed = false): Vec[] {
  if (r <= 0 || pts.length < 3) return pts;
  const idxs = closed ? pts.map((_, i) => i) : pts.slice(1, -1).map((_, i) => i + 1);
  const out: Vec[] = closed ? [] : [pts[0]!];
  const corner = (i: number) => {
    const n = pts.length;
    const prev = pts[(i - 1 + n) % n]!, curr = pts[i % n]!, next = pts[(i + 1) % n]!;
    if (!closed && (i === 0 || i === n - 1)) return null;
    const v1 = { x: prev.x - curr.x, y: prev.y - curr.y }, v2 = { x: next.x - curr.x, y: next.y - curr.y };
    const l1 = Math.hypot(v1.x, v1.y), l2 = Math.hypot(v2.x, v2.y);
    if (!l1 || !l2) return null;
    const u1 = { x: v1.x / l1, y: v1.y / l1 }, u2 = { x: v2.x / l2, y: v2.y / l2 };
    const dot = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y));
    const theta = Math.acos(dot);
    let t = r / Math.tan(theta / 2);
    if (!isFinite(t) || t <= 0) t = r;
    t = Math.min(t, l1 * 0.45, l2 * 0.45);
    return { curr, A: { x: curr.x + u1.x * t, y: curr.y + u1.y * t }, B: { x: curr.x + u2.x * t, y: curr.y + u2.y * t } };
  };
  for (const i of idxs) {
    const c = corner(i);
    if (!c) { if (!closed) out.push(pts[i]!); continue; }
    out.push(c.A);
    for (const tt of [0.25, 0.5, 0.75]) {
      const mt = 1 - tt;
      out.push({ x: mt * mt * c.A.x + 2 * mt * tt * c.curr.x + tt * tt * c.B.x, y: mt * mt * c.A.y + 2 * mt * tt * c.curr.y + tt * tt * c.B.y });
    }
    out.push(c.B);
  }
  if (!closed) out.push(pts[pts.length - 1]!);
  return out.length >= 2 ? out : pts;
}
export interface PtBox { x1: number; y1: number; x2: number; y2: number; }
/** Alignment deltas (Illustrator/CAD ALIGN) for a set of bounding boxes. */
export function alignDeltas(boxes: PtBox[], mode: 'left' | 'centerX' | 'right' | 'top' | 'middleY' | 'bottom'): { dx: number; dy: number }[] {
  if (!boxes.length) return [];
  const minX = Math.min(...boxes.map(b => b.x1)), maxX = Math.max(...boxes.map(b => b.x2));
  const minY = Math.min(...boxes.map(b => b.y1)), maxY = Math.max(...boxes.map(b => b.y2));
  return boxes.map(b => {
    let dx = 0, dy = 0;
    if (mode === 'left') dx = minX - b.x1;
    if (mode === 'right') dx = maxX - b.x2;
    if (mode === 'centerX') dx = (minX + maxX) / 2 - (b.x1 + b.x2) / 2;
    if (mode === 'top') dy = minY - b.y1;
    if (mode === 'bottom') dy = maxY - b.y2;
    if (mode === 'middleY') dy = (minY + maxY) / 2 - (b.y1 + b.y2) / 2;
    return { dx, dy };
  });
}

/** Chaikin corner-cutting smoothing (preserves endpoints) — pencil/freehand feel. */
export function chaikin(pts: Vec[], iterations = 2): Vec[] {
  if (pts.length < 3) return pts;
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    const next: Vec[] = [out[0]!];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i]!, b = out[i + 1]!;
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}
/** Join two paths at SPECIFIC chosen endpoints (CAD JOIN by endpoints). */
export function joinPathsAt(a: Vec[], aEnd: 'start' | 'end', b: Vec[], bEnd: 'start' | 'end'): Vec[] | null {
  if (a.length < 2 || b.length < 2) return null;
  const A = aEnd === 'start' ? [...a].reverse() : a;
  const B = bEnd === 'end' ? [...b].reverse() : b; // chosen end becomes B's first point
  return [...A, ...B];
}
/** Shape bboxes intersecting a marquee rectangle (rubber-band selection). */
export function shapesInMarquee<T extends { points: Vec[] }>(shapes: T[], m: { x1: number; y1: number; x2: number; y2: number }): T[] {
  const rx1 = Math.min(m.x1, m.x2), rx2 = Math.max(m.x1, m.x2), ry1 = Math.min(m.y1, m.y2), ry2 = Math.max(m.y1, m.y2);
  return shapes.filter(s => { if (!s.points.length) return false; const b = bbox(s.points); return !(b.x2 < rx1 || b.x1 > rx2 || b.y2 < ry1 || b.y1 > ry2); });
}

/** Wall polygon corners for a double-line wall from a to b with thickness t (mm). */
export function wallPolygonPoints(a: Vec, b: Vec, t: number): Vec[] {
  let dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
  const nx = -dy * t / 2, ny = dx * t / 2;
  return [
    { x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny },
  ];
}
/** Angle in degrees at vertex between points p1-vertex and p2-vertex (0..180). */
export function angleDegAt(v: Vec, p1: Vec, p2: Vec): number {
  const a1 = Math.atan2(p1.y - v.y, p1.x - v.x), a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
  let d = Math.abs(a2 - a1) * 180 / Math.PI;
  if (d > 180) d = 360 - d;
  return d;
}

/** Centreline of a 4-point wall polygon (corners ordered a+n, b+n, b−n, a−n as built by wallPolygonPoints). */
export function wallCenterline(pts: Vec[]): { a: Vec; b: Vec; thickness: number; length: number } | null {
  if (pts.length !== 4) return null;
  const [p0, p1, p2, p3] = pts as [Vec, Vec, Vec, Vec];
  const a = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 };
  const b = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const thickness = (dist(p0, p3) + dist(p1, p2)) / 2;
  const length = dist(a, b);
  if (!(length > 0) || !(thickness > 0)) return null;
  return { a, b, thickness, length };
}

export interface WallOpening {
  pieces: Vec[][]; gapStart: Vec; gapEnd: Vec; angleDeg: number; thickness: number; perpDist: number; alongMm: number;
}
/** Punch an opening of openingMm centred on the wall centreline at the click projection.
 *  Returns the remaining wall piece polygons (pieces <25 mm long are dropped), or null if not a wall quad. */
export function wallOpeningAt(wallPts: Vec[], click: Vec, openingMm: number): WallOpening | null {
  const c = wallCenterline(wallPts);
  if (!c) return null;
  const dx = (c.b.x - c.a.x) / c.length, dy = (c.b.y - c.a.y) / c.length;
  const along = Math.max(0, Math.min(c.length, (click.x - c.a.x) * dx + (click.y - c.a.y) * dy));
  const foot = { x: c.a.x + dx * along, y: c.a.y + dy * along };
  const perpDist = dist(click, foot);
  const half = openingMm / 2;
  const g0 = Math.max(0, along - half), g1 = Math.min(c.length, along + half);
  const at = (t: number): Vec => ({ x: c.a.x + dx * t, y: c.a.y + dy * t });
  const pieces: Vec[][] = [];
  if (g0 >= 25) pieces.push(wallPolygonPoints(c.a, at(g0), c.thickness));
  if (c.length - g1 >= 25) pieces.push(wallPolygonPoints(at(g1), c.b, c.thickness));
  return {
    pieces,
    gapStart: at(g0), gapEnd: at(g1),
    angleDeg: Math.atan2(dy, dx) * 180 / Math.PI,
    thickness: c.thickness, perpDist, alongMm: along,
  };
}
