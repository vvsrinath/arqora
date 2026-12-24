export interface Ruleset {
  id: string; name: string; tier: 1 | 2 | 3;
  source: string; version: string; jurisdiction: string;
  maxFSI: number | null; groundCoveragePct: number | null;
  frontSetbackM: number | null; rearSetbackM: number | null; sideSetbackM: number | null;
  osrPct: number | null; riserMaxMm: number | null; treadMinMm: number | null; rampDenominator: number | null;
  indicative?: boolean; customEdited?: boolean;
}
/** Tier 1 — National baseline reference values (educational defaults; verify against official documents). */
export const TIER1: Ruleset = {
  id: 'nbc-baseline', name: 'NBC 2016 — National Baseline (reference)', tier: 1,
  source: 'National Building Code of India 2016 (BIS) — stairs/ramps/barrier-free access chapters; BIS SP 46 drafting conventions; URDPFI urban planning benchmarks (parking/density references)',
  version: 'NBC 2016 (verify current edition)', jurisdiction: 'India (national)',
  maxFSI: null, groundCoveragePct: null, frontSetbackM: null, rearSetbackM: null, sideSetbackM: null, osrPct: null,
  riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12,
};
/** Tier 2 — State/municipal presets. Numeric values are INDICATIVE classroom starting points
 *  (zone/road-width dependent in reality) — always verify against the official byelaw. */
export const STATE_PRESETS: Ruleset[] = [
  { id: 'tn', name: 'Tamil Nadu — TNCDBR 2019 (CMDA/DTCP)', tier: 2, source: 'Tamil Nadu Combined Development & Building Rules 2019', version: '2019 (verify amendments)', jurisdiction: 'Tamil Nadu', maxFSI: 1.5, groundCoveragePct: 40, frontSetbackM: 1.5, rearSetbackM: 1.0, sideSetbackM: 1.0, osrPct: 10, riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12, indicative: true },
  { id: 'mh', name: 'Maharashtra — UDCPR', tier: 2, source: 'Unified Development Control & Promotion Regulations (UDCPR), Maharashtra', version: 'Current edition — verify', jurisdiction: 'Maharashtra', maxFSI: 1.1, groundCoveragePct: 40, frontSetbackM: 1.5, rearSetbackM: 1.0, sideSetbackM: 1.0, osrPct: 10, riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12, indicative: true },
  { id: 'dl', name: 'Delhi / NCR — MPD 2021 / UBBL Delhi', tier: 2, source: 'Master Plan for Delhi / Unified Building Bye-Laws, Delhi', version: 'MPD-2021 (verify)', jurisdiction: 'Delhi / NCR', maxFSI: 1.75, groundCoveragePct: 50, frontSetbackM: 3, rearSetbackM: 2, sideSetbackM: 1, osrPct: 15, riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12, indicative: true },
  { id: 'ka', name: 'Karnataka — Municipal Building Bye-laws', tier: 2, source: 'Karnataka Municipal Corporation / Town & Country Planning Building Bye-laws', version: 'Current edition — verify', jurisdiction: 'Karnataka', maxFSI: 1.75, groundCoveragePct: 50, frontSetbackM: 3, rearSetbackM: 1.5, sideSetbackM: 1.0, osrPct: 10, riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12, indicative: true },
  { id: 'kl', name: 'Kerala — KMBR / KPBR', tier: 2, source: 'Kerala Municipal Building Rules / Kerala Panchayat Building Rules', version: 'Current edition — verify', jurisdiction: 'Kerala', maxFSI: 1.5, groundCoveragePct: 50, frontSetbackM: 3, rearSetbackM: 1.5, sideSetbackM: 1.5, osrPct: 10, riserMaxMm: 190, treadMinMm: 250, rampDenominator: 12, indicative: true },
  { id: 'custom-blank', name: 'Custom / Other State (blank template)', tier: 2, source: 'Enter your municipality’s byelaw name & edition', version: '', jurisdiction: 'Custom', maxFSI: null, groundCoveragePct: null, frontSetbackM: null, rearSetbackM: null, sideSetbackM: null, osrPct: null, riserMaxMm: null, treadMinMm: null, rampDenominator: null },
];
export function blankCustom(name = 'My Custom Ruleset'): Ruleset {
  return { id: 'custom-' + Math.random().toString(36).slice(2, 8), name, tier: 3, source: '', version: '', jurisdiction: 'Custom', maxFSI: null, groundCoveragePct: null, frontSetbackM: null, rearSetbackM: null, sideSetbackM: null, osrPct: null, riserMaxMm: null, treadMinMm: null, rampDenominator: null, customEdited: true };
}
const CUSTOM_KEY = 'arqora:custom-rulesets';
const ACTIVE_KEY = 'arqora:active-ruleset';
export function loadCustomRulesets(): Ruleset[] { try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); } catch { return []; } }
export function saveCustomRulesets(list: Ruleset[]) { try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch {} }
export function allRulesets(): Ruleset[] { return [TIER1, ...STATE_PRESETS, ...loadCustomRulesets()]; }
export function loadActiveRulesetId(): string { try { return localStorage.getItem(ACTIVE_KEY) || 'tn'; } catch { return 'tn'; } }
export function saveActiveRulesetId(id: string) { try { localStorage.setItem(ACTIVE_KEY, id); } catch {} }
export function findRuleset(id: string): Ruleset { return allRulesets().find(r => r.id === id) || STATE_PRESETS[0]!; }
/** Tier resolution: custom/preset value wins, else Tier-1 baseline, else null. */
export function effectiveRuleset(r: Ruleset): Required<Omit<Ruleset, 'id' | 'name' | 'tier' | 'source' | 'version' | 'jurisdiction' | 'indicative' | 'customEdited'>> & Pick<Ruleset, 'name' | 'source' | 'version' | 'jurisdiction' | 'indicative' | 'customEdited'> {
  const pick = <K extends 'maxFSI' | 'groundCoveragePct' | 'frontSetbackM' | 'rearSetbackM' | 'sideSetbackM' | 'osrPct' | 'riserMaxMm' | 'treadMinMm' | 'rampDenominator'>(k: K) => (r[k] ?? TIER1[k]) as Ruleset[K];
  return {
    name: r.name, source: r.source, version: r.version, jurisdiction: r.jurisdiction, indicative: r.indicative, customEdited: r.customEdited,
    maxFSI: pick('maxFSI') as number | null, groundCoveragePct: pick('groundCoveragePct') as number | null,
    frontSetbackM: pick('frontSetbackM') as number | null, rearSetbackM: pick('rearSetbackM') as number | null, sideSetbackM: pick('sideSetbackM') as number | null,
    osrPct: pick('osrPct') as number | null, riserMaxMm: pick('riserMaxMm') as number | null, treadMinMm: pick('treadMinMm') as number | null, rampDenominator: pick('rampDenominator') as number | null,
  };
}
export function withEdits(r: Ruleset, patch: Partial<Ruleset>): Ruleset { return { ...r, ...patch, tier: 3, customEdited: true }; }

