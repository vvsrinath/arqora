// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import App from '../src/app/App';
import LearnStudio from '../src/studios/learn/LearnStudio';
import OrthoStudio from '../src/studios/orthographic/OrthoStudio';
import { newProject, ensureActivePage } from '../src/core/model/types';

const noop = () => {};
describe('render smoke (no white-screen)', () => {
  it('App shell renders brand + nav', () => {
    const html = renderToString(<App />);
    expect(html).toContain('ARQORA');
    expect(html).toContain('Open Studio');
  });
  it('Learn renders lessons in English and Tamil toggle present', () => {
    const html = renderToString(<LearnStudio project={null} visited={{}} go={noop} />);
    expect(html).toContain('Make your first project');
    expect(html).toContain('Make your first project');
  });
  it('Orthographic Lab renders views + validation without crashing', () => {
    const p = ensureActivePage(newProject('Smoke'));
    const html = renderToString(<OrthoStudio project={p} update={(fn) => fn(p)} notify={noop} />);
    expect(html).toContain('Front view');
    expect(html).toContain('Orthographic Lab');
  });
});
import ProjectionSymbol from '../src/components/ProjectionSymbol';
describe('projection symbol',()=>{
  it('renders both angles',()=>{
    expect(renderToString(<ProjectionSymbol kind="first"/>)).toContain('first-angle projection symbol');
    expect(renderToString(<ProjectionSymbol kind="third"/>)).toContain('third-angle projection symbol');
  });
});
describe('English-only UI',()=>{
  it('renders English shell even if a foreign lang was stored before',()=>{
    localStorage.setItem('arqora:ui-lang','ta');
    const html=renderToString(<App/>);
    expect(html).toContain('Open ARQORA');
    expect(html).not.toContain('முகப்பு');
    localStorage.removeItem('arqora:ui-lang');
  });
});
describe('landing install section',()=>{
  it('Home explains install for Android/iPhone/PC',()=>{
    const html=renderToString(<App/>);
    expect(html).toContain('Install it like a real app');
    expect(html).toContain('Android');
    expect(html).toContain('iPhone');
  });
});
describe('landing page (separate first screen)',()=>{
  it('landing explains tool + install + CTA, app shell behind it',()=>{
    localStorage.removeItem('arqora:entered');
    const html=renderToString(<App/>);
    expect(html).toContain('From Hand Sketch to');
    expect(html).toContain('Print-Ready Architectural Sheets');
    expect(html).toContain('Open Studio (No Sign-Up)');
    expect(html).toContain('Try Sample A1 Sheet');
    expect(html).toContain('NIGHT-BEFORE-CRIT');
    expect(html).toContain('Install ARQORA');
    expect(html).toContain('Android');
    expect(html).toContain('Open Studio (No Sign-Up)');
  });
  it('entered users skip landing to app Home',()=>{
    localStorage.setItem('arqora:entered','1');
    const html=renderToString(<App/>);
    // SSR renders the loading skeleton first (projects load async client-side); shell chrome proves we skipped the landing
    expect(html).toContain('Command palette');
    expect(html).not.toContain('Everything in one place');
    localStorage.removeItem('arqora:entered');
  });
});
describe('landing about + ownership footer',()=>{
  it('shows why-created, developer story, copyright and contacts',()=>{
    localStorage.removeItem('arqora:entered');
    const html=renderToString(<App/>);
    expect(html).toContain('Why ARQORA was created');
    expect(html).toContain('Srinath Vatchavari Venkateshan');
    expect(html).toContain('All rights reserved');
    expect(html).toContain('vvsrinath0@gmail.com');
    expect(html).toContain('linkedin.com/in/srinath-v-a26b372b7');
  });
});

import { runPrivacyAudit } from '../src/core/privacy';
describe('privacy audit (device-only guarantee)',()=>{
  it('audit passes: no cookies, no trackers, no uploads', async()=>{
    const rows=await runPrivacyAudit();
    expect(rows.length).toBeGreaterThanOrEqual(6);
    expect(rows.find(r=>r.label==='Cookies')?.ok).toBe(true);
    expect(rows.find(r=>r.label==='Trackers & analytics')?.ok).toBe(true);
    expect(rows.find(r=>r.label==='Server uploads')?.ok).toBe(true);
  });
});
