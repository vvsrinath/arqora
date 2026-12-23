import type { Shape } from '../model/types';
import { bbox } from './utils';
export function shapeToSvg(s:Shape, mmToPx=1): string {
  const sw=s.strokeWidthMm*mmToPx;
  const common=`fill="${s.fill==='none'?'none':s.fill}" fill-opacity="${s.fillOpacity}" stroke="${s.stroke}" stroke-width="${sw.toFixed(2)}" stroke-dasharray="${s.dash}" opacity="${s.opacity}"`;
  const pts=s.points;
  if(!pts.length) return '';
  switch(s.kind){
    case 'line': return `<line x1="${pts[0].x}" y1="${pts[0].y}" x2="${pts[pts.length-1].x}" y2="${pts[pts.length-1].y}" ${common}/>`;
    case 'polyline': return `<polyline points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/>`;
    case 'rect': { const b=bbox(pts); const rx=s.cornerRadiusMm?` rx="${s.cornerRadiusMm}"` : ''; return `<rect x="${b.x1}" y="${b.y1}" width="${b.x2-b.x1}" height="${b.y2-b.y1}"${rx} ${common}/>`; }
    case 'circle': { const r=pts[1]?pts[1].x:0; return `<circle cx="${pts[0].x}" cy="${pts[0].y}" r="${r}" ${common}/>`; }
    case 'ellipse': { const b=bbox(pts); return `<ellipse cx="${(b.x1+b.x2)/2}" cy="${(b.y1+b.y2)/2}" rx="${Math.abs(b.x2-b.x1)/2}" ry="${Math.abs(b.y2-b.y1)/2}" ${common}/>`; }
    case 'polygon': case 'hatch': return `<polygon points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/>`;
    case 'path': {
      if(pts.length<2) return '';
      const d=`M ${pts[0].x} ${pts[0].y} `+pts.slice(1).map(p=>`L ${p.x} ${p.y}`).join(' ');
      return `<path d="${d}" ${common}/>`;
    }
    case 'arc': {
      const c=pts[0], r=pts[1]?pts[1].x:0; const a1=pts[2]||{x:0,y:0}, a2=pts[3]||{x:0,y:0};
      const large = Math.abs(((Math.atan2(a2.y-c.y,a2.x-c.x)-Math.atan2(a1.y-c.y,a1.x-c.x)+Math.PI*2)%(Math.PI*2)))>Math.PI?1:0;
      return `<path d="M ${a1.x} ${a1.y} A ${r} ${r} 0 ${large} 1 ${a2.x} ${a2.y}" ${common}/>`;
    }
    case 'text': return `<text x="${pts[0].x}" y="${pts[0].y}" font-size="${(s.fontSizeMm||3.5)}" fill="${s.stroke}" font-family="Inter, system-ui, sans-serif">${escapeXml(s.text||'Text')}</text>`;
    case 'dimension': {
      const a=pts[0],b=pts[1]; if(!b) return '';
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
    case 'leader': {
      return `<polyline points="${pts.map(p=>`${p.x},${p.y}`).join(' ')}" ${common}/><text x="${pts[pts.length-1].x+2}" y="${pts[pts.length-1].y}" font-size="${s.fontSizeMm||3}" fill="${s.stroke}">${escapeXml(s.text||'')}</text>`;
    }
    default: return '';
  }
}
export function escapeXml(s:string){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
export function shapesToSvg(shapes:Shape[], w:number,h:number, title='ARQORA Drawing'): string {
  const body=shapes.map(s=>shapeToSvg(s)).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm"><title>${escapeXml(title)}</title><defs>${hatchDefs()}</defs>${body}</svg>`;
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
  while((m=reLine.exec(clean))) paths.push({points:[{x:num(m[1]),y:num(m[2])},{x:num(m[3]),y:num(m[4])}]});
  const rePts=/<(polyline|polygon)[^>]*points="([^"]+)"/gi;
  while((m=rePts.exec(clean))){ const pts=m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number); const points=[]; for(let i=0;i<pts.length-1;i+=2) points.push({x:pts[i],y:pts[i+1]}); if(points.length>=2) paths.push({points}); }
  const rePath=/<path[^>]*d="([^"]+)"/gi;
  while((m=rePath.exec(clean))){ const pts:{x:number;y:number}[]=[]; const tokens=m[1].match(/-?\d+\.?\d*(?:e-?\d+)?/gi)||[]; for(let i=0;i<tokens.length-1;i+=2){ const x=parseFloat(tokens[i]),y=parseFloat(tokens[i+1]); if(isFinite(x)&&isFinite(y)) pts.push({x,y}); } if(pts.length>=2) paths.push({points:pts}); }
  return {paths};
}
