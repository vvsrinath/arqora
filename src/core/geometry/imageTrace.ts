import type { Vec } from '../model/types';
import { douglasPeucker } from './utils';

// Sauvola / Bradley thresholding on grayscale
export function sauvola(gray: Uint8ClampedArray, w:number, h:number, k=0.2, window=31): Uint8ClampedArray {
  const out=new Uint8ClampedArray(gray.length); const half=Math.floor(window/2);
  // integral image
  const integral=new Float32Array((w+1)*(h+1)); const integralSq=new Float32Array((w+1)*(h+1));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const v=gray[y*w+x]!; integral[(y+1)*(w+1)+x+1]=v+integral[y*(w+1)+x+1]!+integral[(y+1)*(w+1)+x]!-integral[y*(w+1)+x]!; integralSq[(y+1)*(w+1)+x+1]=v*v+integralSq[y*(w+1)+x+1]!+integralSq[(y+1)*(w+1)+x]!-integralSq[y*(w+1)+x]!; }
  const R=128;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const x1=Math.max(0,x-half),x2=Math.min(w-1,x+half),y1=Math.max(0,y-half),y2=Math.min(h-1,y+half);
    const cnt=(x2-x1+1)*(y2-y1+1);
    const sum=integral[(y2+1)*(w+1)+x2+1]!-integral[y1*(w+1)+x2+1]!-integral[(y2+1)*(w+1)+x1]!+integral[y1*(w+1)+x1]!;
    const sumSq=integralSq[(y2+1)*(w+1)+x2+1]!-integralSq[y1*(w+1)+x2+1]!-integralSq[(y2+1)*(w+1)+x1]!+integralSq[y1*(w+1)+x1]!;
    const mean=sum/cnt; const variance=Math.max(0,sumSq/cnt-mean*mean); const std=Math.sqrt(variance);
    const thr=mean*(1+k*((std/R)-1));
    const idx=y*w+x; out[idx]=gray[idx]!<thr?0:255;
  } return out;
}
export function bradley(gray:Uint8ClampedArray,w:number,h:number,t=0.15):Uint8ClampedArray{
  const out=new Uint8ClampedArray(gray.length); const integral=new Float32Array((w+1)*(h+1));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const v=gray[y*w+x]!; integral[(y+1)*(w+1)+x+1]=v+integral[y*(w+1)+x+1]!+integral[(y+1)*(w+1)+x]!-integral[y*(w+1)+x]!; }
  const s=Math.max(1,Math.floor(w/8));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const x1=Math.max(0,x-s),x2=Math.min(w-1,x+s),y1=Math.max(0,y-s),y2=Math.min(h-1,y+s);
    const cnt=(x2-x1+1)*(y2-y1+1); const sum=integral[(y2+1)*(w+1)+x2+1]!-integral[y1*(w+1)+x2+1]!-integral[(y2+1)*(w+1)+x1]!+integral[y1*(w+1)+x1]!;
    const idx=y*w+x; out[idx]=gray[idx]! < (sum/cnt)*(1-t) ? 0:255;
  } return out;
}
// Zhang-Suen thinning on binary (0=foreground ink)
export function thin(binary:Uint8ClampedArray,w:number,h:number):Uint8ClampedArray{
  let img=new Uint8ClampedArray(binary.map(v=>v===0?1:0));
  const neighbours=(x:number,y:number)=>{ const g=(xx:number,yy:number)=> (xx<0||yy<0||xx>=w||yy>=h)?0:img[yy*w+xx]!; return [g(x,y-1),g(x+1,y-1),g(x+1,y),g(x+1,y+1),g(x,y+1),g(x-1,y+1),g(x-1,y),g(x-1,y-1)]; };
  let changed=true; let iter=0;
  while(changed && iter<200){
    changed=false; iter++;
    for(const step of [0,1]){
      const toRemove:number[]=[];
      for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
        const idx=y*w+x; if(!img[idx]!) continue;
        const p=neighbours(x,y); const B=p.reduce((a,b)=>a+b,0); if(B<2||B>6) continue;
        let A=0; for(let i=0;i<8;i++) if(p[i]! ===0&&p[(i+1)%8]! ===1) A++;
        if(A!==1) continue;
        if(step===0){ if(p[0]!*p[2]!*p[4]! !==0) continue; if(p[2]!*p[4]!*p[6]! !==0) continue; }
        else { if(p[0]!*p[2]!*p[6]! !==0) continue; if(p[0]!*p[4]!*p[6]! !==0) continue; }
        toRemove.push(idx);
      }
      if(toRemove.length){ changed=true; toRemove.forEach(i=>img[i]=0); }
    }
  }
  return img;
}
// Trace skeleton pixels into polylines by walking neighbours
export function skeletonToPolylines(skel:Uint8ClampedArray,w:number,h:number, scaleToMm:(p:Vec)=>Vec, simplifyEps=1.5): Vec[][] {
  const visited=new Uint8Array(w*h); const lines:Vec[][]=[];
  const dirs:[number,number][]=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  const nbrs=(x:number,y:number)=>dirs.map(([dx,dy])=>[x+dx,y+dy] as const).filter(([nx,ny])=>nx>=0&&ny>=0&&nx<w&&ny<h&&skel[ny*w+nx]! ===1);
  const isEndpoint=(x:number,y:number)=>nbrs(x,y).length===1;
  // start at endpoints first
  const walk=(sx:number,sy:number)=>{
    const path:[number,number][]=[[sx,sy]]; visited[sy*w+sx]=1;
    let prevX=-1,prevY=-1,cx=sx,cy=sy;
    for(let guard=0;guard<10000;guard++){
      const ns=nbrs(cx,cy).filter(([nx,ny])=>!(nx===prevX&&ny===prevY));
      const next=ns.find(([nx,ny])=>!visited[ny*w+nx]!) || ns[0]!;
      if(!next) break;
      const [nx,ny]=next; if(visited[ny*w+nx]! && !(nx===sx&&ny===sy)) break;
      prevX=cx;prevY=cy;cx=nx;cy=ny; visited[cy*w+cx]=1; path.push([cx,cy]);
      if(cx===sx&&cy===sy) break;
    }
    return path;
  };
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ if(skel[y*w+x]! ===1&&!visited[y*w+x]!&&isEndpoint(x,y)){ const p=walk(x,y); if(p.length>2) lines.push(p.map(([px,py])=>scaleToMm({x:px,y:py}))); } }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ if(skel[y*w+x]! ===1&&!visited[y*w+x]!){ const p=walk(x,y); if(p.length>2) lines.push(p.map(([px,py])=>scaleToMm({x:px,y:py}))); } }
  return lines.map(l=>douglasPeucker(l,simplifyEps)).filter(l=>l.length>=2);
}
// Marching squares contours for filled mode -> polygon point rings (pixel coords)
export function marchingContours(binary:Uint8ClampedArray,w:number,h:number): [number,number][][] {
  // simple edge tracing: find boundary pixels and chain them
  const isInk=(x:number,y:number)=> x>=0&&y>=0&&x<w&&y<h&&binary[y*w+x]! ===0;
  const visited=new Uint8Array(w*h); const contours:[number,number][][]=[];
  const dirs8:[number,number][]=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    if(!isInk(x,y)||visited[y*w+x]!) continue;
    // only start on boundary
    if(isInk(x-1,y)&&isInk(x+1,y)&&isInk(x,y-1)&&isInk(x,y+1)) continue;
    const path:[number,number][]=[]; let cx=x,cy=y,px=-1,py=-1;
    for(let g=0;g<20000;g++){
      path.push([cx,cy]); visited[cy*w+cx]=1;
      // next neighbour that is ink, unvisited, prefer continuing direction and boundary
      let found:[number,number]|null=null;
      for(const [dx,dy] of dirs8){ const nx=cx+dx,ny=cy+dy; if(nx===px&&ny===py) continue; if(isInk(nx,ny)&&!visited[ny*w+nx]!){ 
        // boundary check: has non-ink neighbour
        if(!isInk(nx-1,ny)||!isInk(nx+1,ny)||!isInk(nx,ny-1)||!isInk(nx,ny+1)){ found=[nx,ny]; break; } } }
      if(!found) break;
      px=cx;py=cy;cx=found[0]!;cy=found[1]!;
      if(cx===x&&cy===y) break;
    }
    if(path.length>8) contours.push(path);
  }
  return contours.map(c=>douglasPeucker(c.map(([x,y])=>({x,y})),1.5).map(p=>[p.x,p.y] as [number,number]));
}
export function denoise(binary:Uint8ClampedArray,w:number,h:number,minComponent=6):Uint8ClampedArray{
  // remove isolated ink components smaller than minComponent (flood fill)
  const visited=new Uint8Array(w*h); const out=new Uint8ClampedArray(binary);
  const stack:[number,number][]=[];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const idx=y*w+x; if(binary[idx]! !==0||visited[idx]!) continue;
    const comp:number[]=[]; stack.length=0; stack.push([x,y]); visited[idx]=1;
    while(stack.length){ const [cx,cy]=stack.pop()!; comp.push(cy*w+cx);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]] as const){ const nx=cx+dx,ny=cy+dy; if(nx<0||ny<0||nx>=w||ny>=h) continue; const ni=ny*w+nx; if(binary[ni]! ===0&&!visited[ni]!){ visited[ni]=1; stack.push([nx,ny]); } } }
    if(comp.length<minComponent) comp.forEach(i=>out[i]=255);
  } return out;
}
export function enhanceGray(src:Uint8ClampedArray,w:number,h:number, contrast=1.3, brightness=0):Uint8ClampedArray{
  // illumination correction via large-radius box blur division + contrast stretch
  const r=Math.max(5,Math.floor(w/16)); const blur=new Float32Array(w*h);
  const integral=new Float32Array((w+1)*(h+1));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const v=src[y*w+x]!; integral[(y+1)*(w+1)+x+1]=v+integral[y*(w+1)+x+1]!+integral[(y+1)*(w+1)+x]!-integral[y*(w+1)+x]!; }
  const out=new Uint8ClampedArray(w*h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const x1=Math.max(0,x-r),x2=Math.min(w-1,x+r),y1=Math.max(0,y-r),y2=Math.min(h-1,y+r);
    const cnt=(x2-x1+1)*(y2-y1+1); const sum=integral[(y2+1)*(w+1)+x2+1]!-integral[y1*(w+1)+x2+1]!-integral[(y2+1)*(w+1)+x1]!+integral[y1*(w+1)+x1]!;
    const bg=sum/cnt||1; let v=(src[y*w+x]!/bg)*255; v=128+(v-128)*contrast+brightness;
    out[y*w+x]=Math.max(0,Math.min(255,v));
  } return out;
}

