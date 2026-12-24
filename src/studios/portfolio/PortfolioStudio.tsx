import React, { useMemo, useState } from 'react';
import type { ArqoraProject } from '../../core/model/types';
import { uid } from '../../core/model/types';
import { shapeToSvg } from '../../core/geometry/svg';
import { bbox } from '../../core/geometry/utils';

export interface Achievement { id: string; title: string; year: string; description: string; }
const ACH_KEY = 'arqora:achievements';
export function loadAchievements(): Achievement[] { try { return JSON.parse(localStorage.getItem(ACH_KEY) || '[]'); } catch { return []; } }
export function saveAchievements(a: Achievement[]) { try { localStorage.setItem(ACH_KEY, JSON.stringify(a)); } catch {} }

/** Auto-derived skills from what's actually in a project (honest tags, not self-claims). */
export function deriveSkills(p: ArqoraProject): string[] {
  const skills: string[] = [];
  if (p.shapes.some(s => s.name.toLowerCase().includes('trace'))) skills.push('Manual-to-SVG tracing');
  if (p.shapes.some(s => s.kind === 'hatch')) skills.push('Hatch & poché');
  if (p.shapes.some(s => s.kind === 'dimension')) skills.push('Dimensioning');
  if (p.shapes.some(s => s.kind === 'text')) skills.push('Labelling & annotation');
  if (p.orthoBoxes.length) skills.push('Orthographic projection');
  if (p.pages.length > 1) skills.push('Multi-sheet publishing');
  if (p.images.length) skills.push('Raster + vector composition');
  if (p.reviews.length) skills.push('Review & revision');
  if (p.calibration) skills.push('Scale calibration');
  return skills;
}
export function projectThumbnail(p: ArqoraProject, w = 400, h = 260): string {
  const pts = p.shapes.flatMap(s => s.points);
  if (!pts.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#f1f5f9"/><text x="${w / 2}" y="${h / 2}" textAnchor="middle" fill="#64748b" font-size="16">No drawings yet</text></svg>`;
  const b = bbox(pts); const pad = Math.max(50, (b.x2 - b.x1) * 0.06);
  const inner = p.shapes.map(sh => shapeToSvg(sh)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x1 - pad} ${b.y1 - pad} ${(b.x2 - b.x1) + pad * 2} ${(b.y2 - b.y1) + pad * 2}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"><rect x="${b.x1 - pad}" y="${b.y1 - pad}" width="${(b.x2 - b.x1) + pad * 2}" height="${(b.y2 - b.y1) + pad * 2}" fill="#ffffff"/>${inner}</svg>`;
}

interface Props { projects: ArqoraProject[]; current: ArqoraProject | null; open: (id: string) => void; go: (v: string) => void; notify: (m: string) => void; }

export default function PortfolioStudio({ projects, current, open, go, notify }: Props) {
  const [ach, setAch] = useState<Achievement[]>(() => loadAchievements());
  const [draft, setDraft] = useState({ title: '', year: '', description: '' });
  const [best, setBest] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('arqora:best-works') || '[]'); } catch { return []; } });
  const profileProj = current && current.student.fullName ? current : projects.find(p => p.student.fullName) || current || projects[0]! || null;
  const allSkills = useMemo(() => [...new Set(projects.flatMap(deriveSkills))], [projects]);
  const bestProjects = projects.filter(p => best.includes(p.id));
  const toggleBest = (id: string) => { setBest(prev => { const n = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]; try { localStorage.setItem('arqora:best-works', JSON.stringify(n)); } catch {} return n; }); };
  const addAch = () => { if (!draft.title.trim()) return notify('Give the achievement a title first.'); const n = [...ach, { id: uid(), ...draft }]; setAch(n); saveAchievements(n); setDraft({ title: '', year: '', description: '' }); notify('Achievement added to your profile.'); };

  const exportPortfolio = () => {
    const st = profileProj?.student;
    const works = (bestProjects.length ? bestProjects : projects).map(p => `<section><h2>${p.name}</h2><p>${p.shapes.length} drawing shapes · ${p.pages.length} sheet(s) · ${new Date(p.updatedAt).toLocaleDateString()}</p>${projectThumbnail(p, 900, 560)}</section>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Architecture Portfolio</title><style>body{font-family:system-ui;max-width:210mm;margin:12mm auto;color:#111} h1{color:#0f766e} section{page-break-inside:avoid;border-top:1px solid #ccc;padding-top:6mm} .chip{display:inline-block;border:1px solid #0f766e;color:#0f766e;border-radius:99px;padding:2px 10px;margin:2px}</style></head><body><h1>${st?.fullName || 'Architecture Student'} — Portfolio</h1><p>${[st?.registerNo && 'Register: ' + st.registerNo, st?.batch && 'Batch: ' + st.batch, st?.semester && 'Semester: ' + st.semester, st?.section && 'Section: ' + st.section].filter(Boolean).join(' · ')}</p><p>${allSkills.map(s => `<span class="chip">${s}</span>`).join('')}</p><h2>Achievements</h2><ul>${ach.map(a => `<li><strong>${a.title}</strong> (${a.year}) — ${a.description}</li>`).join('') || '<li>None listed yet.</li>'}</ul>${works}<p style="color:#64748b">Made with ARQORA · ${new Date().toLocaleDateString()}</p></body></html>`;
    const b = new Blob([html], { type: 'text/html' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'arqora-portfolio.html'; a.click(); notify('Portfolio downloaded — open it and Print → Save as PDF for jury/submission.');
  };

  return <div>
    <div className="card" style={{ marginBottom: 14 }}>
      <h2 style={{ marginTop: 0 }}>Arch Profile — my architecture portfolio</h2>
      <p className="muted">Your best works, your skills (auto-detected from your drawings), and your achievements — ready for jury, placements, and scholarships. Star your best projects below, then export a printable portfolio.</p>
      {profileProj ? <div className="row wrap" style={{ marginTop: 8 }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <strong style={{ fontSize: '1.2rem' }}>{profileProj.student.fullName || 'Set your name in Academic Profile'}</strong>
          <div className="muted small">{[profileProj.student.registerNo && 'Register ' + profileProj.student.registerNo, profileProj.student.batch, profileProj.student.semester && 'Sem ' + profileProj.student.semester, profileProj.student.section && 'Section ' + profileProj.student.section].filter(Boolean).join(' · ')}</div>
          <div style={{ marginTop: 8 }}>{allSkills.length ? allSkills.map(s => <span key={s} className="chip" style={{ margin: '2px 4px 2px 0' }}>{s}</span>) : <span className="muted small">Skills appear here automatically as you trace, draw, project and publish.</span>}</div>
        </div>
        <button className="btn" onClick={exportPortfolio}>Export portfolio (printable HTML)</button>
        <button className="btn secondary" onClick={() => go('review')}>Open Jury Review →</button>
      </div> : <p className="muted">Create a project first — your profile grows from your drawings.</p>}
    </div>

    <div className="grid3">
      {projects.length === 0 && <p className="muted">No projects yet.</p>}
      {projects.map(p => (
        <div key={p.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div dangerouslySetInnerHTML={{ __html: projectThumbnail(p, 400, 200) }} style={{ background: '#fff' }} role="img" aria-label={`Preview of ${p.name}`} />
          <div style={{ padding: 14 }}>
            <div className="row"><strong style={{ flex: 1 }}>{p.name}</strong><button className="icon-btn small" onClick={() => toggleBest(p.id)} aria-pressed={best.includes(p.id)} title={best.includes(p.id) ? 'Remove from best works' : 'Star as best work'}>{best.includes(p.id) ? '★ Best' : '☆ Star'}</button></div>
            <div className="muted small">{p.shapes.length} shapes · {p.pages.length} sheet(s) · {new Date(p.updatedAt).toLocaleDateString()}</div>
            <div style={{ marginTop: 6 }}>{deriveSkills(p).slice(0, 4).map(s => <span key={s} className="chip" style={{ margin: '2px 4px 2px 0' }}>{s}</span>)}</div>
            <button className="btn small" style={{ marginTop: 10 }} onClick={() => open(p.id)}>Open in Draw</button>
          </div>
        </div>))}
    </div>

    <div className="card" style={{ marginTop: 14 }}>
      <h3 style={{ marginTop: 0 }}>Achievements &amp; repertoire</h3>
      <p className="muted small">Competitions, workshops, site visits, precedents you studied — your growing repertoire as an architecture student.</p>
      {ach.length === 0 ? <p className="muted">Nothing listed yet. Add your first achievement below.</p> : ach.map(a => (
        <div key={a.id} className="row" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 10, marginBottom: 8 }}>
          <span className="chip ok">{a.year || '—'}</span><div style={{ flex: 1 }}><strong>{a.title}</strong><div className="muted small">{a.description}</div></div>
          <button className="btn small danger" onClick={() => { const n = ach.filter(x => x.id !== a.id); setAch(n); saveAchievements(n); }}>Delete</button>
        </div>))}
      <div className="grid3" style={{ marginTop: 10 }}>
        <div><label>Title</label><input value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} placeholder="e.g. Site visit — Chettinad inspiration study" /></div>
        <div><label>Year</label><input value={draft.year} onChange={e => setDraft(d => ({ ...d, year: e.target.value }))} placeholder="2026" /></div>
        <div><label>What you learned</label><input value={draft.description} onChange={e => setDraft(d => ({ ...d, description: e.target.value }))} placeholder="One honest line" /></div>
      </div>
      <button className="btn small" style={{ marginTop: 10 }} onClick={addAch}>+ Add achievement</button>
    </div>
  </div>;
}
