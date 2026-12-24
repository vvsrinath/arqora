import type { Shape } from '../model/types';
import { bbox } from './utils';
export function shapeToSvg(s:Shape, mmToPx=1): string {
  const sw=s.strokeWidthMm*mmToPx;
  const fillVal = s.fill==='gradient'? `url(#grad-${s.id})` : s.fill;
  const common=`fill="${fillVal==='none'?'none':fillVal}" fill-opacity="${s.fillOpacity}" stroke="${s.stroke}" stroke-width="${sw.toFixed(2)}" stroke-dasharray="${s.dash}" opacity="${s.opacity}"${s.shadow?' filter="url(#arqora-shadow)"':''}`;
  const pts=s.points;
  if(!pts.length) return '';
  switch(s.kind){
    case 'line': return `<line x1="${pts[0]!.x}" y1="${pts[0]!.y}" x2="${pts[pts.length-1]!.x}" y2="${pts[pts.length-1]!.y}" ${common}/>`;
    case 'polyline': return `<polyline points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/>`;
    case 'rect': { const b=bbox(pts); const rx=s.cornerRadiusMm?` rx="${s.cornerRadiusMm}"` : ''; return `<rect x="${b.x1}" y="${b.y1}" width="${b.x2-b.x1}" height="${b.y2-b.y1}"${rx} ${common}/>`; }
    case 'circle': { const r=pts[1]!?pts[1]!.x:0; return `<circle cx="${pts[0]!.x}" cy="${pts[0]!.y}" r="${r}" ${common}/>`; }
    case 'ellipse': { const b=bbox(pts); return `<ellipse cx="${(b.x1+b.x2)/2}" cy="${(b.y1+b.y2)/2}" rx="${Math.abs(b.x2-b.x1)/2}" ry="${Math.abs(b.y2-b.y1)/2}" ${common}/>`; }
    case 'polygon': case 'hatch': return `<polygon points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/>`;
    case 'path': {
      if(pts.length<2) return '';
      const d=`M ${pts[0]!.x} ${pts[0]!.y} `+pts.slice(1).map(p=>`L ${p.x} ${p.y}`).join(' ');
      return `<path d="${d}" ${common}/>`;
    }
    case 'arc': {
      const c=pts[0]!, r=pts[1]!?pts[1]!.x:0; const a1=pts[2]!||{x:0,y:0}, a2=pts[3]!||{x:0,y:0};
      const large = Math.abs(((Math.atan2(a2.y-c.y,a2.x-c.x)-Math.atan2(a1.y-c.y,a1.x-c.x)+Math.PI*2)%(Math.PI*2)))>Math.PI?1:0;
      return `<path d="M ${a1.x} ${a1.y} A ${r} ${r} 0 ${large} 1 ${a2.x} ${a2.y}" ${common}/>`;
    }
    case 'text': {
      const fs=s.fontSizeMm||3.5; const lh=s.lineHeightMm||fs*1.35;
      const maxChars=s.textBoxWmm? Math.max(4, Math.floor(s.textBoxWmm/(fs*0.58))) : 10000;
      const lines=wrapText(s.text||'Text', maxChars);
      const anchor=s.textAlign==='center'?'middle': s.textAlign==='right'?'end':'start';
      const tx=s.textAlign==='center'&&s.textBoxWmm? pts[0]!.x+s.textBoxWmm/2 : s.textAlign==='right'&&s.textBoxWmm? pts[0]!.x+s.textBoxWmm : pts[0]!.x;
      const tspans=lines.map((ln,i)=>`<tspan x="${tx}" dy="${i===0?0:lh}">${escapeXml(ln||' ')}</tspan>`).join('');
      return `<text x="${tx}" y="${pts[0]!.y}" text-anchor="${anchor}" font-size="${fs}" fill="${s.stroke}" font-family="Inter, system-ui, sans-serif">${tspans}</text>`;
    }
    case 'dimension': {
      const a=pts[0]!,b=pts[1]!; if(!b) return '';
      const len=Math.hypot(b.x-a.x,b.y-a.y); const label=s.text||`${len.toFixed(0)}`;
      const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const dx=len? (b.x-a.x)/len:1, dy=len? (b.y-a.y)/len:0;
      const px=-dy, py=dx; const ah=Math.max(3,(s.fontSizeMm||3)*1.6);
      let ends='';
      if(s.dimStyle==='tick'){
        ends=`<line x1="${a.x-px*ah*0.6}" y1="${a.y-py*ah*0.6}" x2="${a.x+px*ah*0.6}" y2="${a.y+py*ah*0.6}" stroke="${s.stroke}" stroke-width="${sw*1.4}"/><line x1="${b.x-px*ah*0.6}" y1="${b.y-py*ah*0.6}" x2="${b.x+px*ah*0.6}" y2="${b.y+py*ah*0.6}" stroke="${s.stroke}" stroke-width="${sw*1.4}"/>`;
      } else {
        const tri=(tip:{x:number;y:number},ux:number,uy:number)=>`<polygon points="${tip.x},${tip.y} ${tip.x+ux*ah+px*ah*0.38},${tip.y+uy*ah+py*ah*0.38} ${tip.x+ux*ah-px*ah*0.38},${tip.y+uy*ah-py*ah*0.38}" fill="${s.stroke}"/>`;
        ends=tri(a,dx,dy)+tri(b,-dx,-dy);
      }
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${s.stroke}" stroke-width="${sw}"/>${ends}<text x="${mid.x}" y="${mid.y-2}" font-size="${s.fontSizeMm||3}" text-anchor="middle" fill="${s.stroke}" font-family="Inter,system-ui,sans-serif">${escapeXml(label)}</text>`;
    }
    case 'angular': {
      const v=pts[0]!, a=pts[1]!, b=pts[2]!; if(!a||!b) return '';
      const r=Math.min(Math.hypot(a.x-v.x,a.y-v.y), Math.hypot(b.x-v.x,b.y-v.y))*0.55 || 100;
      const a1=Math.atan2(a.y-v.y,a.x-v.x), a2=Math.atan2(b.y-v.y,b.x-v.x);
      let d=a2-a1; while(d>Math.PI) d-=Math.PI*2; while(d<-Math.PI) d+=Math.PI*2;
      const arcPts=[]; for(let i=0;i<=10;i++){ const t=a1+d*(i/10); arcPts.push(`${(v.x+r*Math.cos(t)).toFixed(1)},${(v.y+r*Math.sin(t)).toFixed(1)}`); }
      const deg=Math.abs(d*180/Math.PI); const mid=a1+d/2;
      const tl=(v.x+r*1.45*Math.cos(mid)).toFixed(1), tt2=(v.y+r*1.45*Math.sin(mid)).toFixed(1);
      return `<polyline points="${arcPts.join(' ')}" fill="none" stroke="${s.stroke}" stroke-width="${sw}"/><line x1="${v.x}" y1="${v.y}" x2="${a.x}" y2="${a.y}" stroke="${s.stroke}" stroke-width="${sw}" stroke-dasharray="${s.dash}"/><line x1="${v.x}" y1="${v.y}" x2="${b.x}" y2="${b.y}" stroke="${s.stroke}" stroke-width="${sw}" stroke-dasharray="${s.dash}"/><text x="${tl}" y="${tt2}" font-size="${s.fontSizeMm||3.5}" text-anchor="middle" fill="${s.stroke}" font-family="ui-monospace,monospace">${escapeXml(s.text||deg.toFixed(0)+'°')}</text>`;
    }
    case 'leader': {
      return `<polyline points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/><text x="${pts[pts.length-1]!.x+2}" y="${pts[pts.length-1]!.y}" font-size="${s.fontSizeMm||3}" fill="${s.stroke}">${escapeXml(s.text||'')}</text>`;
    }
    default: return '';
  }
}
export function escapeXml(s:string){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
export function shapesToSvg(shapes:Shape[], w:number,h:number, title='ARQORA Drawing'): string {
  const body=shapes.map(s=>shapeToSvg(s)).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm"><title>${escapeXml(title)}</title><defs>${hatchDefs()}${shapes.map(s=>gradientDef(s)).join('')}${shapes.some(s=>s.shadow)?shadowFilterDef():''}</defs>${body}</svg>`;
}
export function hatchDefs(): string {
  const p=(id:string,path:string,color='#374151',gap=4)=>`<pattern id="${id}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"><path d="${path}" stroke="${color}" stroke-width="0.35"/></pattern>`;
  return [
    p('hatch-brick','M0 2 H4 M0 6 H4 M2 0 V2 M2 4 V6'),
    p('hatch-stone','M0 4 L4 0 M-1 1 L1 -1 M3 5 L5 3'),
    p('hatch-concrete','M0 0 L4 4 M4 0 L0 4'),
    p('hatch-earth','M0 4 L2 0 L4 4'),
    p('hatch-glass','M0 4 L4 0'),
    p('hatch-timber','M0 2 H4 M0 5 H4'),
    p('hatch-insulation','M1 1 Q2 3 3 1 Q2 -1 1 1'),
  ].join('');
}
export function parseSvg(text:string): {paths:{points:{x:number;y:number}[]}[] } {
  // Minimal safe parser: extract point lists from path/polyline/polygon/line/rect/circle. Scripts stripped.
  const clean=text.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/<defs[\s\S]*?<\/defs>/gi,'').replace(/on\w+="[^"]*"/gi,'').replace(/href\s*=\s*"javascript:[^"]*"/gi,'');
  const paths:{points:{x:number;y:number}[]}[]=[];
  const num=(s:string)=>parseFloat(s)||0;
  const reLine=/<line[^>]*x1="([\d.-]+)"[^>]*y1="([\d.-]+)"[^>]*x2="([\d.-]+)"[^>]*y2="([\d.-]+)"/gi; let m:any;
  while((m=reLine.exec(clean))) paths.push({points:[{x:num(m[1]!),y:num(m[2]!)},{x:num(m[3]!),y:num(m[4]!)}]});
  const rePts=/<(polyline|polygon)[^>]*points="([^"]+)"/gi;
  while((m=rePts.exec(clean))){ const pts=m[2]!.trim().split(/[\s,]+/).filter(Boolean).map(Number); const points=[]; for(let i=0;i<pts.length-1;i+=2) points.push({x:pts[i]!,y:pts[i+1]!}); if(points.length>=2) paths.push({points}); }
  const rePath=/<path[^>]*d="([^"]+)"/gi;
  while((m=rePath.exec(clean))){ const pts:{x:number;y:number}[]=[]; const tokens=m[1]!.match(/-?\d+\.?\d*(?:e-?\d+)?/gi)||[]; for(let i=0;i<tokens.length-1;i+=2){ const x=parseFloat(tokens[i]!),y=parseFloat(tokens[i+1]!); if(isFinite(x)&&isFinite(y)) pts.push({x,y}); } if(pts.length>=2) paths.push({points:pts}); }
  return {paths};
}