/** Harris corner detection (downscaled internally) → best 4 paper corners in full-image coords, or null. */
export function autoPaperCorners(img: HTMLImageElement): Vec[] | null {
  const W = 360, scale = W / img.width, H = Math.max(10, Math.round(img.height * scale));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const gray = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
  const Ix = new Float32Array(W * H), Iy = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    Ix[i] = gray[i + 1]! - gray[i - 1]!;
    Iy[i] = gray[(y + 1) * W + x]! - gray[(y - 1) * W + x]!;
  }
  const box = (arr: Float32Array, x: number, y: number, r: number) => { let s = 0, n = 0; for (let j = -r; j <= r; j++) for (let i2 = -r; i2 <= r; i2++) { const xx = x + i2, yy = y + j; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { s += arr[yy * W + xx]!; n++; } } return s / Math.max(1, n); };
  const cand: { x: number; y: number; r: number }[] = [];
  const Ix2 = new Float32Array(W * H), Iy2 = new Float32Array(W * H), Ixy = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { Ix2[i] = Ix[i]! * Ix[i]!; Iy2[i] = Iy[i]! * Iy[i]!; Ixy[i] = Ix[i]! * Iy[i]!; }
  const k = 0.04;
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const sxx = box(Ix2, x, y, 2), syy = box(Iy2, x, y, 2), sxy = box(Ixy, x, y, 2);
    const det = sxx * syy - sxy * sxy, tr = sxx + syy;
    cand.push({ x, y, r: det - k * tr * tr });
  }
  cand.sort((a, b) => b.r - a.r);
  // non-max suppression: keep strongest, suppress neighbours within 12px
  const kept: typeof cand = [];
  for (const cd of cand) { if (kept.length >= 60) break; if (!kept.some(q => Math.hypot(q.x - cd.x, q.y - cd.y) < 14)) kept.push(cd); }
  if (kept.length < 4) return null;
  const pick = (fn: (p: { x: number; y: number }) => number, dir: 1 | -1) => kept.reduce((best, q) => (dir * fn(q) > dir * fn(best) ? q : best), kept[0]!);
  const TL = pick(p => p.x + p.y, -1), BR = pick(p => p.x + p.y, 1), TR = pick(p => p.x - p.y, 1), BL = pick(p => p.x - p.y, -1);
  const pts = [TL, TR, BR, BL];
  if (new Set(pts.map(p => `${p.x},${p.y}`)).size < 4) return null;
  // sanity: quad should cover a decent area
  const area = Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % 4]!; return a + p.x * q.y - q.x * p.y; }, 0) / 2);
  if (area < W * H * 0.08) return null;
  return pts.map(p => ({ x: p.x / scale, y: p.y / scale }));
}

