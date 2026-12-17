// Pins, labels and shared CSS for the downward road mockups.
// Pins are the app's own discs (RoadPath.tsx): done check, today play, locked, gold meet flag.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { f } from './geom.mjs';

export const STOP_Y = { past: 30, today: 106, tom: 182, fri: 294, meet: 362 };
export const PIN_R = { past: 14, today: 22, tom: 14, fri: 14, meet: 15 };

const ICON = {
  check: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M3.2 8.2 6.5 11.5 13 4.6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  checkBig: '<svg viewBox="0 0 16 16" width="22" height="22"><path d="M3.2 8.2 6.5 11.5 13 4.6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 12 12" width="18" height="18" style="margin-left:3px"><path d="M2.5 1.5v9l8-4.5z" fill="#fff"/></svg>',
  lock: c => `<svg viewBox="0 0 16 16" width="12" height="12"><rect x="3" y="7" width="10" height="7" rx="1.8" fill="none" stroke="${c}" stroke-width="1.7"/><path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="${c}" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  flag: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M7 21V4" fill="none" stroke="#D4AF37" stroke-width="2" stroke-linecap="round"/><path d="M7 5h10l-2.5 3.5L17 12H7z" fill="#D4AF37"/></svg>',
};

export function pin(kind, x, y) {
  const inner = {
    done: ICON.check, today: ICON.play, todayDone: ICON.checkBig,
    lock: ICON.lock('#8C8C94'), next: ICON.lock('#9B82D4'), meet: ICON.flag,
  }[kind];
  return `<div class="pn pn-${kind}" style="left:${f(x)}px;top:${f(y)}px">${inner}</div>`;
}

// Label widths: measured in Chrome (node preview-downward.mjs --measure writes metrics.json);
// a rough estimate is used until then.
const METRICS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'metrics.json');
const metrics = fs.existsSync(METRICS_FILE) ? JSON.parse(fs.readFileSync(METRICS_FILE, 'utf8')) : {};
const est = (s, size, k, ls = 0) => s.length * (size * k + ls);
export const labelKey = l => [l.tag, l.days || '', l.title.join('/')].join('|');
export function labelSize(l) {
  const lh = 17, th = 13, h = th + 3 + lh * l.title.length;
  if (metrics[labelKey(l)]) return { w: Math.ceil(metrics[labelKey(l)]), h };
  const tagW = est(l.tag, 10.5, 0.62, 0.5) + (l.dot ? 12 : 0) + (l.days ? 8 + est(l.days, 10.5, 0.62, 0.5) : 0);
  const titleW = Math.max(...l.title.map(t => est(t, 14, l.strong ? 0.585 : 0.52)));
  return { w: Math.ceil(Math.max(tagW, titleW)) + 4, h };
}

export const labelHtml = (l, r) => {
  const t = l.title.join('<br>');
  const pos = l.side === 'R' ? `left:${f(r.x)}px` : `right:${f(393 - r.x)}px`;
  return `<div class="lb${l.side === 'L' ? ' is-l' : ''}${l.cls ? ' ' + l.cls : ''}" data-k="${labelKey(l)}" style="${pos};top:${f(r.top)}px">
        <span class="lb-tag">${l.dot ? `<i class="dot" style="background:${l.dot}"></i>` : ''}<span${l.tagCls ? ` class="${l.tagCls}"` : ''}>${l.tag}</span>${l.days ? `<span class="hi">${l.days}</span>` : ''}</span>
        <span class="lb-t${l.strong ? ' strong' : ''}">${t}</span>
      </div>`;
};

// Place pins and labels for one course. `band` = how far the course reaches either side of the
// curve (px); labels sit on the requested side, clear of the course on every row they cover.
export function layout(curve, band, labels, gap = 10) {
  const out = {};
  for (const key of Object.keys(STOP_Y)) {
    const y = STOP_Y[key], x = curve.x(y), r = PIN_R[key], l = labels[key];
    const { w, h } = labelSize(l);
    const top = y - h / 2;
    let edge;
    if (l.side === 'R') {
      edge = x + r + gap;
      for (let yy = top - 2; yy <= top + h + 2; yy += 2) edge = Math.max(edge, curve.x(yy) + band.right * Math.hypot(1, curve.m(yy)) + gap);
      out[key] = { x, y, r, l, rect: { x: edge, top, w, h }, box: [edge, top, edge + w, top + h] };
    } else {
      edge = x - r - gap;
      for (let yy = top - 2; yy <= top + h + 2; yy += 2) edge = Math.min(edge, curve.x(yy) - band.left * Math.hypot(1, curve.m(yy)) - gap);
      out[key] = { x, y, r, l, rect: { x: edge, top, w, h }, box: [edge - w, top, edge, top + h] };
    }
  }
  return out;
}

export function registerZones(zones, stops) {
  for (const [k, s] of Object.entries(stops)) {
    zones.add(...s.box, 5, 'label-' + k);
    zones.addCircle(s.x, s.y, s.r + 9, 3, 'pin-' + k);
  }
}

export function overlay(stops, done) {
  const o = [];
  const kinds = { past: 'done', today: done ? 'todayDone' : 'today', tom: done ? 'next' : 'lock', fri: 'lock', meet: 'meet' };
  for (const k of ['past', 'today', 'tom', 'fri', 'meet']) {
    const s = stops[k];
    o.push(labelHtml(s.l, s.rect));
    o.push(pin(kinds[k], s.x, s.y));
  }
  return o.join('\n      ');
}

export const MARKER_CSS = `
.dr { position: absolute; z-index: 2; left: 0; top: 178px; width: 393px; height: 584px; overflow: hidden; }
.dr > svg { position: absolute; left: 0; top: 0; }
.pn { position: absolute; z-index: 3; display: flex; align-items: center; justify-content: center; border-radius: 50%; transform: translate(-50%, -50%); width: 28px; height: 28px; box-shadow: 0 0 0 3px #17181A; }
.pn svg { display: block; flex: none; }
.pn-done { background: #5D4B97; }
.pn-today, .pn-todayDone { width: 44px; height: 44px; background: #7059B8; }
.pn-today::before, .pn-todayDone::before { content: ""; position: absolute; inset: -8px; border-radius: 50%; border: 1.5px solid rgba(155, 130, 212, 0.55); }
.pn-todayDone::before { border-color: rgba(155, 130, 212, 0.4); }
.pn-lock { background: #252526; border: 1px solid #4A4A52; }
.pn-next { background: #252526; border: 1.5px solid #9B82D4; }
.pn-meet { width: 30px; height: 30px; background: #1A1A1B; border: 1.5px solid #D4AF37; }
.lb { position: absolute; z-index: 3; display: flex; flex-direction: column; gap: 3px; white-space: nowrap; }
.lb.is-l { align-items: flex-end; text-align: right; }
.lb-tag { display: flex; align-items: center; gap: 6px; font-size: 10.5px; line-height: 13px; font-weight: 700; letter-spacing: 0.5px; color: #9a9a9a; }
.lb-tag .dot { width: 6px; height: 6px; }
.lb-tag .hi { color: #9B82D4; margin-left: 2px; }
.lb-tag .now { color: #9B82D4; }
.lb-tag .gd { color: #D4AF37; }
.lb-t { font-size: 14px; line-height: 17px; font-weight: 600; color: #F2F2F7; }
.lb-t.strong { font-weight: 700; }
.lb.past { opacity: 0.6; }
`;