/** Wrap text into lines of at most maxChars (word-aware, explicit \n respected). */
export function wrapText(text: string, maxChars: number): string[] {
  const out: string[] = [];
  for (const para of (text || '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = words[0]!;
    for (let i = 1; i < words.length; i++) {
      if ((line + ' ' + words[i]!).length <= maxChars) line += ' ' + words[i]!;
      else { out.push(line); line = words[i]!; }
    }
    out.push(line);
  }
  return out.length ? out : [''];
}
export function gradientDef(s: Shape): string {
  if (s.fill !== 'gradient') return '';
  const ang = (s.gradAngle ?? 90) * Math.PI / 180;
  const x1 = 50 - Math.cos(ang) * 50, y1 = 50 - Math.sin(ang) * 50, x2 = 50 + Math.cos(ang) * 50, y2 = 50 + Math.sin(ang) * 50;
  return `<linearGradient id="grad-${s.id}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%"><stop offset="0" stop-color="${s.gradFrom || '#f59e0b'}"/><stop offset="1" stop-color="${s.gradTo || '#0f766e'}"/></linearGradient>`;
}
export function shadowFilterDef(): string {
  return `<filter id="arqora-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="1.5" dy="2.5" stdDeviation="2" flood-color="#1C1B17" flood-opacity="0.28"/></filter>`;
}