export interface PhotoQuality { score: number; sharpness: number; glarePct: number; darkPct: number; hints: string[]; }
/** Analyse a grayscale buffer: sharpness (mean Sobel magnitude), glare/dark clipping %. Kid-friendly hints. */
export function analyzeGray(gray: Uint8ClampedArray, w: number, h: number): PhotoQuality {
  let gradSum = 0, gradN = 0, glare = 0, dark = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = gray[i + 1]! - gray[i - 1]!, gy = gray[i + w]! - gray[i - w]!;
    gradSum += Math.abs(gx) + Math.abs(gy); gradN++;
  }
  for (let i = 0; i < gray.length; i++) { if (gray[i]! > 250) glare++; if (gray[i]! < 25) dark++; }
  const sharpness = gradN ? gradSum / gradN : 0;
  const glarePct = (glare / Math.max(1, gray.length)) * 100;
  const darkPct = (dark / Math.max(1, gray.length)) * 100;
  const hints: string[] = [];
  let score = 100;
  if (sharpness < 6) { hints.push('Photo looks blurry. Hold the phone steady, tap to focus on the drawing, and take the photo again.'); score -= 35; }
  else if (sharpness < 14) { hints.push('A little soft. Tap on the drawing to focus, then retake if lines look fuzzy.'); score -= 15; }
  if (glarePct > 8) { hints.push('Bright glare patch found. Tilt the paper/phone so the light does not shine into the camera.'); score -= 25; }
  if (darkPct > 45) { hints.push('Photo is very dark. Add more light or move closer to a window/lamp.'); score -= 20; }
  if (!hints.length) hints.push('Photo looks clear — great! You can trace it now.');
  return { score: Math.max(0, Math.min(100, Math.round(score))), sharpness: +sharpness.toFixed(1), glarePct: +glarePct.toFixed(1), darkPct: +darkPct.toFixed(1), hints };
}
export function analyzeImage(img: HTMLImageElement): PhotoQuality | null {
  try {
    const W = 320, H = Math.max(8, Math.round(320 * img.height / Math.max(1, img.width)));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); if (!ctx) return null;
    ctx.drawImage(img, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const gray = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) gray[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
    return analyzeGray(gray, W, H);
  } catch { return null; }
}

