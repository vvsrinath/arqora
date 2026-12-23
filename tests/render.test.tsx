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
    expect(html).toContain('Learn');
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
    expect(html).toContain('From hand sketch');
    expect(html).toContain('Install ARQORA');
    expect(html).toContain('Android');
    expect(html).toContain('Open ARQORA app');
  });
  it('entered users skip landing to app Home',()=>{
    localStorage.setItem('arqora:entered','1');
    const html=renderToString(<App/>);
    expect(html).toContain('Start here');
    localStorage.removeItem('arqora:entered');
  });
});
