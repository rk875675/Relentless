// Renders phones from downward.html to PNG with headless Chrome/Edge, without touching any other file.
// Usage:
//   node preview-downward.mjs <marathon|track|xc> <home|done> [--scale 2] [--crop x,y,w,h] [--out file.png]
//   node preview-downward.mjs --all            renders all 6 to png-downward/{course}-{home|done}.png
//   node preview-downward.mjs --check          layout report (overlaps, clipping, clearance), no PNGs; exits 2 on issues
//   node preview-downward.mjs --measure        also writes parts-down/metrics.json (real label widths used by the build)
// Run `node build-downward.mjs` first. Prints the PNG path(s). Safe to run in parallel.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const scale = Number(opt('--scale') ?? 2);
const tmp = path.join(os.tmpdir(), 'zoe-preview-down');
fs.mkdirSync(tmp, { recursive: true });

const chrome = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome/Edge not found');

const source = fs.readFileSync(path.join(DIR, 'downward.html'), 'utf8');

function run(html, flags, w, h, tag) {
  const htmlFile = path.join(DIR, `.preview-down-${tag}-${process.pid}.html`); // next to the page so relative assets resolve
  const profile = path.join(tmp, `profile-${tag}-${process.pid}`);
  fs.writeFileSync(htmlFile, html);
  try {
    return execFileSync(chrome, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      `--user-data-dir=${profile}`, `--force-device-scale-factor=${scale}`, `--window-size=${w},${h}`,
      '--virtual-time-budget=6000', ...flags, pathToFileURL(htmlFile).href,
    ], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 90000, maxBuffer: 64 * 1024 * 1024 });
  } finally {
    fs.rmSync(htmlFile, { force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

function shot(id, out, crop = [0, 0, 393, 852]) {
  const [cx, cy, cw, ch] = crop;
  const html = source.replace('</head>', `<style>
html, body { margin: 0 !important; padding: 0 !important; width: ${cw}px; height: ${ch}px; overflow: hidden; background: #111112; }
.sheet > header, .sec, .cap { display: none !important; }
.sheet, .deck { margin: 0 !important; padding: 0 !important; display: block !important; max-width: none !important; }
.shot:not([data-id="${id}"]) { display: none !important; }
.shot { position: absolute; left: ${-cx}px; top: ${-cy}px; margin: 0; }
</style>
</head>`);
  run(html, [`--screenshot=${out}`], cw, ch, id);
  return out;
}

// Layout check: runs in the page, reports into <pre id="rep">.
const CHECK = `<script>
(async () => {
  await document.fonts.ready;
  const out = [];
  const rect = (e, o) => { const b = e.getBoundingClientRect(); return [b.left - o.left, b.top - o.top, b.right - o.left, b.bottom - o.top]; };
  const hit = (a, b, m = 0) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
  const r1 = n => Math.round(n * 10) / 10;
  for (const shot of document.querySelectorAll('.shot')) {
    const id = shot.dataset.id, phone = shot.querySelector('.phone'), o = phone.getBoundingClientRect(), dr = shot.querySelector('.dr'), od = dr.getBoundingClientRect();
    const issues = [];
    const labels = [...shot.querySelectorAll('.lb')].map(e => ({ n: 'label:' + e.querySelector('.lb-t').textContent.replace(/\\s+/g, ' ').slice(0, 22), r: rect(e, o) }));
    const pins = [...shot.querySelectorAll('.pn')].map((e, i) => { const r = rect(e, o), g = e.classList.contains('pn-today') || e.classList.contains('pn-todayDone') ? 9 : 3; return { n: 'pin:' + e.className.replace('pn pn-', ''), r: [r[0] - g, r[1] - g, r[2] + g, r[3] + g] }; });
    const props = [...shot.querySelectorAll('.sc')].map(e => ({ n: 'prop:' + e.dataset.n, r: rect(e, o) }));
    const card = rect(shot.querySelector('.card'), o);
    const solid = [...labels, ...pins];
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) if (hit(solid[i].r, solid[j].r, 2)) issues.push('overlap ' + solid[i].n + ' x ' + solid[j].n);
    for (const s of solid) for (const p of props) if (hit(s.r, p.r, 2)) issues.push('overlap ' + s.n + ' x ' + p.n);
    for (const s of solid) { if (s.r[3] > card[1] - 4) issues.push('under card ' + s.n); if (s.r[0] < 12 || s.r[2] > 381) issues.push('edge ' + s.n + ' ' + r1(s.r[0]) + '..' + r1(s.r[2])); if (s.r[1] < dr.getBoundingClientRect().top - o.top + 2) issues.push('top ' + s.n); }
    // labels against the course itself (any element tagged data-road)
    const svg = dr.querySelector('svg');
    for (const l of labels) {
      for (const road of svg.querySelectorAll('[data-road]')) {
        let bad = 0;
        for (let x = l.r[0]; x <= l.r[2]; x += 4) for (let y = l.r[1]; y <= l.r[3]; y += 4) {
          const p = new DOMPoint(x - (od.left - o.left), y - (od.top - o.top));
          if (road.hasAttribute('fill-road') ? road.isPointInFill(p) : road.isPointInStroke(p)) bad++;
        }
        if (bad) issues.push('on course ' + l.n + ' (' + bad + ' samples)');
      }
    }
    // header
    const wm = rect(shot.querySelector('.wordmark'), o), pl = [...shot.querySelectorAll('.pills > *')].map(e => rect(e, o));
    if (wm[2] > pl[0][0] - 6) issues.push('header: wordmark ' + r1(wm[2]) + ' meets pills ' + r1(pl[0][0]));
    if (pl[pl.length - 1][2] > 393 - 14) issues.push('header: pills reach ' + r1(pl[pl.length - 1][2]));
    const wk = shot.querySelector('.week'); if (wk.scrollWidth > wk.clientWidth + 1) issues.push('week overflow');
    for (const e of shot.querySelectorAll('.card *')) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') issues.push('card clip ' + e.className);
    out.push({ id, cardTop: r1(card[1] - (od.top - o.top)), labels: labels.map(l => [l.n, l.r.map(r1)]), widths: [...shot.querySelectorAll('.lb')].map(e => [e.dataset.k, e.getBoundingClientRect().width]), issues });
  }
  const pre = document.createElement('pre'); pre.id = 'rep'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
})();
</script></body>`;

if (args.includes('--check') || args.includes('--measure')) {
  const dom = run(source.replace('</body>', CHECK), ['--dump-dom'], 1259, 2200, 'check').toString('utf8');
  const m = dom.match(/<pre id="rep">([\s\S]*?)<\/pre>/);
  if (!m) { console.error('check did not run'); process.exit(1); }
  const rep = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  let bad = 0;
  if (args.includes('--measure')) {
    const m = {};
    for (const r of rep) for (const [k, w] of r.widths) m[k] = Math.max(m[k] ?? 0, Math.round(w * 10) / 10);
    fs.writeFileSync(path.join(DIR, 'parts-down', 'metrics.json'), JSON.stringify(m, null, 1));
    console.log(`label widths measured: ${Object.keys(m).length} -> parts-down/metrics.json (rebuild to use them)`);
  }
  for (const r of rep) { console.log(`${r.id}  card top at road y=${r.cardTop}  ${r.issues.length ? '' : 'OK'}`); r.issues.forEach(i => { bad++; console.log('   - ' + i); }); }
  if (args.includes('--labels')) for (const r of rep) console.log(r.id, JSON.stringify(r.labels));
  process.exit(bad ? 2 : 0);
} else if (args.includes('--page')) {
  // whole deck page (header, captions and all six phones), e.g. --page --out page.png --scale 1
  const out = path.resolve(opt('--out') ?? path.join(tmp, 'page.png'));
  run(source, [`--screenshot=${out}`], 1340, Number(opt('--height') ?? 2100), 'page');
  console.log(out);
} else if (args.includes('--all')) {
  const outDir = path.join(DIR, 'png-downward');
  fs.mkdirSync(outDir, { recursive: true });
  for (const c of ['marathon', 'track', 'xc']) for (const s of ['home', 'done']) console.log(shot(`${c}-${s}`, path.join(outDir, `${c}-${s}.png`)));
} else {
  const [course, state = 'home'] = args;
  if (!['marathon', 'track', 'xc'].includes(course) || !['home', 'done'].includes(state)) {
    console.error('usage: node preview-downward.mjs <marathon|track|xc> <home|done> [--scale 2] [--crop x,y,w,h] [--out file.png]  |  --all  |  --check');
    process.exit(1);
  }
  const crop = opt('--crop')?.split(',').map(Number);
  const out = path.resolve(opt('--out') ?? path.join(tmp, `${course}-${state}${crop ? '-crop' : ''}.png`));
  console.log(shot(`${course}-${state}`, out, crop));
}
