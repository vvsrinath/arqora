export type Vec = { x: number; y: number };
export type Tool = 'select'|'line'|'polyline'|'rect'|'circle'|'polygon'|'freehand'|'text'|'dimension'|'leader'|'arc'|'bezier'|'hatch'|'pan'|'node'|'measure'|'ellipse'|'pencil'|'eraser'|'fill'|'join'|'wall'|'angledim';
export type ShapeKind = 'line'|'polyline'|'rect'|'circle'|'ellipse'|'polygon'|'path'|'text'|'dimension'|'leader'|'arc'|'hatch'|'angular';
export interface Shape {
  id: string; kind: ShapeKind; layerId: string; name: string;
  points: Vec[]; // world mm (drawing units). For rect: [x1,y1,x2,y2]; circle centre+r in points[1]!.x ; text content
  stroke: string; strokeWidthMm: number; fill: string; fillOpacity: number; opacity: number;
  dash: string; // svg dasharray
  text?: string; fontSizeMm?: number;
  hatchPattern?: string; angle?: number; // rotation deg around bbox centre
  scaleLabel?: string;
  groupId?: string;
  heightMm?: number; // user-entered true height for elevation-from-plan (optional)
  sillMm?: number; // height from ground to bottom of opening (windows/doors in elevation)
  dimStyle?: 'arrow' | 'tick';
  cornerRadiusMm?: number; // rounded corners for rect shapes
  textAlign?: 'left'|'center'|'right';
  lineHeightMm?: number;
  textBoxWmm?: number;
  gradFrom?: string; gradTo?: string; gradAngle?: number;
  shadow?: boolean;
}
export interface Layer { id: string; name: string; visible: boolean; locked: boolean; color: string; strokeWidthMm: number; opacity?: number; blendMode?: 'normal'|'multiply'|'overlay'|'screen'|'darken'; }
export interface SheetPage { id: string; name: string; size: 'A4'|'A3'|'A2'|'A1'|'A0'|'CUSTOM'; orientation: 'portrait'|'landscape'; widthMm: number; heightMm: number; marginMm: number; shapeIds: string[]; imageIds: string[]; }
export interface PlacedImage { id: string; name: string; dataUrl: string; xMm: number; yMm: number; wMm: number; hMm: number; pageId: string; opacity: number;
  crop?: { l: number; t: number; r: number; b: number }; // fractions 0..0.9
  frameShape?: 'rect'|'circle'|'arch';
  knockoutWhite?: boolean; processedDataUrl?: string;
  blendMode?: 'normal'|'multiply'|'overlay';
  rotateDeg?: number;
}
export interface OrthoBox { id: string; name: string; x: number; y: number; z: number; w: number; d: number; h: number; } // mm, z up
export interface ReviewNote { id: string; pageId: string; xMm: number; yMm: number; text: string; stamp?: string; author: string; createdAt: string; status: 'open'|'approved'|'revision'; }
export interface Institution {
  id: string; name: string; abbr: string; university: string; department: string; address?: string; website?: string;
  logoDataUrl?: string; verified: boolean; verifiedNote?: string; preferredSheets: string[]; titleBlockLayout: string;
  studentFields: string[]; projection: 'first'|'third';
}
export interface StudentProfile { fullName: string; registerNo: string; universityNo: string; rollNo: string; admissionNo: string; batch: string; academicYear: string; semester: string; section: string; studioGroup: string; }
export interface SubjectProfile { id: string; subjectName: string; subjectCode: string; faculty: string; assignmentTitle: string; drawingTitle: string; submissionDate: string; sheetNumber: string; category: string; }
export interface JuryCriterion { name: string; max: number; score: number; }
export interface JuryRecord { criteria: JuryCriterion[]; panelists: string; date: string; verdict: string; }
export const CURRENT_SCHEMA = 2;
export interface ArqoraProject {
  schemaVersion?: number;
  id: string; name: string; createdAt: string; updatedAt: string; revision: number;
  units: 'mm'; scale: string; // e.g. "1:50"
  shapes: Shape[]; layers: Layer[]; pages: SheetPage[]; activePageId: string;
  images: PlacedImage[]; orthoBoxes: OrthoBox[]; projection: 'first'|'third';
  institutionId: string; student: StudentProfile; subjects: SubjectProfile[]; activeSubjectId: string;
  reviews: ReviewNote[]; calibration: { pxPerMm: number; distanceMm: number; confidence: number } | null;
  standardsProfileId: string;
  jury?: JuryRecord;
}
export interface Manifest { schemaVersion?: number; formatVersion: string; appVersion: string; projectId: string; createdAt: string; updatedAt: string; units: string; scale: string; assets: string[]; }
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const SHEET_SIZES: Record<string, { w: number; h: number }> = {
  A0: { w: 841, h: 1189 }, A1: { w: 594, h: 841 }, A2: { w: 420, h: 594 }, A3: { w: 297, h: 420 }, A4: { w: 210, h: 297 },
};
export const LINE_WEIGHTS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0];
export const LINE_ROLES: Record<string, number> = { Construction: 0.13, Projection: 0.18, Hidden: 0.25, 'Secondary visible': 0.35, 'Primary visible': 0.5, 'Section cut': 0.7, 'Heavy ground / border': 1.0 };
export const DASHES: Record<string, string> = { Continuous: '', 'Short dash': '6 3', 'Long dash': '14 3', 'Centre line': '18 3 3 3', 'Chain line': '18 3 4 3 3 3', 'Hidden line': '8 3' };
export const DEFAULT_LAYERS: Layer[] = [
  { id: 'construction', name: 'Construction', visible: true, locked: false, color: '#94a3b8', strokeWidthMm: 0.13 },
  { id: 'grid', name: 'Grid', visible: true, locked: false, color: '#cbd5e1', strokeWidthMm: 0.13 },
  { id: 'dimensions', name: 'Dimensions', visible: true, locked: false, color: '#b45309', strokeWidthMm: 0.25 },
  { id: 'walls', name: 'Walls', visible: true, locked: false, color: '#111827', strokeWidthMm: 0.5 },
  { id: 'doors', name: 'Doors', visible: true, locked: false, color: '#0f766e', strokeWidthMm: 0.35 },
  { id: 'windows', name: 'Windows', visible: true, locked: false, color: '#2563eb', strokeWidthMm: 0.35 },
  { id: 'furniture', name: 'Furniture', visible: true, locked: false, color: '#7c3aed', strokeWidthMm: 0.25 },
  { id: 'hatches', name: 'Hatches', visible: true, locked: false, color: '#374151', strokeWidthMm: 0.25 },
  { id: 'text', name: 'Text', visible: true, locked: false, color: '#111827', strokeWidthMm: 0.25 },
  { id: 'annotations', name: 'Annotations', visible: true, locked: false, color: '#dc2626', strokeWidthMm: 0.35 },
];
export function defaultStudent(): StudentProfile { return { fullName:'', registerNo:'', universityNo:'', rollNo:'', admissionNo:'', batch:'', academicYear:'', semester:'', section:'', studioGroup:'' }; }
export function makeShape(partial: Partial<Shape>): Shape {
  return { id: uid(), kind: 'line', layerId: 'walls', name: 'Shape', points: [], stroke: '#111827', strokeWidthMm: 0.5, fill: 'none', fillOpacity: 1, opacity: 1, dash: '', fontSizeMm: 3.5, ...partial };
}
export function newProject(name: string): ArqoraProject {
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA, id: uid(), name, createdAt: now, updatedAt: now, revision: 1, units: 'mm', scale: '1:100', // smart default: A3 @ 1:100, ready to draw (change anytime in Sheets/More)
    shapes: [], layers: DEFAULT_LAYERS.map(l => ({...l})), pages: [{ id: uid(), name: 'Sheet 1', size: 'A3', orientation: 'landscape', widthMm: 420, heightMm: 297, marginMm: 10, shapeIds: [], imageIds: [] }],
    activePageId: '', images: [], orthoBoxes: [{ id: uid(), name: 'Block A', x:0,y:0,z:0,w:3000,d:2000,h:3000 },{ id: uid(), name: 'Block B', x:2000,y:500,z:0,w:1500,d:1500,h:1800 }],
    projection: 'first', institutionId: '', student: defaultStudent(), subjects: [], activeSubjectId: '', reviews: [], calibration: null, standardsProfileId: 'in-general',
  };
}
export function ensureActivePage(p: ArqoraProject) { if (!p.pages.find(x=>x.id===p.activePageId)) p.activePageId = p.pages[0]!?.id || ''; return p; }
