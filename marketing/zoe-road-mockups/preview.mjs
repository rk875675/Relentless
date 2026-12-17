// Renders ONE phone to a PNG with headless Chrome, without touching index.html.
// Usage: node preview.mjs <marathon|track|xc> <home|done> [--scale 2] [--crop x,y,w,h] [--out file.png]
//   --crop uses phone coordinates (393 x 852; the course scene starts at y=188).
// Prints the PNG path. Safe to run in parallel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderPhone, CSS, DEFS } from './build-road.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const sport = args[0], state = args[1] ?? 'home';
const idx = { marathon: 0, track: 1, xc: 2 }[sport];
if (idx === undefined || !['home', 'done'].includes(state)) {
  console.error('usage: node preview.mjs <marathon|track|xc> <home|done> [--scale 2] [--crop x,y,w,h] [--out file.png]');
  process.exit(1);
}
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const scale = Number(opt('--scale') ?? 2);
const [cx, cy, cw, ch] = (opt('--crop') ?? '0,0,393,852').split(',').map(Number);

let html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const swap = (src, a, b, repl) => {
  const i = src.indexOf(a), j = src.indexOf(b, i);
  if (i < 0 || j < 0) throw new Error('marker not found: ' + a);
  return src.slice(0, i) + repl + src.slice(j + b.length);
};
html = swap(html, '    <!-- gen:defs -->', '<!-- /gen:defs -->\n', DEFS);
html = swap(html, '/* gen:home-css */', '/* /gen:home-css */', CSS);
html = swap(html, '  <!-- gen:deck -->', '<!-- /gen:deck -->', renderPhone(idx, state));
// Only the phone, cropped.
html = html.replace('</head>', `<style>
html, body { margin: 0 !important; padding: 0 !important; width: ${cw}px; height: ${ch}px; overflow: hidden; background: #111112; }
.sheet > header, .sec, .cap, .deck > :not(.shot) { display: none !important; }
.sheet, .deck { margin: 0 !important; padding: 0 !important; display: block !important; max-width: none !important; }
.shot { position: absolute; left: ${-cx}px; top: ${-cy}px; margin: 0; }
.shot ~ .shot { display: none; }
</style>
</head>`);

const tmp = path.join(os.tmpdir(), 'zoe-preview');
fs.mkdirSync(tmp, { recursive: true });
const tag = `${sport}-${state}${opt('--crop') ? '-crop' : ''}-${process.pid}`;
const htmlFile = path.join(DIR, `.preview-${tag}.html`); // next to index.html so ../app-store-v2 assets resolve
fs.writeFileSync(htmlFile, html);
const out = path.resolve(opt('--out') ?? path.join(tmp, `${sport}-${state}${opt('--crop') ? '-crop' : ''}.png`));

const chromes = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
const chrome = chromes.find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome/Edge not found');
try {
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    `--user-data-dir=${path.join(tmp, 'profile-' + process.pid)}`,
    `--force-device-scale-factor=${scale}`,
    `--window-size=${cw},${ch}`,
    '--virtual-time-budget=4000',
    `--screenshot=${out}`,
    pathToFileURL(htmlFile).href,
  ], { stdio: 'ignore', timeout: 60000 });
} finally {
  fs.rmSync(htmlFile, { force: true });
  fs.rmSync(path.join(tmp, 'profile-' + process.pid), { recursive: true, force: true });
}
console.log(out);