/** Find overlap width (in downscaled px) between two grayscale images placed side-by-side (h) or stacked (v).
 *  Assumes the images are roughly row/column aligned (guided capture). Returns best overlap + mean abs error. */
export function findOverlapOffset(a: Float32Array, aw: number, ah: number, b: Float32Array, bw: number, bh: number, axis: 'h' | 'v'): { overlap: number; error: number } {
  let best = { overlap: 0, error: Infinity };
  if (axis === 'h') {
    const minOv = Math.max(4, Math.floor(Math.min(aw, bw) * 0.05));
    const maxOv = Math.floor(Math.min(aw, bw) * 0.6);
    for (let ov = minOv; ov <= maxOv; ov += 2) {
      let sum = 0, n = 0;
      const rows = Math.min(ah, bh), x0a = aw - ov;
      for (let y = 0; y < rows; y += 2) for (let x = 0; x < ov; x += 2) {
        sum += Math.abs(a[y * aw + x0a + x]! - b[y * bw + x]!); n++;
      }
      const err = n ? sum / n : Infinity;
      if (err < best.error) best = { overlap: ov, error: err };
    }
  } else {
    const minOv = Math.max(4, Math.floor(Math.min(ah, bh) * 0.05));
    const maxOv = Math.floor(Math.min(ah, bh) * 0.6);
    for (let ov = minOv; ov <= maxOv; ov += 2) {
      let sum = 0, n = 0;
      const cols = Math.min(aw, bw), y0a = ah - ov;
      for (let x = 0; x < cols; x += 2) for (let y = 0; y < ov; y += 2) {
        sum += Math.abs(a[(y0a + y) * aw + x]! - b[y * bw + x]!); n++;
      }
      const err = n ? sum / n : Infinity;
      if (err < best.error) best = { overlap: ov, error: err };
    }
  }
  return best;
}
export function grayOfImage(img: HTMLImageElement, targetW = 480): { gray: Float32Array; w: number; h: number } | null {
  try {
    const scale = Math.min(1, targetW / Math.max(1, img.width));
    const w = Math.max(8, Math.round(img.width * scale)), h = Math.max(8, Math.round(img.height * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.299 * d[i * 4]! + 0.587 * d[i * 4 + 1]! + 0.114 * d[i * 4 + 2]!;
    return { gray, w, h };
  } catch { return null; }
}
