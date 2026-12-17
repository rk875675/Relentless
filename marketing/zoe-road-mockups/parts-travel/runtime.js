/* Zoe Road · travel prototype runtime. Data comes from window.TV (see build-travel.mjs).
   Motion model: one continuous "focus" position f (in days). Every world object has a day-space coordinate u;
   its screen position is Y(u - f) along the road centreline. Pins/labels/ring are HTML elements moved with
   transforms only; dashes, props, finish band and the finish clip are SVG attributes updated per frame. */
(function () {
  'use strict';
  if (/[?&]test=/.test(location.search)) window.requestAnimationFrame = cb => setTimeout(() => cb(performance.now()), 16);   // headless dump-dom produces no frames
  const TV = window.TV, DAYS = TV.DAYS, N = DAYS.length, TODAY = TV.TODAY, MEET = TV.MEET;
  const $ = s => document.querySelector(s);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = v => Math.round(v * 10) / 10;

  /* ---------------- road model (same numbers as build-road.mjs) ---------------- */
  const W = 112, F = 0.5, H = 574, YH = -90;
  const knots = [[700, 272, 0], [318, 200, 0.42], [204, 134, 0], [112, 262, 0], [38, 158, 0], [-40, 250, 0]];
  const sc = y => (y - YH) / (H - YH);
  function xAt(y) {
    for (let i = 0; i < knots.length - 1; i++) {
      const [y0, x0, m0] = knots[i], [y1, x1, m1] = knots[i + 1];
      if (y <= y0 && y >= y1) {
        const t = (y0 - y) / (y0 - y1), dy = y1 - y0, t2 = t * t, t3 = t2 * t;
        return (2 * t3 - 3 * t2 + 1) * x0 + (t3 - 2 * t2 + t) * dy * m0 + (-2 * t3 + 3 * t2) * x1 + (t3 - t2) * dy * m1;
      }
    }
    return y > 700 ? 272 : 250;
  }
  const slope = y => (xAt(y + 0.01) - xAt(y - 0.01)) / 0.02;
  function offset(y, k) {
    const m = slope(y);
    let nx = 1 / F, ny = -m;
    const len = Math.hypot(nx, ny); nx /= len; ny /= len;
    const s = W * sc(y) * k;
    return [xAt(y) + nx * s, y + ny * s * F];
  }

  /* ---------------- monotone cubic (PCHIP) for the day-space -> road mapping ---------------- */
  function pchip(xs, ys) {
    const n = xs.length, h = [], d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
    }
    return q => {
      if (q <= xs[0]) return ys[0] + m[0] * (q - xs[0]);
      if (q >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (q - xs[n - 1]);
      let i = 0; while (q > xs[i + 1]) i++;
      const t = (q - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
    };
  }
  // q = days ahead of the focus. Anchors 86/162/238/308 are Variant A's stop positions; the rest follow perspective.
  const QS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
  const Y = pchip(QS, [29, 30, 33, 38, 52, 86, 162, 238, 308, 378, 448, 518, 588]);
  const WQ = pchip(QS, [0.1, 0.14, 0.2, 0.3, 0.45, 0.65, 1, 1.035, 1.09, 1.15, 1.2, 1.25, 1.3]);   // pin width / today's pin width
  const Yinv = y => { let a = -6, b = 6; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (Y(m) < y) a = m; else b = m; } return (a + b) / 2; };

  /* ---------------- road edge table: for each scene row, the road's left-most / right-most x (k = +-1.04) ---------------- */
  const ROWS = 640, LO = new Float32Array(ROWS).fill(Infinity), HI = new Float32Array(ROWS).fill(-Infinity);
  for (let y = 20; y < 620; y += 0.5) for (const s of [-1.04, 1.04]) {
    const [x, yy] = offset(y, s), r = Math.round(yy);
    if (r >= 0 && r < ROWS) { if (x < LO[r]) LO[r] = x; if (x > HI[r]) HI[r] = x; }
  }
  for (let pass = 0; pass < 2; pass++) for (let r = 1; r < ROWS - 1; r++) {
    if (!isFinite(LO[r])) { LO[r] = Math.min(LO[r - 1], LO[r + 1]); HI[r] = Math.max(HI[r - 1], HI[r + 1]); }
  }
  const spanRows = (t, b) => {
    let lo = Infinity, hi = -Infinity;
    for (let r = clamp(Math.round(t), 0, ROWS - 1), e = clamp(Math.round(b), 0, ROWS - 1); r <= e; r += 3) { if (LO[r] < lo) lo = LO[r]; if (HI[r] > hi) hi = HI[r]; }
    return [lo, hi];
  };

  /* ---------------- DOM ---------------- */
  const phone = $('#phone'), stopsEl = $('#stops'), dashG = $('#dashG'), dashP = $('#dashP');
  const finG = $('#finG'), finC = $('#finC'), clipPoly = $('#finClip'), propsG = $('#propsG');
  const ring = $('#ring'), chipMeet = $('#chipMeet'), chipBack = $('#chipBack'), weekEl = $('#week'), cardHost = $('#cardHost');
  const CHECK = '<svg class="ic" viewBox="0 0 16 16"><use href="#i-check"/></svg>';
  const FOCUS_Y = Y(0), FOCUS_X = xAt(FOCUS_Y);

  const wrapTitle = t => {
    if (t.length <= 15) return t;
    const sp = []; for (let i = 0; i < t.length; i++) if (t[i] === ' ') sp.push(i);
    let best = sp[0]; for (const i of sp) if (Math.abs(i - t.length / 2) < Math.abs(best - t.length / 2)) best = i;
    return t.slice(0, best) + '<br>' + t.slice(best + 1);
  };
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function tagOf(d) {
    if (d.i === MEET) return '<span class="meet">RACE · JAN 31</span><span class="hi">' + TV.MEET_DAYS + 'd</span>';
    if (d.i < TODAY) return '<i class="dot blue"></i>' + d.subject + ' · ' + d.min + ' min';
    if (d.i === TODAY) return '<span class="hi">TODAY · ' + d.min + ' MIN</span>';
    if (d.i === TODAY + 1) return '<span class="hi">TOMORROW · ' + d.min + ' MIN</span>';
    return (d.i - TODAY <= 6 ? d.dow.toUpperCase() : d.date.toUpperCase()) + ' · ' + d.min + ' MIN';
  }

  /* ---------------- stops (pins + labels) ---------------- */
  const stops = DAYS.map(d => {
    const kind = d.i === MEET ? 'pin-meet' : d.i < TODAY ? 'pin-done-bk' : d.i === TODAY ? 'pin-today' : 'pin-lock';
    const el = document.createElement('div');
    el.className = 'stop';
    el.dataset.i = d.i;
    el.innerHTML = '<i class="gs"></i><svg class="p-pin' + (kind === 'pin-today' ? ' is-today' : kind === 'pin-meet' ? ' is-meet' : '') + '" width="52" height="65" aria-hidden="true"><use href="#' + kind + '"/></svg>';
    const lab = document.createElement('div');
    lab.className = 'lab' + (d.i < TODAY ? ' past' : '');
    lab.dataset.i = d.i;
    const title = d.i === MEET ? 'Riverfront Marathon' : wrapTitle(esc(d.title));
    lab.innerHTML = '<i class="tk"></i><div class="pc"><span class="pc-tag">' + tagOf(d) + '</span><span class="pc-t' + (d.i === MEET ? ' strong' : '') + '">' + title + (d.i < TODAY ? CHECK : '') + '</span></div>';
    stopsEl.appendChild(el); stopsEl.appendChild(lab);
    return { d, el, lab, on: false, side: d.i % 2 ? 'L' : 'R', alpha: 0, flip: false, w: 0, h: 0, pe: 1 };
  });
  // label boxes are measured once (unscaled)
  stops.forEach(s => { s.lab.style.display = 'block'; const r = s.lab.querySelector('.pc').getBoundingClientRect(); s.w = r.width / (phone.getBoundingClientRect().width / 393 || 1); s.h = r.height / (phone.getBoundingClientRect().width / 393 || 1); s.lab.style.display = 'none'; });

  /* ---------------- props pool (trees, lamp, sign, station, bollards, water glints) ---------------- */
  const TWIN = 5.4;
  const props = [];
  function solveRef(x, y, k0) {          // find (road y, lateral k) whose projected point is (x, y)
    let ys = y, k = k0;
    for (let it = 0; it < 24; it++) { const [px, py] = offset(ys, k); k += (x - px) / (0.97 * W * sc(ys)); ys += (y - py) * 0.6; }
    return [ys, k];
  }
  TV.PROPS.forEach(p => {
    let ys, k;
    if (p.abs) [ys, k] = solveRef(p.abs[0], p.abs[1], p.k0 ?? -1.5); else { ys = p.y; k = p.k; }
    const u0 = TODAY + Yinv(ys);
    const slots = Math.ceil(2 * TWIN / p.period) + 1;
    for (let j = 0; j < slots; j++) {
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.innerHTML = p.svg; g.setAttribute('visibility', 'hidden');
      propsG.appendChild(g);
      props.push({ p, g, j, slots, u0, ys, k, ysc: sc(ys), num: p.sign ? g.querySelector('.num') : null, n: null, vis: false });
    }
  });
  const jit = (n, a) => { const x = Math.sin(n * 12.9898 + a * 78.233) * 43758.5453; return x - Math.floor(x); };
  function updateProps(f) {
    for (const o of props) {
      const p = o.p, T = p.period;
      const nlo = Math.ceil((f - TWIN - o.u0 - (p.shift || 0)) / T);
      const n = nlo + ((((o.j - nlo) % o.slots) + o.slots) % o.slots);
      let u = o.u0 + n * T + (p.shift || 0);
      let k = o.k;
      if (p.glint) { u += (jit(o.j, 1) - 0.5) * T * 0.9; k = 1.75 + jit(o.j, 2) * 2.6; }
      const q = u - f;
      let show = q > -TWIN && q < TWIN;
      if (show && p.road && u > MEET + 0.25) show = false;
      if (show && p.sign) { const nLast = Math.floor((MEET - o.u0) / T), num = 26 - (nLast - n); if (num < 1) show = false; else if (o.n !== n) { o.num.textContent = num; o.n = n; } }
      if (!show) { if (o.vis) { o.g.setAttribute('visibility', 'hidden'); o.vis = false; } continue; }
      const ys = Y(q);
      const [px, py] = offset(ys, k);
      const s = sc(ys);
      const fade = clamp((ys - 46) / 26, 0, 1);
      if (px < -70 || px > 465 || fade <= 0) { if (o.vis) { o.g.setAttribute('visibility', 'hidden'); o.vis = false; } continue; }
      if (!o.vis) { o.g.setAttribute('visibility', 'visible'); o.vis = true; }
      if (p.glint) {
        const w = (4 + jit(o.j, 3) * 10) * s * 1.6, h = Math.max(0.8, 1.1 * s);
        o.g.setAttribute('transform', 'translate(' + r1(px) + ' ' + r1(py) + ') scale(' + r1(w) + ' ' + r1(h) + ')');
      } else {
        const z = p.abs ? s / o.ysc : s;
        o.g.setAttribute('transform', 'translate(' + r1(px) + ' ' + r1(py) + ') scale(' + Math.round(z * 1000) / 1000 + ')');
      }
      o.g.setAttribute('opacity', fade < 1 ? fade.toFixed(2) : '1');
    }
  }

  /* ---------------- dashes ---------------- */
  const DU = 0.4, DL = 0.2, HALF = 0.035;
  function updateDashes(f) {
    let g = '', pur = '';
    const j0 = Math.floor((f - 5.2) / DU), j1 = Math.ceil((f + 5.4) / DU);
    for (let j = j0; j <= j1; j++) {
      const ua = j * DU, qa = ua - f, qb = qa + DL;
      const ya = Y(qa), yb = Y(qb);
      if (ya < 48 || yb > 600 || ua > MEET + 0.35) continue;
      const L = [], R = [];
      for (let s = 0; s <= 3; s++) { const y = Y(qa + DL * s / 3); L.push(offset(y, -HALF)); R.push(offset(y, HALF)); }
      let d = 'M';
      for (const p of L) d += p[0].toFixed(1) + ' ' + p[1].toFixed(1) + 'L';
      for (let s = R.length - 1; s >= 0; s--) d += R[s][0].toFixed(1) + ' ' + R[s][1].toFixed(1) + (s ? 'L' : 'Z');
      if (ua + DL / 2 < TODAY) pur += d; else g += d;
    }
    dashG.setAttribute('d', g); dashP.setAttribute('d', pur);
  }

  /* ---------------- finish band + clip ---------------- */
  let finShown = false;
  const FULL = '-60,-60 460,-60 460,700 -60,700';
  function updateFinish(f) {
    const qm = MEET - f;
    if (qm > 5.6) { if (finShown) { finG.setAttribute('visibility', 'hidden'); clipPoly.setAttribute('points', FULL); finShown = false; } return; }
    finShown = true;
    const yM = Y(qm), yC = yM + 17, depth = 15, K = 0.9;
    const c0 = offset(yC + 1, 0), c1 = offset(yC - 1, 0);
    let tx = c1[0] - c0[0], ty = c1[1] - c0[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const e = k => offset(yC, k), add = (p, s) => [p[0] + tx * s, p[1] + ty * s];
    const span = (s0, s1) => 'M' + [add(e(-K), s0), add(e(K), s0), add(e(K), s1), add(e(-K), s1)].map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
    finC.setAttribute('d', span(0, depth)); $('#finCream').setAttribute('d', span(depth * 0.28, depth * 0.72));
    finG.setAttribute('visibility', 'visible');
    const A = e(-1.9), B = e(1.9), m = (B[1] - A[1]) / (B[0] - A[0]);
    const yl = A[1] + m * (-60 - A[0]), yr = A[1] + m * (460 - A[0]);
    clipPoly.setAttribute('points', '-60,-60 460,-60 460,' + yr.toFixed(1) + ' -60,' + yl.toFixed(1));
  }

  /* ---------------- stops ---------------- */
  function updateStops(f) {
    for (const S of stops) {
      const i = S.d.i, q = i - f;
      if (q < -5.6 || q > 5.5) { if (S.on) { S.el.style.display = S.lab.style.display = 'none'; S.on = false; } continue; }
      if (!S.on) { S.el.style.display = S.lab.style.display = 'block'; S.on = true; }
      const y = Y(q), x = xAt(y), wq = WQ(q), s = (40 * wq) / 52;
      const pe = q >= -1 ? 1 : Math.max(0, 1 - (-1 - q) / 3.4);
      S.el.style.transform = 'translate(' + r1(x - 26) + 'px,' + r1(y - 63.7) + 'px) scale(' + s.toFixed(3) + ')';
      if (pe !== S.pe) { S.el.style.opacity = pe.toFixed(2); S.pe = pe; }
      S.el.style.pointerEvents = pe > 0.3 && q < 4.2 ? 'auto' : 'none';

      // label: beside the road, flips sides (with a quick fade) when the road swings under it
      const ls = s * 0.98 + 0.02;                    // label scale ~ pin scale
      const wpx = S.w * ls, hpx = S.h * ls;
      const top = y - 30 * ls;
      const [lo, hi] = spanRows(top, top + hpx);
      const fitL = lo - 10 >= wpx, fitR = 387 - (hi + 4) >= wpx;
      const want = (S.side === 'L' ? fitL : fitR) ? S.side : (S.side === 'L' ? (fitR ? 'R' : S.side) : (fitL ? 'L' : S.side));
      const near = Math.abs(q) < 0.5;                              // the card carries the focused day
      let target = near ? 0 : q < -1.4 ? clamp((q + 2.6) / 1.2, 0, 1) : 1;
      if (q > 2.2) target = clamp((2.9 - q) / 0.7, 0, 1);   // labels would run under the card
      if (want !== S.side) { S.flip = want; target = 0; }
      S.alpha += (target - S.alpha) * 0.3;
      if (Math.abs(target - S.alpha) < 0.01) S.alpha = target;
      if (S.flip && S.alpha < 0.03) { S.side = S.flip; S.flip = false; }
      S.target = target;
      const left = S.side === 'L';
      const edge = left ? lo - 4 : hi + 4;
      const pinHalf = 26 * s;
      const gap = Math.abs(edge - x) - pinHalf;
      const tx = left ? edge - S.w : edge;
      S.lab.style.transform = 'translate(' + r1(tx) + 'px,' + r1(top) + 'px) scale(' + ls.toFixed(3) + ')';
      S.lab.style.transformOrigin = left ? '100% 0' : '0 0';
      if (S.lastSide !== S.side) { S.lab.classList.toggle('L', left); S.lastSide = S.side; }
      S.lab.style.opacity = (S.alpha * pe).toFixed(2);
      S.lab.style.pointerEvents = S.alpha > 0.5 ? 'auto' : 'none';
      const tk = S.lab.firstChild, tlen = Math.max(0, (gap - 8) / ls);
      tk.style.transform = 'scaleX(' + (tlen / 100).toFixed(3) + ')';
      tk.style.opacity = tlen > 14 ? 1 : 0;
    }
  }

  /* ---------------- chips ---------------- */
  chipMeet.style.transform = 'translate(-50%,-50%)';   // straddles the top edge of the docked card
  let lastChip = -1, lastBack = -1;
  function updateChips(f) {
    const a = clamp((MEET - f - 3.7) / 0.7, 0, 1);
    if (a.toFixed(2) !== lastChip) { chipMeet.style.opacity = a.toFixed(2); chipMeet.style.pointerEvents = a > 0.5 ? 'auto' : 'none'; lastChip = a.toFixed(2); }
    const b = Math.abs(f - TODAY) > 0.45 ? 1 : 0;
    if (b !== lastBack) { chipBack.classList.toggle('on', !!b); chipBack.querySelector('b').textContent = f > TODAY ? '↑' : '↓'; lastBack = b; }
    else if (b) chipBack.querySelector('b').textContent = f > TODAY ? '↑' : '↓';
  }

  /* ---------------- card + week (discrete: only when the focused day changes) ---------------- */
  const PLAY = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor"/></svg>';
  const LOCK = '<svg class="ic" viewBox="0 0 24 24" width="14" height="14" style="color:#8C8C94"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  function cardFor(i) {
    const d = DAYS[i];
    if (i === TODAY) return '<article class="card p-card"><div class="krow"><span>TODAY · DAY ' + (i + 1) + '</span><span class="meta-r">' + d.min + ' min</span></div><h3>' + esc(d.title) + '</h3><div class="c-details"><span class="c-unlock"><i class="dot cream"></i>' + d.subject + '</span><span class="c-prog">' + d.dow + ', ' + d.date + '</span></div><div class="btn">' + PLAY + 'Start lesson</div></article>';
    if (i < TODAY) return '<article class="card is-done p-card"><div class="done-banner"><div class="done-badge"><span class="done-check" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2.6 8.4 6.2 12 13.4 4.6" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>Done · ' + d.dow + ', ' + d.date + '</span></div><span class="done-day">Day ' + (i + 1) + '</span></div><div class="done-summary"><i class="done-bar" aria-hidden="true"></i><div><div class="done-ltitle">Lesson ' + (i + 1) + ' · ' + d.subject + '</div><div class="done-quote">' + esc(d.title) + '</div></div></div><div class="btn secondary">' + PLAY + 'Review lesson</div></article>';
    const race = i === MEET;
    return '<article class="card p-card is-locked"><div class="krow"' + (race ? ' style="color:#ECCB5B"' : '') + '><span>' + d.dow.toUpperCase() + ', ' + d.date.toUpperCase() + ' · ' + (race ? 'RACE DAY' : 'DAY ' + (i + 1)) + '</span><span class="meta-r">' + d.min + ' min</span></div><h3>' + esc(d.title) + '</h3><div class="c-details"><span class="c-unlock">' + LOCK + '<span class="lk">[Unlocks on ' + d.dow + ', ' + d.date + ']</span></span><span class="c-prog">' + (race ? 'Riverfront Marathon' : d.subject) + '</span></div><div class="btn locked">Locked</div></article>';
  }
  const DOWS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  let focusI = -1, weekI = -1;
  function buildWeek(w) {
    let h = '';
    for (let c = 0; c < 7; c++) {
      const i = w * 7 + c, d = DAYS[i];
      h += '<div class="day" data-i="' + i + '"><span class="dlab">' + DOWS[c] + '</span><span class="dnum">' + d.md + '</span><span class="dmark"></span></div>';
    }
    weekEl.innerHTML = h; weekI = w;
  }
  function setFocus(i) {
    if (i === focusI) return;
    focusI = i;
    const w = Math.floor(i / 7);
    if (w !== weekI) buildWeek(w);
    [...weekEl.children].forEach(c => {
      const ci = +c.dataset.i;
      c.classList.toggle('today', ci === i);
      c.classList.toggle('now', ci === TODAY && ci !== i);
      c.querySelector('.dmark').innerHTML = ci < TODAY ? '<i class="dotmark"></i>' : '';
    });
    const old = cardHost.firstElementChild;
    const tmp = document.createElement('div'); tmp.innerHTML = cardFor(i);
    const neu = tmp.firstElementChild; neu.classList.add('swap');
    old.replaceWith(neu);
    stops.forEach(S => S.el.classList.toggle('focus', S.d.i === i));
  }

  /* ---------------- render + motion ---------------- */
  let pos = TODAY, target = TODAY, vel = 0, raf = 0, lastT = 0, dragging = false;
  function render() {
    updateStops(pos); updateDashes(pos); updateProps(pos); updateFinish(pos); updateChips(pos);
    setFocus(clamp(Math.round(pos), 0, N - 1));
  }
  function loop(t) {
    raf = 0;
    let dt = Math.min(0.05, (t - (lastT || t)) / 1000 || 0.016); lastT = t;
    if (!dragging) {
      const k = 170, c = 2 * Math.sqrt(k) * 0.95;
      for (let n = Math.ceil(dt / 0.008), h = dt / n, i = 0; i < n; i++) { vel += (k * (target - pos) - c * vel) * h; pos += vel * h; }
      if (Math.abs(target - pos) < 0.0006 && Math.abs(vel) < 0.01) { pos = target; vel = 0; }
    }
    render();
    const labelsBusy = stops.some(S => S.on && S.alpha !== S.target);
    if (dragging || pos !== target || vel !== 0 || labelsBusy) raf = requestAnimationFrame(loop); else lastT = 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(loop); };
  // The page's own scroll drives the road (1 day = DAY_PX), so every input works: wheel, touchpad,
  // touch, keys and the scrollbar. Screenshot mode (?solo) keeps the page still.
  const SOLO = new URLSearchParams(location.search).has('solo');
  const DAY_PX = 110;
  const go = i => {
    const day = clamp(Math.round(i), 0, N - 1);
    if (SOLO) { target = day; kick(); } else scrollTo({ top: day * DAY_PX, behavior: 'smooth' });
  };
  window.__tv = { go, get pos() { return pos; }, set(p) { pos = target = p; vel = 0; render(); } };

  let snapT = 0;
  if (!SOLO) {
    const spacer = document.createElement('div');
    spacer.style.height = `calc(100vh + ${(N - 1) * DAY_PX}px)`;
    document.body.appendChild(spacer);
    addEventListener('scroll', () => {
      pos = target = clamp(scrollY / DAY_PX, 0, N - 1); vel = 0; render(); kick();
      clearTimeout(snapT);
      snapT = setTimeout(() => {
        const top = Math.round(scrollY / DAY_PX) * DAY_PX;
        if (Math.abs(top - scrollY) > 1) scrollTo({ top, behavior: 'smooth' });
      }, 140);
    }, { passive: true });
  }

  // touch / mouse drag: the road follows the finger (one day = the spacing at the focus, ~76 px)
  let dr = null;
  const scaleOf = () => phone.getBoundingClientRect().width / 393 || 1;
  phone.addEventListener('pointerdown', e => {
    // Touch pans scroll the page natively (which drives the road); only the mouse needs a drag handler.
    if (e.button || (!SOLO && e.pointerType !== 'mouse')) return;
    dr = { y0: e.clientY, p0: pos, moved: false, samples: [[performance.now(), e.clientY]], id: e.pointerId, tgt: e.target };
  });
  window.addEventListener('pointermove', e => {
    if (!dr || e.pointerId !== dr.id) return;
    const dy = e.clientY - dr.y0;
    if (!dr.moved && Math.abs(dy) > 6) { dr.moved = true; dragging = true; try { phone.setPointerCapture(e.pointerId); } catch (_) {} phone.classList.add('drag'); }
    if (!dr.moved) return;
    const now = performance.now(); dr.samples.push([now, e.clientY]); while (dr.samples.length > 6 || (dr.samples.length > 2 && now - dr.samples[0][0] > 120)) dr.samples.shift();
    const over = v => (v < 0 ? v * 0.35 : v > N - 1 ? (N - 1) + (v - (N - 1)) * 0.35 : v);
    const next = dr.p0 - dy / (scaleOf() * 76);
    if (SOLO) { pos = over(next); target = pos; vel = 0; kick(); } else scrollTo(0, clamp(next, 0, N - 1) * DAY_PX);
  });
  const endDrag = e => {
    if (!dr || e.pointerId !== dr.id) return;
    const d = dr; dr = null;
    if (d.moved) {
      dragging = false; phone.classList.remove('drag');
      const a = d.samples[0], b = d.samples[d.samples.length - 1];
      const v = b[0] > a[0] ? -(b[1] - a[1]) / (b[0] - a[0]) * 1000 / (scaleOf() * 76) : 0;   // days / s
      if (SOLO) { vel = clamp(v, -14, 14) * 0.6; target = clamp(Math.round(pos + vel * 0.2), 0, N - 1); kick(); }
      else go(pos + clamp(v, -14, 14) * 0.12);
      return;
    }
    const t = d.tgt.closest && d.tgt.closest('.stop,.lab,.day,#chipMeet,#chipBack');
    if (!t) return;
    if (t.id === 'chipBack') go(TODAY); else if (t.id === 'chipMeet') go(MEET); else go(+t.dataset.i);
  };
  window.addEventListener('pointerup', endDrag); window.addEventListener('pointercancel', endDrag);
  // Touch taps (mouse taps are handled in endDrag).
  phone.addEventListener('click', e => {
    if (SOLO || e.pointerType === 'mouse') return;
    const t = e.target.closest && e.target.closest('.stop,.lab,.day,#chipMeet,#chipBack');
    if (!t) return;
    if (t.id === 'chipBack') go(TODAY); else if (t.id === 'chipMeet') go(MEET); else go(+t.dataset.i);
  });

  window.addEventListener('keydown', e => {
    const k = e.key; let t = null;
    if (k === 'ArrowDown' || k === 'ArrowRight' || k === 'PageDown' || k === ' ') t = Math.round(target) + (k === 'PageDown' ? 3 : 1);
    else if (k === 'ArrowUp' || k === 'ArrowLeft' || k === 'PageUp') t = Math.round(target) - (k === 'PageUp' ? 3 : 1);
    else if (k === 'Home') t = TODAY; else if (k === 'End') t = MEET;
    if (t === null) return; e.preventDefault(); go(t);
  });

  /* ---------------- boot ---------------- */
  const qs = new URLSearchParams(location.search);
  if (qs.has('solo')) document.body.classList.add('solo');
  else {
    const fit = () => { const s = Math.min(1, (innerHeight - 96) / 852); document.documentElement.style.setProperty('--fit', s.toFixed(3)); };
    fit(); addEventListener('resize', fit);
  }
  ring.style.transform = 'translate(' + r1(FOCUS_X) + 'px,' + r1(FOCUS_Y) + 'px) translate(-50%,-50%)';
  const d0 = qs.has('d') ? +qs.get('d') : 0;
  pos = target = clamp(TODAY + d0, 0, N - 1);
  for (let k = 0; k < 6; k++) { render(); stops.forEach(S => { S.alpha = S.target || 0; }); }   // settle label sides without fading
  document.documentElement.classList.add('ready');
  if (!SOLO) scrollTo(0, pos * DAY_PX);
  if (qs.has('test')) {            // scripted input check (headless): wheel, key, drag, tap on "Back to today"
    const log = [], at = (ms, fn) => setTimeout(fn, ms), P = () => +window.__tv.pos.toFixed(3);
    const pe = (type, el, y) => el.dispatchEvent(new PointerEvent(type, { clientX: 100, clientY: y, pointerId: 7, bubbles: true, button: 0 }));
    at(100, () => { for (const dy of [110, 110, 60]) document.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })); });
    at(1500, () => { log.push(['wheel +2.5 -> snaps to', P()]); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })); });
    at(2700, () => { log.push(['ArrowDown', P()]); pe('pointerdown', phone, 500); pe('pointermove', window, 470); pe('pointermove', window, 424); pe('pointerup', window, 424); });
    at(4000, () => { log.push(['drag up 76px', P()]); pe('pointerdown', chipBack, 300); pe('pointerup', window, 300); });
    at(5600, () => { log.push(['tap Back to today', P()]); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' })); });
    at(7600, () => { log.push(['End (meet)', P()]); const pre = document.createElement('pre'); pre.id = 'tres'; pre.textContent = JSON.stringify(log); document.body.appendChild(pre); });
  }
  if (qs.has('bench')) {           // JS cost of one frame (scripting only; paint is measured in a real browser)
    const t0 = performance.now(), n = 600;
    for (let k = 0; k < n; k++) window.__tv.set(2 + 25 * (0.5 + 0.5 * Math.sin(k / 40)));
    const pre = document.createElement('pre'); pre.id = 'bres'; pre.textContent = ((performance.now() - t0) / n).toFixed(3) + ' ms/frame'; document.body.appendChild(pre);
    window.__tv.set(2);
  }
  if (qs.has('dbg')) { const pre = document.createElement('pre'); pre.id = 'dbg'; pre.textContent = JSON.stringify(stops.filter(S => S.on).map(S => [S.d.i, +S.alpha.toFixed(2), +(S.target ?? -1).toFixed(2), S.lab.style.opacity, S.side])); document.body.appendChild(pre); }
})();
