import React, { useEffect, useRef, useState } from 'react';
import type { ArqoraProject, Vec } from '../../core/model/types';
import { makeShape, uid } from '../../core/model/types';
import { sauvola, bradley, thin, skeletonToPolylines, marchingContours, denoise, enhanceGray, autoPaperCorners, analyzeImage, findOverlapOffset, grayOfImage, type PhotoQuality } from '../../core/geometry/imageTrace';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { shapeToSvg } from '../../core/geometry/svg';
import { homography, applyH, dist } from '../../core/geometry/utils';
import { getPerfSettings, downscaleImageFile, loadImg } from '../../core/perf';
import { useT } from '../../core/i18n';
import { simplifyPointsWasm, loadKernel, sauvolaWasm, thinWasm, bradleyWasm, enhanceWasm, denoiseWasm } from '../../core/wasm/kernel';
const loadKernelExport = loadKernel;

export interface RoomDim { name: string; longestM: number; areaM2: number; centroid: {x:number;y:number}; edge: [{x:number;y:number},{x:number;y:number}] }
export function tracedRoomDims(shapes: {kind:string;name:string;points:{x:number;y:number}[]}[], factor: number): RoomDim[] {
  const out: RoomDim[] = [];
  for (const sh of shapes) {
    if (sh.kind !== 'rect' && sh.kind !== 'polygon' && sh.kind !== 'polyline') continue;
    const pts = sh.points;
    if (pts.length < 2) continue;
    // rect -> corners
    let corners = pts;
    if (sh.kind === 'rect') { const xs = pts.map(q => q.x), ys = pts.map(q => q.y); const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys); corners = [{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}]; }
    let area2 = 0; for (let i = 0; i < corners.length; i++) { const a = corners[i]!, b = corners[(i + 1) % corners.length]!; area2 += a.x * b.y - b.x * a.y; }
    const areaPaperMm2 = Math.abs(area2 / 2);
    let longest = 0, edge: RoomDim['edge'] = [corners[0]!, corners[1]! || corners[0]!];
    const n = sh.kind === 'rect' || sh.kind === 'polygon' ? corners.length : corners.length - 1;
    for (let i = 0; i < n; i++) { const a = corners[i]!, b = corners[(i + 1) % corners.length]!; const d = Math.hypot(b.x - a.x, b.y - a.y); if (d > longest) { longest = d; edge = [a, b]; } }
    const cen = corners.reduce((acc, q) => ({ x: acc.x + q.x / corners.length, y: acc.y + q.y / corners.length }), { x: 0, y: 0 });
    out.push({ name: sh.name, longestM: (longest * factor) / 1000, areaM2: (areaPaperMm2 * factor * factor) / 1e6, centroid: cen, edge });
  }
  return out;
}
interface Props { project: ArqoraProject; update:(fn:(p:ArqoraProject)=>ArqoraProject,label?:string)=>void; notify:(m:string)=>void; goDraw?:()=>void; onCameraCapture?:()=>void; }

/** Shape naming for traces: legacy single-trace names, or per-page batch names. Pure + exported for tests. */
export function traceShapeName(prefix: string | undefined, kind: 'line' | 'poche', i: number): string {
  if (prefix) return `${prefix} ${kind === 'line' ? 'line' : 'poché'} ${i + 1}`;
  return kind === 'line' ? `Trace line ${i + 1}` : `Poché ${i + 1}`;
}
export interface BatchQueueItem { id: string; seq: number; fileName: string; img: HTMLImageElement; status: 'pending' | 'running' | 'done' | 'failed'; shapes: number; error?: string; }

