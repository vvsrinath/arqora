import type { Vec } from './model/types';

export interface BlockShapeData { kind: string; points: Vec[]; text?: string; fill?: string; strokeWidthMm: number; layerId: string; }
export type BlockKind = 'door' | 'doorDouble' | 'window' | 'stairU' | 'stairL' | 'wc' | 'basin' | 'tree' | 'person';
export const BLOCK_DEFS: { kind: BlockKind; label: string; icon: string; hint: string }[] = [
  { kind: 'door', label: 'Door (single)', icon: '⌐', hint: '900 mm leaf + swing' },
  { kind: 'doorDouble', label: 'Double Door', icon: '⌐⌐', hint: '1500 mm pair' },
  { kind: 'window', label: 'Window', icon: '▭', hint: '1500 × 150 plan symbol' },
  { kind: 'stairU', label: 'Stair U', icon: '≋', hint: 'Dog-legged stair with UP arrow' },
  { kind: 'stairL', label: 'Stair L', icon: '⌐', hint: 'L-shaped stair' },
  { kind: 'wc', label: 'WC', icon: '◎', hint: 'Water closet plan' },
  { kind: 'basin', label: 'Basin', icon: '◯', hint: 'Wash basin counter' },
  { kind: 'tree', label: 'Tree', icon: '🌳', hint: 'Canopy + trunk (site plan)' },
  { kind: 'person', label: 'Person', icon: '🧍', hint: 'Scale figure ~1700 mm' },
];
const line = (pts: [number, number][], layerId = 'walls', w = 0.35): BlockShapeData => ({ kind: 'polyline', points: pts.map(([x, y]) => ({ x, y })), strokeWidthMm: w, layerId });
const rect = (x1: number, y1: number, x2: number, y2: number, layerId = 'walls', w = 0.5): BlockShapeData => ({ kind: 'rect', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], strokeWidthMm: w, layerId });
const circ = (cx: number, cy: number, r: number, layerId = 'furniture', w = 0.35): BlockShapeData => ({ kind: 'circle', points: [{ x: cx, y: cy }, { x: r, y: 0 }], strokeWidthMm: w, layerId });
const arcPts = (cx: number, cy: number, r: number, a0: number, a1: number): [number, number][] => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 6; i++) { const a = a0 + (a1 - a0) * (i / 6); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return pts;
};

/** Block geometry in mm, origin at insertion point, +x right / +y down (drawing coords). */
export function blockShapes(kind: BlockKind, origin: Vec): BlockShapeData[] {
  const ox = origin.x, oy = origin.y;
  const T = (pts: [number, number][], layerId = 'walls', w = 0.35) => line(pts.map(([x, y]) => [x + ox, y + oy] as [number, number]), layerId, w);
  const R = (x1: number, y1: number, x2: number, y2: number, layerId = 'walls', w = 0.5) => rect(x1 + ox, y1 + oy, x2 + ox, y2 + oy, layerId, w);
  const C = (cx: number, cy: number, r: number, layerId = 'furniture') => circ(cx + ox, cy + oy, r, layerId);
  switch (kind) {
    case 'door': return [
      T([[0, 0], [900, 0]], 'doors'),
      T(arcPts(0, 0, 900, 0, Math.PI / 2), 'doors', 0.25),
      R(0, -40, 900, 0, 'doors', 0.5),
    ];
    case 'doorDouble': return [
      T([[0, 0], [750, 0]], 'doors'), T(arcPts(0, 0, 750, 0, Math.PI / 2), 'doors', 0.25), R(0, -40, 750, 0, 'doors', 0.5),
      T([[1500, 0], [750, 0]], 'doors'), T(arcPts(1500, 0, 750, Math.PI / 2, Math.PI), 'doors', 0.25), R(750, -40, 1500, 0, 'doors', 0.5),
    ];
    case 'window': return [
      R(0, 0, 1500, 150, 'windows', 0.5),
      T([[0, 50], [1500, 50]], 'windows', 0.35), T([[0, 100], [1500, 100]], 'windows', 0.35),
      T([[500, 0], [500, 150]], 'windows', 0.25), T([[1000, 0], [1000, 150]], 'windows', 0.25),
    ];
    case 'stairU': {
      const out: BlockShapeData[] = [R(0, 0, 2400, 3600, 'walls', 0.5)];
      for (let i = 1; i < 12; i++) { out.push(T([[0, i * 250], [1100, i * 250]], 'walls', 0.25)); out.push(T([[1300, 3600 - i * 250], [2400, 3600 - i * 250]], 'walls', 0.25)); }
      out.push(T([[550, 3400], [550, 900]], 'walls', 0.35));
      out.push(T([[490, 1050], [550, 880], [610, 1050]], 'walls', 0.35));
      out.push({ kind: 'text', points: [{ x: ox + 430, y: oy + 2150 }, { x: ox + 700, y: oy + 2150 }], text: 'UP', strokeWidthMm: 0.35, layerId: 'text' });
      out.push(T([[1850, 200], [1850, 2700]], 'walls', 0.35));
      out.push(T([[1790, 2550], [1850, 2720], [1910, 2550]], 'walls', 0.35));
      return out;
    }
    case 'stairL': {
      const out: BlockShapeData[] = [R(0, 0, 2400, 1100, 'walls', 0.5), R(0, 1100, 1100, 3300, 'walls', 0.5)];
      for (let i = 1; i < 10; i++) out.push(T([[i * 240, 0], [i * 240, 1100]], 'walls', 0.25));
      for (let i = 1; i < 9; i++) out.push(T([[0, 1100 + i * 250], [1100, 1100 + i * 250]], 'walls', 0.25));
      out.push(T([[300, 550], [1900, 550]], 'walls', 0.35));
      out.push(T([[1750, 490], [1920, 550], [1750, 610]], 'walls', 0.35));
      out.push({ kind: 'text', points: [{ x: ox + 2100, y: oy + 650 }, { x: ox + 2400, y: oy + 650 }], text: 'UP', strokeWidthMm: 0.35, layerId: 'text' });
      return out;
    }
    case 'wc': return [
      R(0, 0, 420, 180, 'furniture', 0.5),
      { kind: 'ellipse', points: [{ x: ox + 40, y: oy + 190 }, { x: ox + 380, y: oy + 600 }], strokeWidthMm: 0.5, layerId: 'furniture' },
      { kind: 'ellipse', points: [{ x: ox + 90, y: oy + 250 }, { x: ox + 330, y: oy + 510 }], strokeWidthMm: 0.35, layerId: 'furniture' },
    ];
    case 'basin': return [
      R(0, 0, 600, 500, 'furniture', 0.5),
      { kind: 'ellipse', points: [{ x: ox + 110, y: oy + 110 }, { x: ox + 490, y: oy + 390 }], strokeWidthMm: 0.35, layerId: 'furniture' },
      C(300, 250, 55, 'furniture'),
    ];
    case 'tree': return [
      C(0, 0, 750, 'furniture'), C(0, 0, 420, 'furniture'),
      T([[0, 0], [0, 190]], 'furniture', 0.7),
    ];
    case 'person': return [
      C(0, 140, 120, 'furniture'),
      T([[-170, 320], [170, 320]], 'furniture'), // shoulders
      T([[0, 260], [0, 820]], 'furniture'), // torso
      T([[0, 820], [-150, 1300]], 'furniture'), T([[0, 820], [150, 1300]], 'furniture'), // legs
      T([[-170, 320], [-230, 720]], 'furniture'), T([[170, 320], [230, 720]], 'furniture'), // arms
    ];
  }
}
