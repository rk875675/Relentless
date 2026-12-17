// Shared markers used on every course: map pins, ground shadows, today & finish halos,
// and label styles. Pin symbols are 40x50 with the tip at (20,49).
import { r1 } from './util.mjs';

export const PIN_DEFS = `    <!-- Map pins, tip at (20,49) -->
    <path id="pin-shape" d="M20 47C16.6 40.6 4 31.6 4 18a16 16 0 0 1 32 0c0 13.6-12.6 22.6-16 29z"/>
    <symbol id="pin-today" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#493680"/>
      <use href="#pin-shape" fill="#7059B8"/>
      <path d="M16.2 11.4v13.2L26.6 18z" fill="#ffffff"/>
    </symbol>
    <symbol id="pin-done-today" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#1F1933"/>
      <use href="#pin-shape" fill="#322854" stroke="#9B82D4" stroke-width="1.5"/>
      <path d="M13.4 18.4 18 22.8 26.6 14" fill="none" stroke="#F2F2F7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </symbol>
    <symbol id="pin-done" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#1F1933"/>
      <use href="#pin-shape" fill="#322854" stroke="#7059B8" stroke-width="1.6"/>
      <path d="M13.4 18.4 18 22.8 26.6 14" fill="none" stroke="#F2F2F7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </symbol>
    <symbol id="pin-lock" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#111113"/>
      <use href="#pin-shape" fill="#26262A" stroke="#4A4A52" stroke-width="1.6"/>
      <rect x="14.8" y="17" width="10.4" height="7.8" rx="1.8" fill="none" stroke="#8C8C94" stroke-width="1.8"/>
      <path d="M17.2 17v-2.2a2.8 2.8 0 0 1 5.6 0V17" fill="none" stroke="#8C8C94" stroke-width="1.8" stroke-linecap="round"/>
    </symbol>
    <symbol id="pin-next" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#141416"/>
      <use href="#pin-shape" fill="#272434" stroke="#9B82D4" stroke-width="1.8"/>
      <rect x="14.8" y="17" width="10.4" height="7.8" rx="1.8" fill="none" stroke="#9B82D4" stroke-width="1.8"/>
      <path d="M17.2 17v-2.2a2.8 2.8 0 0 1 5.6 0V17" fill="none" stroke="#9B82D4" stroke-width="1.8" stroke-linecap="round"/>
    </symbol>
    <symbol id="pin-meet" viewBox="0 0 40 50">
      <use href="#pin-shape" y="2.5" fill="#59460F"/>
      <use href="#pin-shape" fill="#2E2716" stroke="#ECCB5B" stroke-width="1.9"/>
      <path d="M15.8 26.5V10.5" fill="none" stroke="#ECCB5B" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M15.8 11h10l-2.7 3.5 2.7 3.5h-10z" fill="#ECCB5B"/>
    </symbol>`;

// Pin + label CSS (.p-pin, .p-past, .pc*, .p-tick).
export const MARKER_CSS = `.p-pin { position: absolute; z-index: 3; filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.65)); }
.p-pin.is-today { filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.65)) drop-shadow(0 0 14px rgba(112, 89, 184, 0.55)); }
.p-pin.is-meet { filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.65)) drop-shadow(0 0 11px rgba(212, 175, 55, 0.45)); }
.p-past { position: absolute; z-index: 3; inset: 0; opacity: 0.68; pointer-events: none; }
.pc { position: absolute; z-index: 3; display: flex; flex-direction: column; gap: 3px; }
.pc-tag { display: flex; align-items: center; gap: 6px; font-size: 10.5px; line-height: 13px; font-weight: 700; letter-spacing: 0.5px; color: #B4B4BC; white-space: nowrap; text-shadow: 0 1px 7px rgba(0, 0, 0, 0.9); }
.pc-tag .dot { width: 6px; height: 6px; }
.pc-tag .hi { color: var(--accent-light); }
.pc-tag .meet { color: #ECCB5B; }
.pc-t { font-size: 14px; line-height: 17px; font-weight: 600; color: #ECECF2; white-space: nowrap; text-shadow: 0 1px 7px rgba(0, 0, 0, 0.92); }
.pc-t.strong { font-weight: 700; color: var(--text); }
.pc-t svg { display: inline-block; width: 11px; height: 11px; margin-left: 4px; vertical-align: 0; }
.pc.fri { opacity: 0.84; }
.pc.fri .pc-tag { font-size: 9.5px; line-height: 12px; }
.pc.fri .pc-t { font-size: 12.5px; line-height: 15.5px; color: #D2D2DA; }
.p-tick { position: absolute; z-index: 2; inset: 0; pointer-events: none; }`;

// Ground contact shadow under a pin tip (scene coords). `extra` adds attributes (e.g. a ring).
export const shadow = (x, y, rx, extra = '') =>
  `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx)}" ry="${r1(rx / 2)}" fill="#111114" fill-opacity="0.88"${extra}/>`;

// Subtle golden landing ring right on the finish line under the meet pin.
export const meetHalo = (x, y, rx = 14) =>
  `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(rx * 1.45)}" ry="${r1(rx * 0.65)}" fill="#D4AF37" fill-opacity="0.16" stroke="#ECCB5B" stroke-opacity="0.6" stroke-width="1"/>${shadow(x, y, rx * 0.65)}`;

// Ring under today's pin (w = pin width in px). done = lesson finished today.
export const todayHalo = (x, y, w, done) => done
  ? `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(w * 0.6)}" ry="${r1(w * 0.3)}" fill="none" stroke="#52525B" stroke-width="1.2"/>${shadow(x, y, w * 0.26)}`
  : `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(w * 0.6)}" ry="${r1(w * 0.3)}" fill="#7059B8" fill-opacity="0.16" stroke="#9B82D4" stroke-opacity="0.7" stroke-width="1.2"/>${shadow(x, y, w * 0.26)}`;

// Ring for tomorrow's pin once today is done.
export const nextRing = ' stroke="#9B82D4" stroke-width="1.2" stroke-opacity="0.6"';
