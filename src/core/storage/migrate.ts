import type { ArqoraProject } from '../model/types';
import { CURRENT_SCHEMA, DEFAULT_LAYERS, SHEET_SIZES, uid, defaultStudent, ensureActivePage } from '../model/types';

/** Migrate any stored .arch / IndexedDB / OPFS record to the current schema.
 *  Never throws on missing fields: fills defaults, preserves known data.
 *  Returns null only when the record is fundamentally unusable (no id/shapes array). */
export function migrateProject(raw: any): ArqoraProject | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !Array.isArray(raw.shapes)) return null;
  const now = new Date().toISOString();
  const p: ArqoraProject = { ...raw };
  p.schemaVersion = CURRENT_SCHEMA;
  p.name = typeof p.name === 'string' && p.name ? p.name : 'Untitled project';
  p.createdAt = p.createdAt || now;
  p.updatedAt = p.updatedAt || p.createdAt;
  p.revision = typeof p.revision === 'number' ? p.revision : 1;
  p.units = 'mm';
  p.scale = p.scale || '1:50';
  p.layers = Array.isArray(p.layers) && p.layers.length ? p.layers.map((l: any) => ({ id: l.id || uid(), name: l.name || 'Layer', visible: l.visible !== false, locked: !!l.locked, color: l.color || '#111827', strokeWidthMm: l.strokeWidthMm || 0.35, opacity: l.opacity, blendMode: l.blendMode })) : DEFAULT_LAYERS.map(l => ({ ...l }));
  p.shapes = p.shapes.map((sh: any) => ({
    id: sh.id || uid(), kind: sh.kind || 'line', layerId: sh.layerId || 'walls', name: sh.name || 'Shape',
    points: Array.isArray(sh.points) ? sh.points.filter((q: any) => q && isFinite(q.x) && isFinite(q.y)) : [],
    stroke: sh.stroke || '#111827', strokeWidthMm: sh.strokeWidthMm || 0.5, fill: sh.fill ?? 'none', fillOpacity: sh.fillOpacity ?? 1,
    opacity: sh.opacity ?? 1, dash: sh.dash || '', text: sh.text, fontSizeMm: sh.fontSizeMm, hatchPattern: sh.hatchPattern,
    angle: sh.angle, groupId: sh.groupId, heightMm: sh.heightMm, sillMm: sh.sillMm, dimStyle: sh.dimStyle, cornerRadiusMm: sh.cornerRadiusMm,
    textAlign: sh.textAlign, lineHeightMm: sh.lineHeightMm, textBoxWmm: sh.textBoxWmm, gradFrom: sh.gradFrom, gradTo: sh.gradTo, gradAngle: sh.gradAngle, shadow: sh.shadow,
  }));
  if (!Array.isArray(p.pages) || !p.pages.length) {
    const d = SHEET_SIZES['A3']!;
    p.pages = [{ id: uid(), name: 'Sheet 1', size: 'A3', orientation: 'landscape', widthMm: d.w, heightMm: d.h, marginMm: 10, shapeIds: [], imageIds: [] }];
  }
  p.pages = p.pages.map((pg: any) => ({ id: pg.id || uid(), name: pg.name || 'Sheet', size: pg.size || 'A3', orientation: pg.orientation || 'landscape', widthMm: pg.widthMm || SHEET_SIZES[pg.size]!.w, heightMm: pg.heightMm || SHEET_SIZES[pg.size]!.h, marginMm: pg.marginMm ?? 10, shapeIds: pg.shapeIds || [], imageIds: pg.imageIds || [] }));
  if (!Array.isArray(p.images)) p.images = [];
  if (!Array.isArray(p.orthoBoxes)) p.orthoBoxes = [];
  if (!Array.isArray(p.subjects)) p.subjects = [];
  if (!Array.isArray(p.reviews)) p.reviews = [];
  p.student = { ...defaultStudent(), ...(p.student || {}) };
  p.institutionId = p.institutionId || '';
  p.projection = p.projection === 'third' ? 'third' : 'first';
  p.activeSubjectId = p.activeSubjectId || p.subjects[0]?.id || '';
  p.calibration = p.calibration && isFinite(p.calibration.pxPerMm) ? p.calibration : null;
  p.standardsProfileId = p.standardsProfileId || 'in-general';
  return ensureActivePage(p);
}
/** Stash unparseable stored records for manual recovery instead of silently dropping them. */
export function stashCorrupt(raw: unknown, source: string) {
  try {
    const key = 'arqora:corrupt-backup';
    const prev = JSON.parse(localStorage.getItem(key) || '[]');
    prev.push({ source, at: new Date().toISOString(), raw: String(raw).slice(0, 200000) });
    localStorage.setItem(key, JSON.stringify(prev.slice(-5)));
  } catch {}
}
