import type { ArqoraProject } from './model/types';
import { newProject, makeShape, uid } from './model/types';

/** One-tap demo project: a small house plan + labelled rooms so students/teachers can explore instantly. */
export function buildDemoProject(): ArqoraProject {
  const p = newProject('Demo House — try me!');
  p.scale = '1:50';
  p.student = { ...p.student, fullName: 'Demo Student', registerNo: 'DEMO-001', batch: '2026–2031', semester: '3', section: 'A' };
  p.subjects = [{ id: uid(), subjectName: 'Architectural Drawing', subjectCode: 'DEMO-101', faculty: 'Demo Faculty', assignmentTitle: 'Residence plan', drawingTitle: 'Ground floor plan', submissionDate: new Date().toISOString().slice(0, 10), sheetNumber: '1', category: 'Studio' }];
  p.activeSubjectId = p.subjects[0].id;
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
