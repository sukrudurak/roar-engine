/**
 * The front page: starts the live 3D scene when the browser is idle, and runs the small page controls
 * (time of day, the feature tabs, copy button, reveal on scroll). No inline scripts: the site's security
 * policy only runs this site's own files.
 */
import type { LiveStage } from './home-stage';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Navigation: solid once the page has scrolled ----
const nav = $('.nav');
const onScroll = () => nav?.classList.toggle('stuck', scrollY > 12);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---- The live scene ----
const stageBox = $('#stage');
const stageUi = $('#stage-ui');
const live = $('#stage-live');
let stage: LiveStage | undefined;

async function boot() {
  if (!stageBox) return;
  try {
    const { startStage } = await import('./home-stage');
    stage = await startStage(stageBox);
    stageBox.classList.add('on');
    stageUi?.removeAttribute('hidden');
    if (live) live.textContent = `Live · Roar's own renderer · ${stage.renderer === 'webgpu' ? 'WebGPU' : 'WebGL 2'}`;
    // Draw only while the scene is on screen and the tab is in front.
    let seen = true;
    const sync = () => stage?.pause(!seen || document.hidden);
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); }, { threshold: 0.05 }).observe(stageBox);
    document.addEventListener('visibilitychange', sync);
  } catch {
    // No 3D here: the still picture stays, and the page says so honestly.
    if (live) live.textContent = 'A picture from the engine';
  }
}
if ('requestIdleCallback' in window) requestIdleCallback(() => void boot(), { timeout: 1200 });
else setTimeout(() => void boot(), 300);

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-time]')) {
  b.addEventListener('click', () => {
    if (!stage) return;
    for (const o of document.querySelectorAll('[data-time]')) o.setAttribute('aria-pressed', String(o === b));
    void stage.setTime(b.dataset.time as Parameters<LiveStage['setTime']>[0]);
  });
}

// ---- Feature tabs (arrow keys move between them, as tabs should) ----
const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
function show(tab: HTMLButtonElement, focus = false) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(t.getAttribute('aria-controls')!);
    if (panel) panel.hidden = !on;
  }
  if (focus) tab.focus();
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => show(t));
  t.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home') { e.preventDefault(); show(tabs[0], true); }
    else if (e.key === 'End') { e.preventDefault(); show(tabs[tabs.length - 1], true); }
    else if (step) { e.preventDefault(); show(tabs[(i + step + tabs.length) % tabs.length], true); }
  });
});

// ---- Copy the install command ----
const copy = $('#copy');
copy?.addEventListener('click', async () => {
  const label = copy.querySelector('span');
  try {
    await navigator.clipboard.writeText('npm install roar-engine');
    if (label) label.textContent = 'Copied';
  } catch {
    if (label) label.textContent = 'Select and copy';
  }
  setTimeout(() => { if (label) label.textContent = 'Copy'; }, 1800);
});

// ---- Reveal on scroll (content is visible by default; this only adds the entrance) ----
if (!reduce && 'IntersectionObserver' in window) {
  document.documentElement.classList.add('motion');
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of document.querySelectorAll('.reveal')) io.observe(el);
}
