import type { Vec } from '../model/types';

export interface DxfShapeData { kind: string; points: Vec[]; text?: string; closed?: boolean; }
export interface DxfResult { shapes: DxfShapeData[]; skipped: number; insunits: number | null; scaleToMm: number; }
/**
 * Minimal ASCII DXF reader (subset): LINE, LWPOLYLINE, POLYLINE/VERTEX/SEQEND,
 * CIRCLE, ARC, TEXT/MTEXT, POINT(ignore). Y is flipped (DXF Y-up → drawing Y-down).
 * $INSUNITS: 1=inch(×25.4), 4=mm(×1), 0/other=×1 with caller warning. Entities capped by caller.
 */
export function parseDxf(text: string): DxfResult {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i]!.trim(), 10);
    if (!Number.isNaN(code)) pairs.push([code, lines[i + 1]!]);
  }
  let insunits: number | null = null;
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i]![0] === 9 && pairs[i]![1].trim() === '$INSUNITS' && pairs[i + 1]![0] === 70) insunits = parseInt(pairs[i + 1]![1], 10);
  }
  const scaleToMm = insunits === 1 ? 25.4 : 1;
  const S = (v: number) => v * scaleToMm;
  const shapes: DxfShapeData[] = [];
  let skipped = 0;
  // find ENTITIES
  let inEntities = false;
  let i = 0;
  const num = (v: string) => parseFloat(v) || 0;
  while (i < pairs.length) {
    const [code, val] = pairs[i]!;
    if (code === 2 && val.trim() === 'ENTITIES') { inEntities = true; i++; continue; }
    if (code === 0 && val.trim() === 'ENDSEC' && inEntities) break;
    if (!inEntities || code !== 0) { i++; continue; }
    const type = val.trim();
    // collect this entity's codes until next 0
    const ent: [number, string][] = [];
    i++;
    while (i < pairs.length && pairs[i]![0] !== 0) { ent.push(pairs[i]!); i++; }
    const get = (c: number) => { const f = ent.find(([k]) => k === c); return f ? num(f[1]!) : 0; };
    const getAll = (c: number) => ent.filter(([k]) => k === c).map(([, v]) => num(v));
    const flip = (x: number, y: number): Vec => ({ x: S(x), y: -S(y) });
    try {
      if (type === 'LINE') {
        shapes.push({ kind: 'line', points: [flip(get(10), get(20)), flip(get(11), get(21))] });
      } else if (type === 'LWPOLYLINE') {
        const xs = getAll(10), ys = getAll(20);
        const pts: Vec[] = [];
        for (let k = 0; k < Math.min(xs.length, ys.length); k++) pts.push(flip(xs[k]!, ys[k]!));
        const closed = (get(70) & 1) === 1;
        if (pts.length >= 2) shapes.push({ kind: closed && pts.length >= 3 ? 'polygon' : 'polyline', points: pts, closed });
        else skipped++;
      } else if (type === 'CIRCLE') {
        const c = flip(get(10), get(20)); const r = S(get(40));
        shapes.push({ kind: 'circle', points: [c, { x: r, y: 0 }] });
      } else if (type === 'ARC') {
        const c = flip(get(10), get(20)); const r = S(get(40));
        const a1 = (get(50) * Math.PI) / 180, a2 = (get(51) * Math.PI) / 180;
        const p1 = { x: c.x + r * Math.cos(a1), y: c.y - r * Math.sin(a1) };
        const p2 = { x: c.x + r * Math.cos(a2), y: c.y - r * Math.sin(a2) };
        // DXF Y-up angles: our flipped Y uses -sin; store centre, radius, start, end (svg.ts arc convention)
        shapes.push({ kind: 'arc', points: [c, { x: r, y: 0 }, p1, p2] });
      } else if (type === 'TEXT' || type === 'MTEXT') {
        const t = ent.filter(([k]) => k === 1).map(([, v]) => v).join('').replace(/\\P/g, ' ').replace(/\{[^}]*\}/g, '').trim();
        const p = flip(get(10), get(20));
        if (t) shapes.push({ kind: 'text', points: [p, { x: p.x + 100, y: p.y }], text: t });
        else skipped++;
      } else if (type === 'POLYLINE') {
        // old-style: following VERTEX entities until SEQEND (handled by consuming pairs below)
        const verts: Vec[] = []; let closed = (get(70) & 1) === 1;
        while (i < pairs.length && pairs[i]![0] === 0 && pairs[i]![1].trim() === 'VERTEX') {
          i++; const vent: [number, string][] = [];
          while (i < pairs.length && pairs[i]![0] !== 0) { vent.push(pairs[i]!); i++; }
          const gx = (c2: number) => { const f = vent.find(([k]) => k === c2); return f ? num(f[1]!) : 0; };
          verts.push(flip(gx(10), gx(20)));
        }
        if (i < pairs.length && pairs[i]![0] === 0 && pairs[i]![1].trim() === 'SEQEND') { i++; while (i < pairs.length && pairs[i]![0] !== 0) i++; }
        if (verts.length >= 2) shapes.push({ kind: closed && verts.length >= 3 ? 'polygon' : 'polyline', points: verts, closed });
        else skipped++;
      } else skipped++;
    } catch { skipped++; }
  }
  return { shapes, skipped, insunits, scaleToMm };
}
