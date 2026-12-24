import type { ArqoraProject } from './model/types';
import { newProject, makeShape, uid } from './model/types';

/** One-tap demo project: a small house plan + labelled rooms so students/teachers can explore instantly. */
export function buildDemoProject(): ArqoraProject {
  const p = newProject('Demo House — try me!');
  p.scale = '1:50';
  p.student = { ...p.student, fullName: 'Demo Student', registerNo: 'DEMO-001', batch: '2026–2031', semester: '3', section: 'A' };
  p.subjects = [{ id: uid(), subjectName: 'Architectural Drawing', subjectCode: 'DEMO-101', faculty: 'Demo Faculty', assignmentTitle: 'Residence plan', drawingTitle: 'Ground floor plan', submissionDate: new Date().toISOString().slice(0, 10), sheetNumber: '1', category: 'Studio' }];
  p.activeSubjectId = p.subjects[0]!.id;
  const rect = (name: string, x1: number, y1: number, x2: number, y2: number, layer = 'walls', w = 0.5) =>
    makeShape({ kind: 'rect', layerId: layer, name, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], strokeWidthMm: w });
  const line = (name: string, pts: [number, number][], layer = 'walls', w = 0.35) =>
    makeShape({ kind: 'polyline', layerId: layer, name, points: pts.map(([x, y]) => ({ x, y })), strokeWidthMm: w });
  const text = (t: string, x: number, y: number) =>
    makeShape({ kind: 'text', layerId: 'text', name: t, points: [{ x, y }, { x: x + 400, y }], text: t, fontSizeMm: 90 });
  p.shapes = [
    // outer walls 9000 x 6000 (mm)
    rect('Outer wall', 0, 0, 9000, 6000),
    // inner partitions
    line('Partition L', [[4000, 0], [4000, 6000]]),
    line('Partition B', [[4000, 3500], [9000, 3500]]),
    // door gaps suggested with dimension-less arcs drawn as polylines
    line('Door swing (Living)', [[4000, 1800], [4700, 2500], [4700, 1800]], 'doors'),
    // windows on south wall
    rect('Window S1', 600, 5900, 2400, 6000, 'windows', 0.35),
    rect('Window S2', 5000, 5900, 6800, 6000, 'windows', 0.35),
    rect('Window E1', 8900, 800, 9000, 2200, 'windows', 0.35),
    // furniture hints
    rect('Bed', 4500, 4000, 6500, 5500, 'furniture', 0.25),
    rect('Sofa', 800, 4200, 3200, 5200, 'furniture', 0.25),
    rect('Kitchen counter', 4200, 200, 7000, 800, 'furniture', 0.25),
    // hatch the wall band sample (bathroom)
    rect('Bath (hatched)', 7000, 3600, 8900, 5900, 'hatches', 0.25),
    text('LIVING', 1200, 2600),
    text('BEDROOM', 5000, 2700),
    text('KITCHEN', 4600, 1200),
    // dimensions
    makeShape({ kind: 'dimension', layerId: 'dimensions', name: 'Width 9000', points: [{ x: 0, y: -400 }, { x: 9000, y: -400 }], text: '9000', stroke: '#b45309' }),
    makeShape({ kind: 'dimension', layerId: 'dimensions', name: 'Depth 6000', points: [{ x: 9400, y: 0 }, { x: 9400, y: 6000 }], text: '6000', stroke: '#b45309' }),
    // north arrow-ish label shape for preflight
    makeShape({ kind: 'polyline', layerId: 'annotations', name: 'North arrow', points: [{ x: 9800, y: 5500 }, { x: 9850, y: 5200 }, { x: 9800, y: 5300 }, { x: 9750, y: 5200 }, { x: 9800, y: 5500 }], stroke: '#111827', strokeWidthMm: 0.5 }),
  ];
  (p.shapes.find(s => s.name.startsWith('Bath')) as { fill: string }).fill = 'url(#hatch-concrete)';
  p.pages.push({ id: uid(), name: 'Ortho Sheet (auto)', size: 'A3', orientation: 'landscape', widthMm: 420, heightMm: 297, marginMm: 10, shapeIds: [], imageIds: [] });
  return p;
}