export interface ComplianceResult {
  plotAreaM2: number; achievedFSI: number; buildableW: number; buildableD: number;
  groundCoveragePct: number; osrProvidedPct: number;
  fsiStatus: string; coverageStatus: string; osrStatus: string;
}
export function computeCompliance(plotWm: number, plotDm: number, builtUpM2: number, r: Ruleset): ComplianceResult {
  const e = effectiveRuleset(r);
  const plotAreaM2 = Math.max(0, plotWm * plotDm);
  const achievedFSI = plotAreaM2 > 0 ? builtUpM2 / plotAreaM2 : 0;
  const side = e.sideSetbackM ?? 0, front = e.frontSetbackM ?? 0, rear = e.rearSetbackM ?? 0;
  const buildableW = Math.max(0, plotWm - side * 2);
  const buildableD = Math.max(0, plotDm - front - rear);
  const groundCoveragePct = plotAreaM2 > 0 ? (buildableW * buildableD / plotAreaM2) * 100 : 0;
  const osrProvidedPct = 100 - groundCoveragePct;
  const fmt = (v: number | null, unit: string) => v === null ? 'not set' : `${v}${unit}`;
  const fsiStatus = e.maxFSI === null ? 'No max FSI set in ruleset' : achievedFSI <= e.maxFSI ? `PASS (${(e.maxFSI - achievedFSI).toFixed(2)} FSI remaining)` : `FAIL (exceeds by ${(achievedFSI - e.maxFSI).toFixed(2)})`;
  const coverageStatus = e.groundCoveragePct === null ? 'No coverage max set' : groundCoveragePct <= e.groundCoveragePct ? `PASS (within ${fmt(e.groundCoveragePct, '%')})` : `FAIL (max ${fmt(e.groundCoveragePct, '%')})`;
  const osrStatus = e.osrPct === null ? 'No OSR minimum set' : osrProvidedPct >= e.osrPct ? `PASS (≥ ${fmt(e.osrPct, '%')} open)` : `FAIL (needs ≥ ${fmt(e.osrPct, '%')} open)`;
  return { plotAreaM2, achievedFSI, buildableW, buildableD, groundCoveragePct, osrProvidedPct, fsiStatus, coverageStatus, osrStatus };
}
const SUMMARY_KEY = 'arqora:audit-summary';
export interface AuditSummary {
  rulesetName: string; source: string; customEdited: boolean; indicative?: boolean;
  plotAreaM2: number; builtUpM2: number; achievedFSI: number; maxFSI: number | null;
  groundCoveragePct: number; maxCoveragePct: number | null; osrProvidedPct: number; osrRequiredPct: number | null;
  frontSetbackM: number | null; rearSetbackM: number | null; sideSetbackM: number | null;
  stairCheck: string; rampCheck: string; timestamp: string; hash: string;
}
export function saveAuditSummary(s: Omit<AuditSummary, 'hash'> & { hash?: string }) {
  try { localStorage.setItem(SUMMARY_KEY, JSON.stringify(s)); } catch {}
}
export function loadAuditSummary(): AuditSummary | null { try { const r = localStorage.getItem(SUMMARY_KEY); return r ? JSON.parse(r) : null; } catch { return null; } }
export function auditHash(payload: unknown): string {
  const str = JSON.stringify(payload); let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0').slice(-6); // low bits: sensitive to late edits
}
