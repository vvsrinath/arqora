import type { ArqoraProject } from './model/types';
import { uid } from './model/types';

export interface ClassPreset {
  college?: string; department?: string; subjectCode?: string; rollNo?: string; sheetNo?: string;
  projection?: 'first' | 'third'; scale?: string; sheetSize?: string; orientation?: 'portrait' | 'landscape'; marginMm?: number;
}
export function encodePreset(p: ClassPreset): string {
  const json = JSON.stringify(p);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decodePreset(s: string): ClassPreset | null {
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
    const json = decodeURIComponent(escape(atob(b64)));
    const o = JSON.parse(json);
    if (!o || typeof o !== 'object') return null;
    return o as ClassPreset;
  } catch { return null; }
}
const PENDING_KEY = 'arqora:pending-preset';
export function stashPendingPreset(p: ClassPreset) { try { localStorage.setItem(PENDING_KEY, JSON.stringify(p)); } catch {} }
export function takePendingPreset(): ClassPreset | null {
  try { const raw = localStorage.getItem(PENDING_KEY); if (!raw) return null; localStorage.removeItem(PENDING_KEY); return JSON.parse(raw); } catch { return null; }
}
export function peekPendingPreset(): ClassPreset | null {
  try { const raw = localStorage.getItem(PENDING_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
/** Apply a class preset onto a project (pure copy). Creates institution/subject when missing. */
export function applyPresetToProject(p: ArqoraProject, preset: ClassPreset): ArqoraProject {
  const np: ArqoraProject = JSON.parse(JSON.stringify(p));
  if (preset.college || preset.department) {
    const existing = np.institutionId && np.institutionId !== '';
    if (!existing) {
      const inst = { id: uid(), name: preset.college || 'My College', abbr: '', university: '', department: preset.department || 'Department of Architecture', verified: false, preferredSheets: [], titleBlockLayout: 'Bottom-right horizontal', studentFields: ['Register number', 'Roll number', 'Batch', 'Semester', 'Section'], projection: preset.projection || np.projection };
      np.institutionId = inst.id;
      // stash for Campus to pick up as a real institution profile
      try { const list = JSON.parse(localStorage.getItem('arqora:institutions') || '[]'); localStorage.setItem('arqora:institutions', JSON.stringify([...list, inst])); } catch {}
    }
  }
  if (preset.rollNo) np.student = { ...np.student, rollNo: preset.rollNo };
  if (preset.subjectCode || preset.sheetNo) {
    let subj = np.subjects.find(s => s.id === np.activeSubjectId);
    if (!subj) { subj = { id: uid(), subjectName: '', subjectCode: '', faculty: '', assignmentTitle: '', drawingTitle: '', submissionDate: new Date().toISOString().slice(0, 10), sheetNumber: '1', category: 'Studio' }; np.subjects.push(subj); np.activeSubjectId = subj.id; }
    if (preset.subjectCode) subj.subjectCode = preset.subjectCode;
    if (preset.sheetNo) subj.sheetNumber = preset.sheetNo;
  }
  if (preset.projection) np.projection = preset.projection;
  if (preset.scale) np.scale = preset.scale;
  if (preset.sheetSize || preset.orientation || preset.marginMm !== undefined) {
    const pg = np.pages.find(x => x.id === np.activePageId) || np.pages[0]!;
    if (pg) {
      if (preset.sheetSize && preset.sheetSize !== 'CUSTOM') {
        const dims: Record<string, [number, number]> = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297] };
        const d = dims[preset.sheetSize]!;
        if (d) { pg.size = preset.sheetSize as any; const land = (preset.orientation || pg.orientation) === 'landscape'; pg.widthMm = land ? Math.max(d[0]!, d[1]!) : Math.min(d[0]!, d[1]!); pg.heightMm = land ? Math.min(d[0]!, d[1]!) : Math.max(d[0]!, d[1]!); }
      }
      if (preset.orientation) pg.orientation = preset.orientation;
      if (preset.marginMm !== undefined && preset.marginMm >= 0) pg.marginMm = preset.marginMm;
    }
  }
  return np;
}