export default function TraceStudio({project, update, notify, goDraw, onCameraCapture}:Props){
  const tr=useT();
  const [img,setImg]=useState<HTMLImageElement|null>(null);
  const imgRef=useRef<HTMLImageElement|null>(null);
  const [imgName,setImgName]=useState('');
  const [corners,setCorners]=useState<Vec[]|null>(null);
  const [dragIdx,setDragIdx]=useState<number|null>(null);
  const [method,setMethod]=useState<'sauvola'|'bradley'|'manual'>('sauvola');
  const [threshold,setThreshold]=useState(180);
  const [mode,setMode]=useState<'centerline'|'filled'>('centerline');
  const [cleanedUrl,setCleanedUrl]=useState<string|null>(null);
  const [binary,setBinary]=useState<{data:Uint8ClampedArray;w:number;h:number}|null>(null);
  const binaryRef=useRef<{data:Uint8ClampedArray;w:number;h:number}|null>(null);
  const [busy,setBusy]=useState(0);
  const [sheet,setSheet]=useState('A3'); const [calA,setCalA]=useState<Vec|null>(null); const [calB,setCalB]=useState<Vec|null>(null); const [calMm,setCalMm]=useState(1000);
  const [overlay,setOverlay]=useState(0.6); const [quality,setQuality]=useState<PhotoQuality|null>(null); const [compare,setCompare]=useState<'overlay'|'split'|'original'|'vector'>('overlay');
  const [generatedIds,setGeneratedIds]=useState<string[]>([]);
  const generatedIdsRef=useRef<string[]>([]);
  const [queue,setQueue]=useState<BatchQueueItem[]>([]); const [queueRunning,setQueueRunning]=useState(false);
  const queueRef=useRef<BatchQueueItem[]>([]); const queueSeqRef=useRef(0); const queueCancelRef=useRef(false); const batchRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{ imgRef.current=img; },[img]);
  useEffect(()=>{ queueRef.current=queue; },[queue]);
  const [stitchAxis,setStitchAxis]=useState<'h'|'v'>('h'); const [cornersTouched,setCornersTouched]=useState(false); const [scanMode,setScanMode]=useState<'bw'|'gray'|'photo'>('bw'); const [scanUrl,setScanUrl]=useState<string|null>(null); const [warpedUrl,setWarpedUrl]=useState<string|null>(null); const [ba2,setBa2]=useState(55); const [cornerLoupe,setCornerLoupe]=useState<{cx:number;cy:number;fx:number;fy:number}|null>(null); const stitchRef=useRef<HTMLInputElement>(null);
  const [pdfPages,setPdfPages]=useState(0); const [pdfPage,setPdfPage]=useState(1); const pdfBufRef=useRef<ArrayBuffer|null>(null); const activeWorkerRef=useRef<Worker|null>(null); const cancelledRef=useRef(false);
  const canvasRef=useRef<HTMLCanvasElement>(null); const wrapRef=useRef<HTMLDivElement>(null); const fileRef=useRef<HTMLInputElement>(null); const camRef=useRef<HTMLInputElement>(null);

  const SHEETS:Record<string,[number,number]>={A4:[210,297],A3:[297,420],A2:[420,594],A1:[594,841],A0:[841,1189]};

  const applyAutoCorners=(im:HTMLImageElement)=>{
    try{ const found=autoPaperCorners(im); if(found){ setCorners(found); setCornersTouched(true); return true; } }catch{}
    return false;
  };
  const loadFile=async(f:File)=>{
    if(f.name.toLowerCase().endsWith('.pdf')){
      try{
        notify('Opening PDF page 1… (pdf.js loads only now, to keep the app fast)');
        const pdfjs:any = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const rawBuf = await f.arrayBuffer(); pdfBufRef.current = rawBuf;
        const buf = new Uint8Array(rawBuf.slice(0));
        const pdf = await pdfjs.getDocument({ data: buf }).promise;
        setPdfPages(pdf.numPages); setPdfPage(1);
        const page = await pdf.getPage(1);
        const perf0 = getPerfSettings();
        const base = page.getViewport({ scale: 1 });
        const sc = Math.min(((300/72)) * (perf0.light? 0.45: 0.75), (perf0.light? perf0.maxImageDim*2: 2600) / Math.max(base.width, base.height), 3.2);
        const vp = page.getViewport({ scale: sc });
        const pc = document.createElement('canvas'); pc.width = Math.round(vp.width); pc.height = Math.round(vp.height);
        await page.render({ canvasContext: pc.getContext('2d')!, viewport: vp }).promise;
        const im = await loadImg(pc.toDataURL('image/png'));
        setImg(im); setImgName(f.name+' · page 1/'+pdf.numPages); setCorners([{x:10,y:10},{x:im.width-10,y:10},{x:im.width-10,y:im.height-10},{x:10,y:im.height-10}]); setBinary(null); setCleanedUrl(null); setGeneratedIds([]);
        notify(`PDF rendered: page 1 of ${pdf.numPages}. Use Page ‹ › below to switch pages. Drag corners if needed, then Clean → Generate vectors.`);
        return;
      }catch(e:any){ notify(`Could not open that PDF (${e?.message||'unsupported/encrypted'}). Try a photo or PNG export.`); return; }
    }
    try{ const perf=getPerfSettings(); const small=await downscaleImageFile(f, perf.maxImageDim); const im=await loadImg(small); setImg(im); setImgName(f.name); setQuality(analyzeImage(im)); setCorners([{x:20,y:20},{x:im.width-20,y:20},{x:im.width-20,y:im.height-20},{x:20,y:im.height-20}]); setCornersTouched(false); setScanUrl(null); const autoOk=applyAutoCorners(im); setBinary(null); setCleanedUrl(null); setGeneratedIds([]); notify(autoOk? `Loaded “${f.name}” — paper corners found automatically (drag to fine-tune).` : `Loaded “${f.name}” — made smaller (${im.width}×${im.height}px) so it runs smoothly${perf.light?' on this phone':''}. Drag the 4 corners to your sheet edges.`); }catch{ notify('Could not load that image. Try JPG/PNG/WebP.'); }
  };

  const warpCanvas=(cornersOverride?:Vec[]): {canvas:HTMLCanvasElement; w:number; h:number} | null =>{
    const cs = cornersOverride || corners;
    const srcImg = imgRef.current || img;
    if(!srcImg||!cs) return null;
    const [sw,sh]=SHEETS[sheet]!; const scale=2; // px per mm in target (preview res)
    const tw=sw*scale, th=sh*scale;
    const hM=homography([{x:0,y:0},{x:tw,y:0},{x:tw,y:th},{x:0,y:th}], cs); // destination(swatch) -> source image? We need dst->src mapping for sampling
    if(!hM) return null;
    const c=document.createElement('canvas'); c.width=tw; c.height=th; const ctx=c.getContext('2d')!;
    // sample source via temp canvas drawImage with inverse? Use homography from source corners to dest then draw triangles is complex.
    // Simpler: build inverse mapping dest->source using homography(corners -> dest) then invert numerically by swapping: recompute with src=corners dst=rect, then invert matrix.
    const H=homography(cs,[{x:0,y:0},{x:tw,y:0},{x:tw,y:th},{x:0,y:th}]);
    if(!H) return null;
    const inv=invert3(H); if(!inv) return null;
    const srcC=document.createElement('canvas'); srcC.width=srcImg.width; srcC.height=srcImg.height; srcC.getContext('2d')!.drawImage(srcImg,0,0);
    const srcData=srcC.getContext('2d')!.getImageData(0,0,srcImg.width,srcImg.height);
    const out=ctx.createImageData(tw,th);
    for(let y=0;y<th;y++) for(let x=0;x<tw;x++){
      const s=applyH(inv,{x,y}); const sx=Math.round(s.x), sy=Math.round(s.y); const oi=(y*tw+x)*4;
      if(sx>=0&&sy>=0&&sx<srcImg.width&&sy<srcImg.height){ const si=(sy*srcImg.width+sx)*4; out.data[oi]=srcData.data[si]!; out.data[oi+1]=srcData.data[si+1]!; out.data[oi+2]=srcData.data[si+2]!; out.data[oi+3]=255; }
      else { out.data[oi]=255; out.data[oi+1]=255; out.data[oi+2]=255; out.data[oi+3]=255; }
    }
    ctx.putImageData(out,0,0); return {canvas:c,w:tw,h:th};
  };
  function invert3(h:number[]):number[]|null{
    const [a=0,b=0,c=0,d=0,e=0,f=0,g=0,hh=0,i=0]=h; const A=e*i-f*hh, B=-(d*i-f*g), C=d*hh-e*g; const det=a*A+b*B+c*C; if(Math.abs(det)<1e-12) return null;
    return [A/det, (-(b*i-c*hh))/det, (b*f-c*e)/det, B/det, (a*i-c*g)/det, (-(a*f-c*d))/det, C/det, (-(a*hh-b*g))/det, (a*e-b*d)/det];
  }

  const renderPdfPage=async(n:number)=>{
    if(!pdfBufRef.current||!pdfPages) return;
    const np=Math.max(1,Math.min(pdfPages,n)); setPdfPage(np);
    try{
      const pdfjs:any = await import('pdfjs-dist'); pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      const pdf = await pdfjs.getDocument({ data: new Uint8Array(pdfBufRef.current.slice(0)) }).promise;
      const page = await pdf.getPage(np); const perf0=getPerfSettings(); const base=page.getViewport({scale:1});
      const sc=Math.min((300/72)*(perf0.light?0.45:0.75),(perf0.light?perf0.maxImageDim*2:2600)/Math.max(base.width,base.height),3.2); const vp=page.getViewport({scale:sc});
      const pc=document.createElement('canvas'); pc.width=Math.round(vp.width); pc.height=Math.round(vp.height);
      await page.render({canvasContext: pc.getContext('2d')!, viewport: vp}).promise;
      const im=await loadImg(pc.toDataURL('image/png'));
      setImg(im); setCorners([{x:10,y:10},{x:im.width-10,y:10},{x:im.width-10,y:im.height-10},{x:10,y:im.height-10}]); setBinary(null); setCleanedUrl(null);
      notify(`PDF page ${np} of ${pdf.numPages} shown.`);
    }catch(e:any){ notify(`Could not render page ${np} (${e?.message||'error'}).`); }
  };
  const workerCall=async<T,>(msg:any, keys:string[]):Promise<T>=>{
    const worker=new Worker(new URL('../../workers/trace.worker.ts', import.meta.url),{type:'module'}); activeWorkerRef.current=worker;
    return new Promise<T>((resolve,reject)=>{
      const timer=setTimeout(()=>{ worker.terminate(); reject(new Error('worker timeout')); },30000);
      worker.onmessage=(ev:MessageEvent)=>{ clearTimeout(timer); worker.terminate(); if(ev.data?.error) reject(new Error(cancelledRef.current?'__cancelled__':ev.data.error)); else resolve(ev.data); };
      worker.onerror=(ev:any)=>{ clearTimeout(timer); worker.terminate(); reject(new Error(cancelledRef.current?'__cancelled__':String(ev.message||'worker error'))); };
      const transfers=keys.map(k=>msg[k]!).filter(Boolean);
      worker.postMessage(msg, transfers);
    });
  };
  const rotateImage=(dir:1|-1)=>{
    if(!img) return; const c=document.createElement('canvas'); const swap=true; c.width=swap? img.height: img.width; c.height=swap? img.width: img.height;
    const ctx=c.getContext('2d')!; ctx.translate(c.width/2,c.height/2); ctx.rotate(dir*Math.PI/2); ctx.drawImage(img,-img.width/2,-img.height/2);
    loadImg(c.toDataURL('image/png')).then(im2=>{ setImg(im2); setCorners([{x:20,y:20},{x:im2.width-20,y:20},{x:im2.width-20,y:im2.height-20},{x:20,y:im2.height-20}]); setBinary(null); setCleanedUrl(null); setQuality(analyzeImage(im2)); notify(`Image rotated ${dir>0?'90° clockwise':'90° counter-clockwise'}. Corners reset — drag them onto the sheet again.`); });
  };
  const stitchImages=async(files: File[])=>{
    if(files.length<2) return notify('Pick at least 2 overlapping photos of the same large sheet.');
    try{
      notify('Stitching photos on your device… keep overlaps generous (about 1/3 of each photo).');
      const imgs: HTMLImageElement[] = [];
      for(const f of files.slice(0,6)){ const u=await downscaleImageFile(f, getPerfSettings().maxImageDim); imgs.push(await loadImg(u)); }
      let current: HTMLImageElement = imgs[0]!;
      for(let k=1;k<imgs.length;k++){
        const ga=grayOfImage(current), gb=grayOfImage(imgs[k]!);
        if(!ga||!gb) return notify('Could not read one of the photos for stitching.');
        const {overlap, error} = findOverlapOffset(ga.gray,ga.w,ga.h,gb.gray,gb.w,gb.h, stitchAxis);
        if(!overlap || error>60) return notify(`Photos ${k} and ${k+1} did not align confidently (error ${error.toFixed(0)}). Retake with more overlap and the same orientation, aligned to a straight edge.`);
        const scaleF = current.width/ga.w;
        const ovFull = Math.round(overlap*scaleF);
        const out=document.createElement('canvas');
        if(stitchAxis==='h'){ out.width=current.width+imgs[k]!.width-ovFull; out.height=Math.max(current.height,imgs[k]!.height); }
        else { out.height=current.height+imgs[k]!.height-ovFull; out.width=Math.max(current.width,imgs[k]!.width); }
        const ctx=out.getContext('2d')!; ctx.fillStyle='#fff'; ctx.fillRect(0,0,out.width,out.height);
        ctx.drawImage(current,0,0);
        const bx = stitchAxis==='h'? current.width-ovFull:0, by = stitchAxis==='v'? current.height-ovFull:0;
        // feathered second image: draw with gradient alpha across overlap
        ctx.save(); ctx.beginPath();
        if(stitchAxis==='h'){ ctx.rect(bx,0,imgs[k]!.width,imgs[k]!.height); const g=ctx.createLinearGradient(bx,0,bx+ovFull,0); g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(0,0,0,1)'); ctx.fillStyle=g; ctx.fillRect(bx,0,ovFull,out.height); }
        else { ctx.rect(0,by,imgs[k]!.width,imgs[k]!.height); const g=ctx.createLinearGradient(0,by,0,by+ovFull); g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(0,0,0,1)'); ctx.fillStyle=g; ctx.fillRect(0,by,out.width,ovFull); }
        ctx.clip(); ctx.globalCompositeOperation='copy'; ctx.drawImage(imgs[k]!,bx,by); ctx.restore();
        // second pass: opaque part beyond overlap (clip trick above fades only overlap; 'copy' with alpha gradient already blends)
        current = await loadImg(out.toDataURL('image/png'));
      }
      setImg(current); setImgName(`Stitched (${files.length} photos)`); setCorners([{x:20,y:20},{x:current.width-20,y:20},{x:current.width-20,y:current.height-20},{x:20,y:current.height-20}]); setBinary(null); setCleanedUrl(null); setQuality(analyzeImage(current));
      notify('Photos stitched into one sheet image. Now drag the 4 corners, Clean, and trace — you get editable vectors, not a blurry JPEG.');
    }catch(e:any){ notify(`Stitching failed: ${e?.message||e}. Try retaking with more overlap.`); }
  };
  const autoScan=async()=>{
    if(!img){ camRef.current?.click(); return; }
    let cornersOv: Vec[] | undefined;
    if(!cornersTouched){ try{ const found=autoPaperCorners(img); if(found){ cornersOv=found; setCorners(found); setCornersTouched(true); } }catch{} }
    notify('Auto Scan: cleaning + tracing…');
    const okClean=await runClean(cornersOv);
    if(!okClean) return;
    runTrace(binaryRef.current||undefined);
  };
  const runClean=(cornersOverride?:Vec[])=>new Promise<boolean>((resolve)=>{
    cancelledRef.current=false;
    const warped=warpCanvas(cornersOverride); if(!warped){ notify('Load an image first.'); resolve(false); return; }
    setBusy(30);
    setTimeout(async()=>{
      const {canvas:c,w,h}=warped; const ctx=c.getContext('2d')!; const data=ctx.getImageData(0,0,w,h);
      const gray=new Uint8ClampedArray(w*h);
      for(let i=0;i<w*h;i++) gray[i]=0.299*data.data[i*4]!+0.587*data.data[i*4+1]!+0.114*data.data[i*4+2]!;
      let bin:Uint8ClampedArray|null=null;
      try{ const grayCopy=new Uint8ClampedArray(gray).buffer; const r=await workerCall<{bin:ArrayBuffer}>({type:'clean',gray:grayCopy,w,h,method,threshold},['gray']); bin=new Uint8ClampedArray(r.bin); }
      catch(e:any){ if(cancelledRef.current||e?.message==='__cancelled__'){ setBusy(0); notify('Cancelled — your photo is untouched.'); resolve(false); return; } bin=null; }
      if(!bin){
        const enhanced=(await enhanceWasm(gray,w,h,1.35,0)) || enhanceGray(gray,w,h,1.35,0);
        if(method==='sauvola'){ bin=(await sauvolaWasm(enhanced,w,h,0.22,31)) || sauvola(enhanced,w,h,0.22,31); }
        else if(method==='bradley'){ bin=(await bradleyWasm(enhanced,w,h,0.18)) || bradley(enhanced,w,h,0.18); }
        else { bin=new Uint8ClampedArray(w*h); for(let i=0;i<w*h;i++) bin[i]=enhanced[i]!<threshold?0:255; }
        bin=(await denoiseWasm(bin,w,h,5)) || denoise(bin,w,h,5);
      }
      const binState={data:new Uint8ClampedArray(bin),w,h}; binaryRef.current=binState; setBinary(binState); setWarpedUrl(warped.canvas.toDataURL('image/png'));
      // Scan modes (CamScanner-style): grayscale document or colour photo from the same warp+enhance pass
      try{
        const srcCanvas=warped.canvas; const sctx=srcCanvas.getContext('2d')!;
        if(scanMode==='photo'){ setScanUrl(srcCanvas.toDataURL('image/png')); }
        else if(scanMode==='gray'){ const enhanced=enhanceGray(gray,w,h,1.2,0); const oc=document.createElement('canvas'); oc.width=w; oc.height=h; const octx=oc.getContext('2d')!; const idata=octx.createImageData(w,h); for(let i2=0;i2<w*h;i2++){ const v=enhanced[i2]!; idata.data[i2*4]=v; idata.data[i2*4+1]=v; idata.data[i2*4+2]=v; idata.data[i2*4+3]=255; } octx.putImageData(idata,0,0); setScanUrl(oc.toDataURL('image/png')); }
        else setScanUrl(null);
      }catch{}
      const out=document.createElement('canvas'); out.width=w; out.height=h; const octx=out.getContext('2d')!; const idata=octx.createImageData(w,h);
      for(let i=0;i<w*h;i++){ const v=bin[i]!; idata.data[i*4]=v; idata.data[i*4+1]=v; idata.data[i*4+2]=v; idata.data[i*4+3]=255; }
      octx.putImageData(idata,0,0); setCleanedUrl(out.toDataURL('image/png'));
      setBusy(0); notify('Image cleaned. Faint pencil lines: try Sauvola first, lower Manual threshold if lines vanish.'); resolve(true);
    },30);
  });

  const runTrace=(binOverride?:{data:Uint8ClampedArray;w:number;h:number}, namePrefix?:string, appendIds?:boolean)=>new Promise<boolean>((resolve)=>{
    cancelledRef.current=false;
    const binaryState = binOverride || binaryRef.current || binary;
    if(!binaryState){ notify('Clean the image first (Step 3).'); resolve(false); return; }
    setBusy(60);
    setTimeout(async()=>{
      const {data:bin,w,h}=binaryState; const [sw,sh]=SHEETS[sheet]!;
      const pxPerMmX=w/sw, pxPerMmY=h/sh;
      const toMm=(p:Vec):Vec=>({x:p.x/pxPerMmX, y:p.y/pxPerMmY});
      let newShapes:any[]=[];
      if(mode==='centerline'){
        let lines: Vec[][] | null = null;
        try {
          const worker = new Worker(new URL('../../workers/trace.worker.ts', import.meta.url), { type: 'module' });
          lines = await new Promise<Vec[][]>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('worker timeout')), 20000);
            worker.onmessage = (ev: MessageEvent) => { clearTimeout(timer); worker.terminate(); ev.data?.error ? reject(new Error(ev.data.error)) : resolve(ev.data.lines); };
            worker.onerror = (ev) => { clearTimeout(timer); worker.terminate(); reject(new Error(String(ev.message || 'worker error'))); };
            const copy = new Uint8ClampedArray(bin).buffer;
            worker.postMessage({ bin: copy, w, h, sw, sh, eps: 1.2 * Math.max(1, sw / 297) }, [copy]);
          });
        } catch { lines = null; }
        if (cancelledRef.current) { setBusy(0); notify('Cancelled — no vectors were added.'); resolve(false); return; }
        if (!lines) {
          const skel = (await thinWasm(bin, w, h)) || thin(bin, w, h);
          lines = skeletonToPolylines(skel, w, h, toMm, 1.2 * Math.max(1, sw / 297));
        }
        newShapes=lines.map((pts,i)=>makeShape({kind:'polyline',layerId:'walls',name:traceShapeName(namePrefix,'line',i),points:pts,stroke:'#111827',strokeWidthMm:0.35,fill:'none'}));
      } else {
        let contours:[number,number][][]|null=null;
        try{ const copy=new Uint8ClampedArray(bin).buffer; const r=await workerCall<{contours:[number,number][][]}>({type:'filled',bin:copy,w,h},['bin']); contours=r.contours; }catch{ contours=null; }
        if(!contours) contours=marchingContours(bin,w,h);
        newShapes=contours.filter(c=>c.length>=4).map((c,i)=>{ const pts=c.map(([x,y])=>toMm({x,y})); return makeShape({kind:'polygon',layerId:'walls',name:traceShapeName(namePrefix,'poche',i),points:pts,fill:'#111827',fillOpacity:0.9,stroke:'#111827',strokeWidthMm:0.25}); });
      }
      if(!newShapes.length){ setBusy(0); notify('No shapes found. Adjust cleaning (threshold / method) or check the photo is in focus.'); resolve(false); return; }
      // cap for performance
      const cap=getPerfSettings().traceMaxShapes; const capped=newShapes.slice(0,cap);
      // Rust/WASM simplification pass when available (fallback: TS douglasPeucker already applied upstream)
      try{ const ex=await loadKernelExport(); if(ex){ for(const sh of capped){ const w=await simplifyPointsWasm(sh.points, Math.max(1,sw/297)); if(w&&w.length>=2) sh.points=w; } } }catch{}
      update(p=>({...p,shapes:[...p.shapes,...capped]}));
      const _ids=capped.map(s=>s.id); generatedIdsRef.current=appendIds? [...generatedIdsRef.current,..._ids] : _ids; setGeneratedIds(generatedIdsRef.current);
      setBusy(0); notify(`Traced ${capped.length} ${mode==='centerline'?'centreline':'filled'} shape(s)${newShapes.length>600?' (showing first 600 — increase simplify or clean more)':''}. Edit them in Draw, or delete the trace batch below.`);
      resolve(true);
    },30);
  });

  const deleteTrace=()=>{ update(p=>({...p,shapes:p.shapes.filter(s=>!generatedIds.includes(s.id))})); setGeneratedIds([]); generatedIdsRef.current=[]; notify('Trace shapes removed.'); };

  // ---- Batch scan queue: several pages, one Process tap ----
  const markQueue=(id:string,patch:Partial<BatchQueueItem>)=>setQueue(q=>q.map(x=>x.id===id?{...x,...patch}:x));
  const addQueueFiles=async(files:File[])=>{
    const imgs=files.filter(f=>f.type.startsWith('image/'));
    if(!imgs.length) return notify('Pick image photos for the batch queue (PDFs: open singly with Page ‹ ›).');
    const items:BatchQueueItem[]=[];
    for(const f of imgs.slice(0,12)){ try{ const u=await downscaleImageFile(f,getPerfSettings().maxImageDim); const im=await loadImg(u); const seq=++queueSeqRef.current; items.push({id:uid(),seq,fileName:f.name,img:im,status:'pending',shapes:0}); }catch{} }
    if(items.length){ setQueue(q=>[...q,...items]); notify(`${items.length} photo(s) added to the batch queue (pages p${queueSeqRef.current-items.length+1}–p${queueSeqRef.current}). Press Process queue when ready.`); }
  };
  const processQueue=async()=>{
    if(queueRunning) return;
    const pending=queueRef.current.filter(x=>x.status==='pending');
    if(!pending.length) return notify('Add photos to the batch queue first.');
    setQueueRunning(true); queueCancelRef.current=false;
    let done=0,failed=0;
    for(const item of pending){
      if(queueCancelRef.current) break;
      markQueue(item.id,{status:'running'});
      try{
        imgRef.current=item.img; setImg(item.img); setImgName(`Batch p${item.seq} — ${item.fileName}`); binaryRef.current=null; setBinary(null); setCleanedUrl(null);
        await new Promise(r=>setTimeout(r,70));
        let cornersOv:Vec[]|undefined; try{ const f2=autoPaperCorners(item.img); if(f2) cornersOv=f2; }catch{}
        if(!cornersOv){ const w=item.img.width,h=item.img.height; cornersOv=[{x:20,y:20},{x:w-20,y:20},{x:w-20,y:h-20},{x:20,y:h-20}]; }
        setCorners(cornersOv); setCornersTouched(true);
        const okClean=await runClean(cornersOv);
        if(!okClean||queueCancelRef.current) throw new Error(queueCancelRef.current?'cancelled':'clean failed');
        const beforeCount=generatedIdsRef.current.length;
        const okTrace=await runTrace(binaryRef.current||undefined, `Trace p${item.seq}`, true);
        await new Promise(r=>setTimeout(r,60));
        if(!okTrace) throw new Error('no shapes traced');
        markQueue(item.id,{status:'done',shapes:Math.max(0,generatedIdsRef.current.length-beforeCount)}); done++;
      }catch(e:any){ markQueue(item.id,{status:'failed',error:e?.message||'failed'}); failed++; }
    }
    setQueueRunning(false);
    notify(`Batch scan ${queueCancelRef.current?'cancelled':'complete'}: ${done} page(s) traced${failed?`, ${failed} failed`:''}. Shapes are named “Trace p…” — refine them in Draw.`);
  };

  const onCornerDown=(idx:number)=>(e:React.PointerEvent)=>{ e.preventDefault(); setDragIdx(idx); (e.target as Element).setPointerCapture?.(e.pointerId); };
  const onWrapMove=(e:React.PointerEvent)=>{ if(dragIdx===null||!img||!wrapRef.current) return; const r=wrapRef.current.getBoundingClientRect(); const scaleX=img.width/r.width, scaleY=img.height/r.height; const x=(e.clientX-r.left)*scaleX, y=(e.clientY-r.top)*scaleY; setCornersTouched(true); setCorners(cs=> cs? cs.map((c,i)=> i===dragIdx? {x:Math.max(0,Math.min(img.width,x)),y:Math.max(0,Math.min(img.height,y))}:c):cs); if(e.pointerType==='touch') setCornerLoupe({cx:e.clientX,cy:e.clientY,fx:Math.max(0,Math.min(1,x/img.width)),fy:Math.max(0,Math.min(1,y/img.height))}); };
  const onWrapUp=()=>{ setDragIdx(null); setCornerLoupe(null); };

  const calDistPx = calA&&calB? dist(calA,calB):0;
  const applyCal=()=>{ if(!calA||!calB||calMm<=0) return notify('Pick two points and enter a known distance.'); const px=calDistPx; const pxPerMm=px/calMm; update(p=>({...p,calibration:{pxPerMm,distanceMm:calMm,confidence: corners?0.85:0.5}})); notify(`Calibrated: ${pxPerMm.toFixed(3)} px per mm. Confidence ${corners?'high (perspective corrected)':'low — perspective not corrected yet'}. Trace shapes use sheet-size mapping; recalibrate after re-tracing if you change sheet size.`); };

  return (
    <div>
      <div className="card" style={{marginBottom:14}}>
        <h2 style={{marginTop:0}}>{tr('trace.title')}</h2>
        <p className="muted">Original photo is never overwritten. Step 1: import. Step 2: drag corners to sheet edges (auto-guess: full photo). Step 3: clean. Step 4: vectorise. Step 5: calibrate scale. Step 6: compare &amp; export from Draw.</p>
        {(()=>{ const stage = !img?0 : !cornersTouched?1 : !binary?2 : !generatedIds.length?3 : !project.calibration?4:5; const names=['Photograph','Correct','Clean','Trace','Calibrate','Verify']; return <div className="row wrap" style={{marginTop:6}} aria-label="Trace progress">{names.map((n,i)=><button key={n} type="button" className={`chip ${i===stage?'ok':i<stage?'':'warn'}`} style={i===stage?{background:'#1C1B17',color:'#fff',borderColor:'#1C1B17'}:undefined} onClick={()=>document.getElementById('trace-step-'+i)?.scrollIntoView({behavior:'smooth',block:'start'})}>{i+1} {n}</button>)}</div>; })()}
        {goDraw && <div className="row" style={{marginTop:10}} role="region" aria-label="Next step"><span className="muted small">{generatedIds.length? `${generatedIds.length} vector shape(s) ready — refine them in Draw.` : 'Finish Step 4 (Generate vectors) — then continue in Draw.'}</span><span className="spacer"/><button className="btn btn-primary-cta" disabled={!generatedIds.length} onClick={()=>{ goDraw(); notify('Vectors are in Draw — select, reshape, dimension and place them on a Sheet from there.'); }}>Send Vectors to Draw →</button></div>}
        <div className="row wrap">
          <input ref={fileRef} type="file" accept="image/*,.pdf,application/pdf" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) loadFile(f); e.target.value='';}}/>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={e=>{const f=e.target.files?.[0]; if(f) loadFile(f); e.target.value='';}}/>
          <button className="btn" onClick={()=>fileRef.current?.click()}>📷 Upload / gallery photo</button>
          <button className="btn secondary" onClick={()=>{ onCameraCapture?.(); camRef.current?.click(); }}>Camera capture</button>
          <details style={{display:'inline-block'}}><summary className="muted small" style={{cursor:'pointer'}}>Sheet size & stitch options</summary><span className="row" style={{marginLeft:8}}><label style={{margin:0}}>Stitch <select value={stitchAxis} onChange={e=>setStitchAxis(e.target.value as any)} style={{width:130,marginLeft:6}} aria-label="Stitch direction"><option value="h">Side by side →</option><option value="v">Top to bottom ↓</option></select></label>
          <input ref={stitchRef} type="file" accept="image/*" multiple hidden onChange={e=>{ const fs=Array.from(e.target.files||[]); if(fs.length) stitchImages(fs); e.target.value=''; }}/>
          <button className="btn small secondary" onClick={()=>stitchRef.current?.click()}>🧩 Stitch A1/A2 photos</button>
          <label style={{margin:0}}>Sheet
            <select value={sheet} onChange={e=>setSheet(e.target.value)} style={{width:120,marginLeft:6}}>{Object.keys(SHEETS).map(s=><option key={s}>{s}</option>)}</select>
          </label></span></details>
          <span className="muted">{imgName||'No image yet'} {img?`· ${img.width}×${img.height}px`:''}</span>
          {pdfPages>1 && <span className="row" style={{marginLeft:8}}><button className="btn small secondary" onClick={()=>renderPdfPage(pdfPage-1)} disabled={pdfPage<=1}>‹ Prev page</button><span className="chip">Page {pdfPage} / {pdfPages}</span><button className="btn small secondary" onClick={()=>renderPdfPage(pdfPage+1)} disabled={pdfPage>=pdfPages}>Next page ›</button></span>}
        </div>
        <p className="muted small" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); const f=e.dataTransfer.files[0]!; if(f) loadFile(f);}}>Tip: you can also drag &amp; drop an image onto the preview below. PDF: page 1 is imported and rendered on your device (pdf.js loads on demand).</p>
      </div>

      <div className="card" style={{marginBottom:14}} role="region" aria-label="Batch scan queue">
        <h3 style={{marginTop:0}}>📚 Batch scan queue</h3>
        <p className="muted small">Photograph several sheets, add them here, then press Process once — each page is auto-corrected, cleaned and traced as <span className="mono">Trace p1, p2…</span> shapes. Cancel stops the queue; finished pages stay in your project.</p>
        <input ref={batchRef} type="file" accept="image/*" multiple hidden onChange={e=>{ const fs=Array.from(e.target.files||[]); if(fs.length) addQueueFiles(fs); e.target.value=''; }}/>
        <div className="row wrap">
          <button className="btn small" onClick={()=>batchRef.current?.click()}>📚 Add photos to queue</button>
          <button className="btn small btn-primary-cta" disabled={queueRunning||!queue.some(x=>x.status==='pending')} onClick={processQueue}>▶ Process queue ({queue.filter(x=>x.status==='pending').length} pending)</button>
          <button className="btn small danger" disabled={!queueRunning} onClick={()=>{ queueCancelRef.current=true; cancelledRef.current=true; notify('Cancelling batch queue after the current page…'); }}>Cancel queue</button>
          <button className="btn small secondary" disabled={queueRunning||!queue.some(x=>x.status==='done'||x.status==='failed')} onClick={()=>{ setQueue(q=>q.filter(x=>x.status==='pending'||x.status==='running')); notify('Finished pages cleared from the queue (their traced shapes stay in the project).'); }}>Clear finished</button>
        </div>
        {queue.length>0 && <div style={{display:'flex',flexDirection:'column',gap:4,marginTop:10}} aria-label="Batch queue items">
          {queue.map(it=>(
            <div key={it.id} className="row wrap">
              <span className={`chip ${it.status==='done'?'ok':it.status==='failed'?'err':it.status==='running'?'warn':''}`}>{it.status==='done'?`✓ p${it.seq} · ${it.shapes} shapes`:it.status==='failed'?`✗ p${it.seq} · ${it.error||'failed'}`:it.status==='running'?`🔄 p${it.seq} tracing…`:`⏳ p${it.seq} pending`}</span>
              <span className="muted small" style={{flex:1,minWidth:120}}>{it.fileName}</span>
              {it.status==='pending'&&!queueRunning && <button className="btn small secondary" onClick={()=>setQueue(q=>q.filter(x=>x.id!==it.id))}>Remove</button>}
            </div>))}
        </div>}
      </div>

      {img && quality && <div className="card" style={{marginBottom:14}} role="status" aria-label="Photo quality">
        <div className="row wrap"><strong>Photo check:</strong><span className={`chip ${quality.score>=75?'ok':quality.score>=50?'warn':'err'}`}>{quality.score}/100</span><span className="muted small">Sharpness {quality.sharpness} · Glare {quality.glarePct}% · Dark {quality.darkPct}%</span><button className="btn small secondary" onClick={()=>img&&setQuality(analyzeImage(img))}>Check again</button></div>
        {quality.hints.map((h,i)=><p key={i} className="small" style={{margin:'6px 0 0'}}>{quality.score>=75?'✓ ':''}{h}</p>)}
      </div>}
      <div className="grid2">
        <div className="card trace-persp-card" id="trace-step-1">
          <h3>{tr('trace.s2')}</h3>
          {!img && <p className="muted">Upload a photo of your sheet to begin. A sample demo drawing can be generated: </p>}
          {!img && <button className="btn secondary" onClick={()=>{
            const c=document.createElement('canvas'); c.width=900;c.height=650; const x=c.getContext('2d')!; x.fillStyle='#f5f0e0'; x.fillRect(0,0,900,650); x.strokeStyle='#222'; x.lineWidth=5; x.strokeRect(120,90,520,380); x.beginPath(); x.moveTo(120,470); x.lineTo(640,470); x.stroke(); x.strokeRect(180,160,160,220); x.beginPath(); x.arc(520,260,70,0,7); x.stroke(); x.beginPath(); x.moveTo(180,160); x.lineTo(340,380); x.stroke();
            const im=new Image(); im.onload=()=>{ setImg(im); setImgName('Demo sketch (generated)'); setCorners([{x:110,y:80},{x:650,y:80},{x:650,y:480},{x:110,y:480}]); }; im.src=c.toDataURL();
          }}>Generate demo sketch</button>}
          {img && (
            <div ref={wrapRef} onPointerMove={onWrapMove} onPointerUp={onWrapUp} onPointerLeave={onWrapUp}
              onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault(); const f=e.dataTransfer.files[0]!; if(f) loadFile(f);}}
              style={{position:'relative',userSelect:'none',touchAction:'none',borderRadius:10,overflow:'hidden',border:'1px solid var(--border)'}} aria-label="Perspective correction preview">
              <img src={img.src} alt="Uploaded drawing" style={{width:'100%',display:'block'}} draggable={false}/>
              {corners && <svg viewBox={`0 0 ${img.width} ${img.height}`} style={{position:'absolute',inset:0,width:'100%',height:'100%'}} preserveAspectRatio="none" aria-hidden>
                <polygon points={corners.map(c=>`${c.x},${c.y}`).join(' ')} fill="rgba(15,118,110,0.08)" stroke="#0f766e" strokeWidth={Math.max(2,img.width/300)} strokeDasharray="12 6"/>
                {corners.map((c,i)=><g key={i}><circle cx={c.x} cy={c.y} r={Math.max(10,img.width/45)} fill="#fff" stroke="#0f766e" strokeWidth={Math.max(2,img.width/300)} style={{cursor:'grab'}} onPointerDown={onCornerDown(i)}/><text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(14,img.width/60)} fill="#0f766e" fontWeight="700" pointerEvents="none">{i+1}</text></g>)}
              </svg>}
            </div>
          )}
          {cornerLoupe && img && <div className="loupe" style={{left:cornerLoupe.cx,top:cornerLoupe.cy}} aria-hidden="true">
            <img src={img.src} alt="" style={{position:'absolute',width:'300%',height:'300%',maxWidth:'none',left:`${-(cornerLoupe.fx*300-50)}%`,top:`${-(cornerLoupe.fy*300-50)}%`}}/>
            <span style={{position:'absolute',left:'50%',top:'50%',width:2,height:2,background:'#D94E1F',transform:'translate(-50%,-50%)'}}/>
          </div>}
          {quality && <div style={{position:'absolute',top:10,left:10,zIndex:6}}><span className={`chip ${quality.score>=75?'ok':quality.score>=50?'warn':'err'}`} style={{background:'rgba(255,255,255,0.92)'}}>Photo {quality.score}/100</span></div>}
          <div className="row wrap no-print" style={{position:'absolute',left:'50%',transform:'translateX(-50%)',bottom:10,zIndex:6,background:'rgba(255,255,255,0.92)',border:'1px solid #E7E1D5',borderRadius:999,padding:6,gap:6,boxShadow:'0 8px 24px rgba(0,0,0,0.14)'}} onPointerDown={e=>e.stopPropagation()}>
            <button className="btn small secondary" onClick={()=>{ onCameraCapture?.(); camRef.current?.click(); }}>📷 Retake</button>
            <button className="btn small btn-primary-cta" disabled={!!busy} onClick={autoScan}>✨ Auto Scan</button>
            <button className="btn small secondary" disabled={!img} onClick={()=>{ if(!img) return; const c2=autoPaperCorners(img); if(c2){ setCorners(c2); setCornersTouched(true); notify('Paper corners found automatically — drag to fine-tune.'); } else notify('Could not find 4 clear corners — drag them by hand.'); }}>Auto corners</button>
          </div>
          <p className="muted small">{cornersTouched? 'Corners placed — next: Clean (Step 3). Drag any corner to fine-tune.' : 'Drag the 4 numbered corners onto your sheet corners — or tap Auto-find paper corners. Nothing is cropped silently.'} Content inside is warped to a flat {sheet} rectangle.</p>
          <div className="row wrap"><button className="btn small secondary" onClick={()=> corners&&setCorners([{x:20,y:20},{x:img!.width-20,y:20},{x:img!.width-20,y:img!.height-20},{x:20,y:img!.height-20}])} disabled={!img}>Reset to full photo</button><button className="btn small secondary" disabled={!img} onClick={()=>rotateImage(-1)}>↺ Rotate -90°</button>
          <button className="btn small secondary" disabled={!img} onClick={()=>rotateImage(1)}>↻ Rotate +90°</button>
          <button className="btn small secondary" disabled={!img} onClick={()=>{ if(!img) return; const c=autoPaperCorners(img); if(c){ setCorners(c); notify('Paper corners found automatically — drag to fine-tune if needed.'); } else notify('Could not find 4 clear corners (busy background?). Drag the corners by hand — nothing was cropped automatically.'); }}>✨ Auto-find paper corners</button></div>
        </div>

        <div style={{display:'flex',flexDirection:'column',gap:14}}>
          <div className="card" id="trace-step-2">
            <h3>{tr('trace.s3')}</h3>
            <div className="row wrap">
              <label style={{flex:1}}>Scan mode<select value={scanMode} onChange={e=>setScanMode(e.target.value as any)} aria-label="Scan mode"><option value="bw">Document (B/W + trace)</option><option value="gray">Document (grayscale scan)</option><option value="photo">Photo (colour scan)</option></select></label>
            <label style={{flex:1}}>Method<select value={method} onChange={e=>setMethod(e.target.value as any)}><option value="sauvola">Sauvola (best for faint pencil)</option><option value="bradley">Bradley (fast, uneven light)</option><option value="manual">Manual threshold</option></select></label>
              {method==='manual' && <label style={{flex:1}}>Threshold {threshold}<input type="range" min={80} max={240} value={threshold} onChange={e=>setThreshold(+e.target.value)}/></label>}
            </div>
            <button className="btn" onClick={()=>runClean()} disabled={!img||!!busy}>Clean image</button>
            {scanUrl && <button className="btn small secondary" style={{marginLeft:8}} onClick={()=>{ const pg=project.pages.find(x=>x.id===project.activePageId)||project.pages[0]; if(!pg) return notify('Create a sheet first in Sheets.'); update(pr=>({...pr,images:[...pr.images,{id:uid(),name:(scanMode==='photo'?'Colour scan':'Grayscale scan'),dataUrl:scanUrl,xMm:pg.marginMm,yMm:pg.marginMm,wMm:pg.widthMm-pg.marginMm*2,hMm:(pg.widthMm-pg.marginMm*2)*0.72,pageId:pg.id,opacity:1}]})); notify('Scan placed on sheet “'+pg.name+'” — open Sheets to crop/knockout/frame it.'); }}>Send scan to Sheet</button>}
            <span className="muted small"> Illumination is normalised locally; construction lines preserved where Sauvola keeps them.</span>
            {busy>0 && <div style={{marginTop:10}}><div className="prog"><div style={{width:`${busy}%`}}/></div><button className="btn small danger" style={{marginTop:8}} onClick={()=>{ cancelledRef.current=true; activeWorkerRef.current?.terminate(); notify('Cancelling…'); }}>Cancel operation</button></div>}
            {cleanedUrl && <div style={{marginTop:12}}><label>Before / After — drag to compare warped photo vs cleaned scan</label>
              {warpedUrl ? <><div style={{position:'relative',borderRadius:10,overflow:'hidden',border:'1px solid var(--border)',touchAction:'none',cursor:'ew-resize',userSelect:'none'}}
                onPointerDown={e=>{ (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); const r=e.currentTarget.getBoundingClientRect(); setBa2(Math.max(2,Math.min(98,((e.clientX-r.left)/r.width)*100))); }}
                onPointerMove={e=>{ if(e.buttons) { const r=e.currentTarget.getBoundingClientRect(); setBa2(Math.max(2,Math.min(98,((e.clientX-r.left)/r.width)*100))); } }}>
                <img src={warpedUrl} alt="Warped photo before cleaning" style={{width:'100%',display:'block'}}/>
                <img src={cleanedUrl} alt="Cleaned black and white preview" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',clipPath:`inset(0 ${100-ba2}% 0 0)`}}/>
                <div style={{position:'absolute',left:`${ba2}%`,top:0,bottom:0,width:3,background:'#D94E1F',transform:'translateX(-50%)'}} aria-hidden><span style={{position:'absolute',top:'50%',left:'50%',transform:'translate(-50%,-50%)',width:36,height:36,borderRadius:'50%',background:'#D94E1F',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:800}}>↔</span></div>
                <span className="chip" style={{position:'absolute',top:8,left:8,background:'rgba(255,255,255,0.92)'}}>After · Cleaned</span>
                <span className="chip" style={{position:'absolute',top:8,right:8,background:'rgba(255,255,255,0.92)'}}>Before · Photo</span>
              </div>
              <input type="range" min={2} max={98} value={ba2} onChange={e=>setBa2(+e.target.value)} aria-label="Before after cleaning slider" style={{width:'100%',marginTop:8}}/></>
              : <img src={cleanedUrl} alt="Cleaned black and white preview" style={{width:'100%',borderRadius:8,border:'1px solid var(--border)'}}/>}
            </div>}
          </div>

          <div className="card" id="trace-step-3">
            <h3>{tr('trace.s4')}</h3>
            <div className="row wrap" style={{marginBottom:10}} role="radiogroup" aria-label="Vectorisation mode">
              <button className={`btn small ${mode==='centerline'?'':'secondary'}`} onClick={()=>setMode('centerline')} aria-pressed={mode==='centerline'}>Centreline skeleton<br/><span className="small">single strokes</span></button>
              <button className={`btn small ${mode==='filled'?'':'secondary'}`} onClick={()=>setMode('filled')} aria-pressed={mode==='filled'}>Filled poché<br/><span className="small">walls / solid areas</span></button>
            </div>
            <button className="btn" onClick={()=>runTrace()} disabled={!binary||!!busy}>Generate editable vectors</button>
            {generatedIds.length>0 && <><span className="muted small"> {generatedIds.length} shapes in project.</span> <button className="btn small secondary" onClick={()=>{ const shapes=project.shapes.filter(x=>generatedIds.includes(x.id)); const [sw2,sh2]=SHEETS[sheet]!; const body=shapes.map(x=>shapeToSvg(x)).join(''); const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sw2} ${sh2}" width="${sw2}mm" height="${sh2}mm">${body}</svg>`; const b=new Blob([svg],{type:'image/svg+xml'}); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='arcora-trace.svg'; a.click(); notify('Traced SVG downloaded — editable vectors, not a photo.'); }}>Export traced SVG</button> <button className="btn small danger" onClick={deleteTrace}>Remove trace batch</button></>}
            <p className="muted small">Centreline uses Zhang–Suen thinning + path reconstruction. Filled uses boundary contour tracing. Different algorithms, as specified. Edit nodes in Draw afterwards.</p>
          </div>
        </div>
      </div>

      <div className="card" id="trace-step-4" style={{marginTop:14}}>
        <h3>{tr('trace.s5')}</h3>
        <p className="muted">Click two points on the <em>cleaned</em> preview (or use sheet-size mapping — trace already maps px→mm by sheet). For a known distance between two marks, click them below using the cleaned image coordinates picker.</p>
        {cleanedUrl ? <>
          <div style={{position:'relative',border:'1px solid var(--border)',borderRadius:10,overflow:'hidden',cursor:'crosshair'}}
            onClick={e=>{ const r=(e.currentTarget as HTMLDivElement).getBoundingClientRect(); const x=(e.clientX-r.left)/r.width*1000, y=(e.clientY-r.top)/r.height*1000; const p={x,y}; if(!calA) setCalA(p); else if(!calB) setCalB(p); else { setCalA(p); setCalB(null);} }}>
            <img src={cleanedUrl} alt="Calibration picker" style={{width:'100%',display:'block'}}/>
            {calA && <span style={{position:'absolute',left:`${calA.x/10}%`,top:`${calA.y/10}%`,width:14,height:14,background:'#dc2626',borderRadius:'50%',transform:'translate(-50%,-50%)'}}/>}
            {calB && <span style={{position:'absolute',left:`${calB.x/10}%`,top:`${calB.y/10}%`,width:14,height:14,background:'#0f766e',borderRadius:'50%',transform:'translate(-50%,-50%)'}}/>}
          </div>
          <div className="row wrap" style={{marginTop:10}}>
            <span className="chip">{calA?'Point A set':'Click point A'} → {calB?'Point B set':'click point B'} {calA&&calB?`· ${calDistPx.toFixed(0)} units`:''}</span>
            <label>Real distance (mm)<input type="number" value={calMm} onChange={e=>setCalMm(+e.target.value)} style={{width:130}}/></label>
            <button className="btn small" onClick={applyCal}>Apply calibration</button>
            <button className="btn small secondary" onClick={()=>{setCalA(null);setCalB(null);}}>Reset points</button>
          </div>
          {project.calibration && <p className="muted small">Saved: {project.calibration.pxPerMm.toFixed(3)} px/mm · distance {project.calibration.distanceMm} mm · confidence {(project.calibration.confidence*100).toFixed(0)}%</p>}
          <div style={{marginTop:12,borderTop:'1px solid var(--border)',paddingTop:12}}>
            <strong>1-tap site measure</strong> <span className="muted small">— tap one wall above (calibration), then auto-dimension every traced room: longest wall length + floor area.</span>
            <div style={{marginTop:8}}><button className="btn small" onClick={()=>{
              const pool = generatedIds.length? project.shapes.filter(x=>generatedIds.includes(x.id)) : project.shapes.filter(x=>x.kind==='rect'||x.kind==='polygon');
              if(!pool.length){ notify('Trace a sketch first (Step 4) so there are rooms to measure.'); return; }
              const [swMm] = SHEETS[sheet]!;
              const factor = project.calibration ? 1000/(swMm*project.calibration.pxPerMm) : (parseInt((project.scale||'1:50').split(':')[1]!||'50',10)||50);
              const rooms = tracedRoomDims(pool, factor);
              if(!rooms.length){ notify('No closed rooms found in the traced shapes.'); return; }
              const newShapes:any[] = [];
              for(const r of rooms){
                newShapes.push(makeShape({kind:'dimension',layerId:'dimensions',name:'Wall '+r.name,points:[r.edge[0]!,r.edge[1]!],text:r.longestM.toFixed(2)+' m',stroke:'#b45309'}));
                newShapes.push(makeShape({kind:'text',layerId:'text',name:r.name+' area',points:[r.centroid,{x:r.centroid.x+300,y:r.centroid.y}],text:r.areaM2.toFixed(1)+' m²',fontSizeMm:4,stroke:'#111827'}));
              }
              update(pr=>({...pr,shapes:[...pr.shapes,...newShapes]}));
              notify(`Auto-dimensioned ${rooms.length} room(s) ×${factor.toFixed(2)}: `+rooms.map(r=>`${r.name} ${r.longestM.toFixed(1)}m / ${r.areaM2.toFixed(1)}m²`).join(', '));
            }}>📐 Auto-dimension traced rooms</button>
            <span className="muted small" style={{marginLeft:8}}>{project.calibration? 'Uses your 1-line calibration above.' : 'No calibration yet — uses drawing scale '+project.scale+'. Calibrate for true site sizes.'}</span></div>
          </div>
          <p className="muted small">Suggested scales: 1:1 · 1:2 · 1:5 · 1:10 · 1:20 · 1:50 · 1:100 · 1:200 · 1:500 — enter the real mm distance between your two marks; ARQORA stores the conversion.</p>
        </> : <p className="muted">Clean an image first, then pick two points here.</p>}
        <div className="row wrap" style={{marginTop:10}}>
          <span className="muted small">Quick scale presets (sets calMm helper):</span>
          {[100,500,1000,2000,5000].map(v=><button key={v} className="btn small secondary" onClick={()=>setCalMm(v)}>{v} mm</button>)}
        </div>
      </div>

      <div className="card" id="trace-step-5" style={{marginTop:14}}>
        <h3>{tr('trace.s6')}</h3>
        <div className="row wrap" style={{marginBottom:10}}>
          {(['overlay','split','original','vector'] as const).map(m=><button key={m} className={`btn small ${compare===m?'':'secondary'}`} onClick={()=>setCompare(m)}>{m}</button>)}
          <label style={{margin:0}}>Vector opacity <input type="range" min={0} max={1} step={0.05} value={overlay} onChange={e=>setOverlay(+e.target.value)} style={{width:140}}/></label>
          <span className="muted small">{generatedIds.length} traced shapes · inspect zoom in Draw (scroll to zoom, synchronized view = same canvas)</span>
        </div>
        {compare==='split' && img && cleanedUrl ? <div className="grid2"><div><label>Original (warped clean)</label><img src={cleanedUrl} alt="Cleaned original" style={{width:'100%',borderRadius:8}}/></div><div><label>Vector shapes (in Draw canvas)</label><div className="muted" style={{border:'1px dashed var(--border)',borderRadius:8,padding:16,minHeight:200}}>Open <strong>Draw</strong> to see {generatedIds.length} traced shapes overlaid on grid. Use opacity slider here as a guide; Draw canvas is the editable result.</div></div></div>
        : compare==='vector' ? <div className="muted" style={{border:'1px dashed var(--border)',borderRadius:8,padding:16}}>Vector-only view lives in <strong>Draw</strong>. {generatedIds.length} shapes generated{generatedIds.length?' — switch to Draw to edit nodes, join/split via node editing.':''}</div>
        : img ? <div style={{position:'relative'}}><img src={img.src} alt="Original" style={{width:'100%',borderRadius:8,opacity:compare==='original'?1:1}} />{compare==='overlay'&&cleanedUrl&&<img src={cleanedUrl} alt="Cleaned overlay" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',opacity:overlay,borderRadius:8}}/>}<span className="chip" style={{position:'absolute',left:10,top:10}}>Original + cleaned overlay {Math.round(overlay*100)}%</span></div>
        : <p className="muted">Load an image to compare.</p>}
        <p className="muted small" style={{marginTop:8}}>Difference highlighting: thin/dark areas in the cleaned overlay that have no vector counterpart are traced-vs-source gaps — re-run Clean with a lower manual threshold or Sauvola if faint 2H lines disappeared. Never export until you have inspected this view.</p>
      </div>

      <div className="card" style={{marginTop:14}}>
        <h3>Supported &amp; limits (Milestone 1)</h3>
        <ul className="muted small" style={{lineHeight:1.7}}>
          <li>JPEG / PNG / WebP + camera capture. PDF page rendering not bundled yet — export page as image first.</li>
          <li>Perspective: drag 4 corners by hand, or tap “Auto-find paper corners” (Harris detection) — if it fails, nothing is cropped; corners stay where you put them.</li>
          <li>PDF: page 1 rendered locally via pdf.js (lazy-loaded). Encrypted/multi-page: page 1 only in this release.</li>
          <li>Trace caps at 600 shapes per run for modest phones; simplify in Draw if needed.</li>
        </ul>
      </div>
    </div>
  );
}
