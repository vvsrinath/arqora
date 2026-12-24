import type { Shape } from '../model/types';

/**
 * Lightweight ASCII DXF exporter (~150 lines).
 * Entities: LINE, LWPOLYLINE (rect/polygon/polyline/path/freehand), CIRCLE, ARC, ELLIPSE, TEXT.
 * Drawing coords are Y-down; DXF is Y-up, so Y is negated on export. Units: millimetres ($INSUNITS=4).
 * Layer names come from shape.layerId (sanitised). Unsupported kinds (dimension/leader/hatch fills)
 * are exported as their underlying geometry where sensible (dimension/leader → LINEs, hatch → outline).
 */
function pair(code: number, val: string | number): string {
  return `${String(code).padStart(3, ' ')}\n${val}\n`;
}
const f = (n: number) => {
  const v = Math.round(n * 1000) / 1000;
  return Number.isFinite(v) ? String(v) : '0';
};
function layerName(s: Shape): string {
  return (s.layerId || 'Walls').replace(/[^A-Za-z0-9 _-]/g, '_').slice(0, 31) || 'Walls';
}
function ptsToLw(s: Shape, pts: { x: number; y: number }[], closed: boolean): string {
  if (pts.length < 2) return '';
  let out = pair(0, 'LWPOLYLINE') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbPolyline') + pair(90, pts.length) + pair(70, closed ? 1 : 0);
  for (const p of pts) out += pair(10, f(p.x)) + pair(20, f(-p.y));
  return out;
}
export function shapesToDxf(shapes: Shape[]): string {
  let body = '';
  for (const s of shapes) {
    const pts = s.points;
    if (!pts.length) continue;
    switch (s.kind) {
      case 'line':
        if (pts.length >= 2) body += pair(0, 'LINE') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbLine')
          + pair(10, f(pts[0]!.x)) + pair(20, f(-pts[0]!.y)) + pair(30, 0)
          + pair(11, f(pts[pts.length - 1]!.x)) + pair(21, f(-pts[pts.length - 1]!.y)) + pair(31, 0);
        break;
      case 'rect': {
        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
        const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
        body += ptsToLw(s, [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }], true);
        break;
      }
      case 'polygon': case 'hatch':
        body += ptsToLw(s, pts, true); break;
      case 'polyline': case 'path':
        body += ptsToLw(s, pts, false); break;
      case 'circle': {
        const c = pts[0]!, r = pts[1]!?.x || 0;
        if (r > 0) body += pair(0, 'CIRCLE') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbCircle')
          + pair(10, f(c.x)) + pair(20, f(-c.y)) + pair(30, 0) + pair(40, f(r));
        break;
      }
      case 'ellipse': {
        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const rx = Math.abs(Math.max(...xs) - Math.min(...xs)) / 2, ry = Math.abs(Math.max(...ys) - Math.min(...ys)) / 2;
        if (rx > 0 && ry > 0) {
          const horiz = rx >= ry;
          body += pair(0, 'ELLIPSE') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbEllipse')
            + pair(10, f(cx)) + pair(20, f(-cy)) + pair(30, 0)
            + pair(11, f(horiz ? rx : 0)) + pair(21, f(horiz ? 0 : ry)) + pair(31, 0)
            + pair(40, f((horiz ? ry : rx) / (horiz ? rx : ry))) + pair(41, 0) + pair(42, 6.283185307);
        }
        break;
      }
      case 'arc': {
        const c = pts[0]!, r = pts[1]!?.x || 0, a = pts[2]!, b = pts[3]!;
        if (a && b && r > 0) {
          // DXF Y-up angles: drawing Y-down point (x,y) -> DXF angle atan2(-(y-cy), x-cx), normalised 0..360
          const ang = (p: { x: number; y: number }) => { const d = Math.atan2(-(p.y - c.y), p.x - c.x) * 180 / Math.PI; return ((d % 360) + 360) % 360; };
          body += pair(0, 'ARC') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbCircle')
            + pair(10, f(c.x)) + pair(20, f(-c.y)) + pair(30, 0) + pair(40, f(r)) + pair(50, f(ang(a))) + pair(51, f(ang(b)));
        }
        break;
      }
      case 'text': {
        const p = pts[0]!; const t = (s.text || '').replace(/\n/g, ' ').slice(0, 250);
        if (t) body += pair(0, 'TEXT') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbText')
          + pair(10, f(p.x)) + pair(20, f(-p.y)) + pair(30, 0) + pair(40, f(s.fontSizeMm || 3.5)) + pair(1, t);
        break;
      }
      case 'dimension': case 'leader': {
        for (let i = 0; i < pts.length - 1; i++) {
          body += pair(0, 'LINE') + pair(100, 'AcDbEntity') + pair(8, layerName(s)) + pair(100, 'AcDbLine')
            + pair(10, f(pts[i]!.x)) + pair(20, f(-pts[i]!.y)) + pair(30, 0)
            + pair(11, f(pts[i + 1]!.x)) + pair(21, f(-pts[i + 1]!.y)) + pair(31, 0);
        }
        break;
      }
      default: break;
    }
  }
  return [
    pair(0, 'SECTION'), pair(2, 'HEADER'),
    pair(9, '$ACADVER'), pair(1, 'AC1021'),
    pair(9, '$INSUNITS'), pair(70, 4),
    pair(0, 'ENDSEC'),
    pair(0, 'SECTION'), pair(2, 'ENTITIES'),
    body,
    pair(0, 'ENDSEC'), pair(0, 'EOF'), '',
  ].join('');
}