export type SampleKind = 'ortho' | 'traced' | 'jury';
export const SAMPLES: { kind: SampleKind; label: string; desc: string }[] = [
  { kind: 'ortho', label: 'Sample: 1st-Year Orthographic Block', desc: 'Stepped block with front/top/side views, dimensions and hidden lines — pinch, toggle layers, export.' },
  { kind: 'traced', label: 'Sample: Traced Floor Plan', desc: 'A scanned-looking floor plan, already calibrated — see measured lengths and room areas.' },
  { kind: 'jury', label: 'Sample: A2 Jury Presentation Board', desc: 'Concept + ortho sheets with title block, ready to present or print.' },
];
export function buildSample(kind: SampleKind): ArqoraProject {
  if (kind === 'jury') {
    const p = buildDemoProject();
    p.name = 'Sample: A2 Jury Presentation Board';
    p.pages = [
      { id: uid(), name: 'Concept Board (A2)', size: 'A2', orientation: 'landscape', widthMm: 594, heightMm: 420, marginMm: 15, shapeIds: [], imageIds: [] },
      { id: uid(), name: 'Ortho Sheet (A2)', size: 'A2', orientation: 'landscape', widthMm: 594, heightMm: 420, marginMm: 15, shapeIds: [], imageIds: [] },
    ];
    p.activePageId = p.pages[0]!.id;
    return p;
  }
  if (kind === 'traced') {
    const p = buildDemoProject();
    p.name = 'Sample: Traced Floor Plan';
    p.shapes = p.shapes.map(s => ({ ...s, name: s.name.startsWith('Trace') ? s.name : 'Trace: ' + s.name }));
    p.calibration = { pxPerMm: 0.42, distanceMm: 4200, confidence: 0.88 };
    p.scale = '1:100';
    return p;
  }
  // ortho block sample
  const p = newProject('Sample: 1st-Year Orthographic Block');
  p.orthoBoxes = [
    { id: uid(), name: 'Base Block', x: 0, y: 0, z: 0, w: 4000, d: 3000, h: 1200 },
    { id: uid(), name: 'Upper Block', x: 1000, y: 800, z: 1200, w: 2000, d: 1400, h: 1800 },
  ];
  const rect = (name: string, x1: number, y1: number, x2: number, y2: number) => makeShape({ kind: 'rect', layerId: 'walls', name, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], strokeWidthMm: 0.5 });
  const txt = (t: string, x: number, y: number) => makeShape({ kind: 'text', layerId: 'text', name: t, points: [{ x, y }, { x: x + 600, y }], text: t, fontSizeMm: 110 });
  p.shapes = [
    rect('Front: Base Block', 0, 1800, 4000, 3000), rect('Front: Upper Block', 1000, 0, 3000, 1800),
    rect('Top: Base Block', 0, 3600, 4000, 6600), rect('Top: Upper Block', 1000, 4400, 3000, 5800),
    rect('Side: Base Block', 4600, 1800, 7600, 3000), rect('Side: Upper Block', 5400, 0, 6800, 1800),
    txt('FRONT VIEW', 1200, -350), txt('TOP VIEW', 1400, 3350), txt('SIDE VIEW', 5400, -350),
    makeShape({ kind: 'dimension', layerId: 'dimensions', name: 'Overall width', points: [{ x: 0, y: 3250 }, { x: 4000, y: 3250 }], text: '4000', stroke: '#B45309' }),
    makeShape({ kind: 'dimension', layerId: 'dimensions', name: 'Overall height', points: [{ x: -350, y: 0 }, { x: -350, y: 3000 }], text: '3000', stroke: '#B45309' }),
  ];
  return p;
}
