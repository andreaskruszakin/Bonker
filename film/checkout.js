const T = {
  clicks: [0.25, 0.68, 1.08, 1.45, 1.80, 2.18, 2.48, 2.76, 3.03, 3.29],
  rise: 3.42, crush: 4.32, open: 4.72, shrink: 5.72, bite: 6.12, name: 6.24, leave: 7.36, end: 8,
};
const C = { ground: '#f3f3f3', card: '#ffffff', panel: '#e8e8e8', control: '#eeeeee', line: '#dedede',
  ink: '#171717', second: '#696969', blue: '#1f5eff', tint: '#e2eaff', deep: '#1546c9' };
const APP = { x: 280, y: 97, w: 1360, h: 765, r: 32 };         // live form
const SLOT = { y: 914, w: 121.6, h: 68.4, gap: 16 };           // row under the form
const ROW = { y: 566, w: 304, h: 171, step: 160 };           // row at the centre, each map tucked under the one before
const SHOT = { cx: 960, cy: 618, w: 1152, h: 648 };            // the one picture
const MARK = { cx: 960, cy: 540, s: 2.5 };                     // mark units to px

/* ── maths ── */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, p) => a + (b - a) * p;
const span = (t, a, d) => clamp((t - a) / d);
const bezier = (x1, y1, x2, y2) => p => {
  if (p <= 0 || p >= 1) return clamp(p);
  const f = (a, b, u) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; f(x1, x2, m) < p ? lo = m : hi = m; }
  return f(y1, y2, (lo + hi) / 2);
};
const move = bezier(0.22, 1, 0.36, 1), swap = bezier(0.65, 0, 0.35, 1), crush = bezier(0.7, 0, 0.84, 0);
const spring = (t, a, freq = 2.6, damp = 0.72) => {            // 0 to 1 with a small overshoot
  if (t <= a) return 0;
  const w = freq * 2 * Math.PI, s = t - a, d = w * Math.sqrt(1 - damp * damp);
  return 1 - Math.exp(-damp * w * s) * (Math.cos(d * s) + damp * w / d * Math.sin(d * s));
};
const hex = (a, b, p) => '#' + [1, 3, 5].map(i =>
  Math.round(mix(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), clamp(p))).toString(16).padStart(2, '0')).join('');
const n = x => +x.toFixed(3);

/* ── primitives ── */
const rect = (x, y, w, h, r, fill, more = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(Math.max(0, w))}" height="${n(Math.max(0, h))}" rx="${n(r)}" fill="${fill}" ${more}/>`;
const text = (x, y, size, s, fill = C.ink, weight = 400, more = '') =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" ${more}>${s}</text>`;
const group = (s, { x = 0, y = 0, k = 1, o = 1, ox = 0, oy = 0 } = {}) => o <= 0.001 ? '' :
  `<g transform="translate(${n(x + ox)} ${n(y + oy)}) scale(${n(k)}) translate(${n(-ox)} ${n(-oy)})"${o < 1 ? ` opacity="${n(o)}"` : ''}>${s}</g>`;
const shadow = (x, y, w, h, r, o = 1) => {                     // soft drop without a filter, so 4K stays quick
  let s = '';
  for (let i = 0; i < 14; i++) { const g = 26 - i * 3.4; s += rect(x - g, y - g + 18, w + 2 * g, h + 2 * g, Math.max(2, r + g), '#000', `opacity="${n(0.0052 * o)}"`); }
  return s;
};
const bracket = (cx, cy, hx, hy, r, leg, stroke, o = 1) => {   // top-left and bottom-right corner pair
  const one = d => { const x = cx - d * hx, y = cy - d * hy;
    return `M${n(x)} ${n(y + d * leg)}V${n(y + d * r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + d * r)} ${n(y)}H${n(x + d * leg)}`; };
  return `<path d="${one(1)}${one(-1)}" fill="none" stroke="${C.ink}" stroke-width="${n(stroke)}" stroke-linecap="round" opacity="${n(o)}"/>`;
};
const dot = (x, y, r, fill = C.blue) => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"/>`;

/* ── tea bowl, drawn by hand: a = low to round, g = chalk to blue ── */
function bowl(id, a, g) {
  const w = mix(222, 172, a), h = mix(148, 214, a), f = mix(74, 70, a), e = mix(36, 29, a);
  const body = `M${-w} 0C${-w - mix(0, 12, a)} ${h * .58} ${-f - mix(56, 44, a)} ${h - 4} ${-f} ${h}L${f + 3} ${h + 1}C${f + mix(62, 50, a)} ${h - 6} ${w + mix(5, 14, a)} ${h * .55} ${w} -2Z`;
  const glaze = hex('#fafafa', C.blue, g), dark = hex('#e4e4e4', '#1748cf', g), light = hex('#ffffff', '#5c89ff', g), inside = hex('#d6d6d6', '#0f2f8c', g);
  const y = h * .8;
  return `<clipPath id="${id}"><path d="${body}"/></clipPath>
  <path d="M${-f + 8} ${h - 6}L${-f + 13} ${h + 20}Q0 ${h + 27} ${f - 10} ${h + 20}L${f - 5} ${h - 6}Z" fill="#a3a3a3"/>
  <g clip-path="url(#${id})">
    <rect x="-300" y="-20" width="600" height="320" fill="#c4c4c4"/>
    <path d="M-300 -20H300V${y - 6}C${w * .7} ${y + 6} ${w * .56} ${y - 14} ${w * .36} ${y + 2}S${w * .1} ${y + 24} ${-w * .08} ${y + 4}S${-w * .4} ${y - 8} ${-w * .5} ${y + 8}S${-w * .8} ${y - 6} -300 ${y}Z" fill="${glaze}"/>
    <path d="M${w * .46} -20C${w * .6} ${h * .4} ${w * .34} ${h * .7} ${w * .16} ${y + 6}C${w * .3} ${y + 4} ${w * .5} ${y - 14} ${w * .72} ${y}L300 ${y}V-20Z" fill="${dark}"/>
    <path d="M${-w * .8} 34C${-w * .8} ${h * .36} ${-w * .72} ${h * .5} ${-w * .6} ${h * .62}" fill="none" stroke="${light}" stroke-width="13" stroke-linecap="round"/>
  </g>
  <ellipse cy="-1" rx="${w}" ry="${e}" fill="${light}"/>
  <ellipse cx="1" cy="1" rx="${w - 11}" ry="${e - 8}" fill="${inside}"/>
  <path d="M${-w + 34} ${e * .34}Q0 ${-e * .5} ${w - 34} ${e * .34}Q0 ${e * 1.16} ${-w + 34} ${e * .34}Z" fill="${hex('#c4c4c4', '#0a2370', g)}"/>`;
}

/* ── product picture, 680 by 765. s holds every value 0 to 1 ── */
let uid = 0;
function product(s) {
  const two = s.qty, id = 'b' + uid++, h = mix(148, 214, s.shape), base = mix(500, 420, s.wrap);
  const box = s.wrap <= 0 ? '' : (() => {
    const y = mix(560, 440, s.wrap);                           // front edge of the lid
    return `<g opacity="${n(clamp(s.wrap * 2))}">${rect(104, y + 30, 472, 142, 12, '#f4f4f4')}${rect(104, y + 30, 472, 15, 0, '#d9d9d9')}
      <path d="M142 ${y - 52}H538L592 ${y}H88Z" fill="#fff"/>${rect(88, y - 2, 504, 38, 7, '#fafafa')}
      ${rect(306, y + 30, 68, 142, 0, C.blue)}${rect(306, y + 36, 68, 9, 0, C.deep)}<path d="M311 ${y - 52}H369L374 ${y}H306Z" fill="#5c89ff"/>${rect(306, y, 68, 36, 0, C.blue)}</g>`; })();
  const sun = s.done ? `<circle cx="452" cy="226" r="128" fill="#fff"/>` : '';
  const at = (x, y, k, id2, o = 1) => group(`<ellipse cy="${h + 20}" rx="${mix(112, 98, s.shape)}" ry="10" fill="#000" opacity=".1"/>` + bowl(id2, s.shape, s.glaze), { x, y: y - (h + 20) * k, k, o });
  // the second bowl stands behind the first, smaller, so the pair has depth
  return sun + box + (two > 0 ? at(mix(560, 468, two), base - 24, .68, id + 'b', clamp(two * 2)) : '') + at(mix(340, 256, two), base, mix(1, .88, two), id + 'a');
}

/* ── controls. Positions feed the form, the pointer and the maps ── */
const X = 740, W = 560;
const BOX = {
  shape: [0, 1, 2].map(i => [X + i * 192, 172, 176, 72]),
  glaze: [0, 1, 2, 3].map(i => [X + i * 84, 316, 60, 60]),
  plus: [X + W - 60, 414, 60, 60], minus: [X + W - 184, 414, 60, 60],
  wrap: [X + W - 92, 512, 92, 52], add: [X, 621, W, 84],
  day: [0, 1].map(i => [X + i * 288, 172, 272, 72]),
  place: [0, 1].map(i => [X + i * 288, 304, 272, 72]),
  pay: [0, 1].map(i => [X + i * 288, 436, 272, 72]),
  mail: [X, 542, 40, 40], order: [X, 621, W, 84],
};
const TARGET = [BOX.shape[1], BOX.glaze[3], BOX.plus, BOX.wrap, BOX.add, BOX.day[0], BOX.place[1], BOX.pay[0], BOX.mail, BOX.order];
const HIT = TARGET.map(([x, y, w, h], i) => [[1, 2, 3, 8].includes(i) ? x + w * .66 : x + w * .89, y + h * .82]);
const REST = [1010, 540];

const choice = (b, label, on, press = 0) => {
  const [x, y, w, h] = b;
  return group(rect(x, y, w, h, 16, hex(C.control, C.tint, on)) + text(x + w / 2, y + h / 2 + 9.5, 27, label, hex(C.ink, C.deep, on), 500, 'text-anchor="middle"'), { k: 1 - .035 * press, ox: x + w / 2, oy: y + h / 2 });
};
const button = (b, label, press) => {
  const [x, y, w, h] = b;
  return group(rect(x, y, w, h, 20, C.ink) + text(x + w / 2, y + h / 2 + 10.5, 30, label, '#fff', 500, 'text-anchor="middle"'), { k: 1 - .03 * press, ox: x + w / 2, oy: y + h / 2 });
};
const head = (title, price) => text(X, 88, 46, title, C.ink, 500, 'letter-spacing="-0.9"') + text(X + W, 88, 46, price, C.second, 400, 'text-anchor="end" letter-spacing="-0.9"');
const label = (y, s) => text(X, y, 25, s, C.second);

function options(s) {
  const total = 48 * (s.qty > .5 ? 2 : 1) + (s.wrap > .5 ? 4 : 0);
  const swatch = ['#fafafa', '#b9b9b9', '#4a4a4a', C.blue].map((c, i) => {
    const [x, y, w] = BOX.glaze[i], on = i === 3 ? s.glaze : i === 0 ? 1 - s.glaze : 0;
    return dot(x + 30, y + 30, 30, hex(C.control, i === 3 ? '#c7d6ff' : '#cfcfcf', on)) + dot(x + 30, y + 30, mix(30, 23, on), '#ffffff') + dot(x + 30, y + 30, mix(27, 20, on), i ? c : '#ececec'); }).join('');
  const sign = (b, plus, p) => { const [x, y] = b; return group(rect(x, y, 60, 60, 16, C.control) + rect(x + 20, y + 28.5, 20, 3, 1.5, C.ink) + (plus ? rect(x + 28.5, y + 20, 3, 20, 1.5, C.ink) : ''), { k: 1 - .08 * p, ox: x + 30, oy: y + 30 }); };
  const [tx, ty, tw, th] = BOX.wrap;
  return head('Tea bowl', '£' + total) + label(152, 'Shape') +
    choice(BOX.shape[0], 'Low', 1 - s.shape) + choice(BOX.shape[1], 'Round', s.shape, s.press[0]) + choice(BOX.shape[2], 'Tall', 0) +
    label(296, 'Glaze') + swatch +
    text(X, 454, 29, 'Bowls') + sign(BOX.minus, false, 0) + sign(BOX.plus, true, s.press[2]) + text(X + W - 92, 454, 29, s.qty > .5 ? '2' : '1', C.ink, 500, 'text-anchor="middle"') +
    text(X, 548, 29, 'Gift box') + rect(tx, ty, tw, th, 26, hex('#d2d2d2', C.blue, s.wrap)) + dot(tx + 26 + 40 * s.wrap, ty + 26, 21, '#fff') +
    button(BOX.add, 'Add to bag', s.press[4]);
}
function checkout(s) {
  const [mx, my] = BOX.mail, on = s.mail;
  return head('Checkout', s.day > .5 ? '£106' : '£100') +
    label(152, 'Arrives') + choice(BOX.day[0], 'Tomorrow', s.day, s.press[5]) + choice(BOX.day[1], 'Friday', 1 - s.day) +
    label(284, 'Send to') + choice(BOX.place[0], 'Home', 1 - s.place) + choice(BOX.place[1], 'Studio', s.place, s.press[6]) +
    label(416, 'Pay with') + choice(BOX.pay[0], 'Card', s.pay, s.press[7]) + choice(BOX.pay[1], 'Bank', 0) +
    rect(mx, my, 40, 40, 11, hex('#dcdcdc', C.blue, on)) + `<path d="M${mx + 11} ${my + 21}l6.5 6.5L${mx + 29.5} ${my + 14}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="30" stroke-dashoffset="${n(30 * (1 - on))}"/>` +
    text(mx + 60, my + 30, 28, 'Email the receipt') +
    button(BOX.order, 'Place order', s.press[9]);
}
function receipt(p) {
  const row = (y, a, b, w = 400) => text(X, y, 29, a, C.second) + text(X + W, y, 29, b, C.ink, w, 'text-anchor="end"');
  return dot(X + 38, 156, 38 * p) + `<path d="M${X + 22} 157l11 11L${X + 55} 144" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` +
    text(X - 2, 272, 60, 'Order placed', C.ink, 500, 'letter-spacing="-1.7"') +
    text(X, 322, 29, 'Two bowls, boxed and on their way', C.second) +
    rect(X, 392, W, 2, 0, '#e8e8e8') + row(456, 'Arrives', 'Tomorrow') + row(516, 'Send to', 'Studio') + row(576, 'Paid by', 'Card') +
    rect(X, 616, W, 2, 0, '#e8e8e8') + row(680, 'Total', '£106', 500);
}

/* Form values at time t: each click settles its own value. */
function formAt(t) {
  const v = (i, f, d) => { const x = spring(t, T.clicks[i], f, d); return x > .999 && t > T.clicks[i] + 1 ? 1 : x; };
  const flat = i => move(span(t, T.clicks[i], .22));
  return { shape: v(0, 2.8, .7), glaze: flat(1), qty: flat(2), wrap: flat(3), day: flat(5), place: flat(6), pay: flat(7), mail: flat(8), done: 0,
    page: move(span(t, T.clicks[4] + .05, .26)),
    press: T.clicks.map(c => t < c ? span(t, c - .07, .07) : 1 - move(span(t, c, .18))) };
}
const DONE = { shape: 1, glaze: 1, qty: 1, wrap: 1, day: 1, place: 1, pay: 1, mail: 1, done: 1, page: 1, press: Array(10).fill(0) };

const stagePanel = fill => `<path d="M${APP.r} 0H680V765H${APP.r}A32 32 0 0 1 0 733V32A32 32 0 0 1 32 0Z" fill="${fill}"/>`;
const form = s => stagePanel(C.panel) + product(s) +
  group(options(s), { x: -36 * s.page, o: 1 - clamp(s.page * 1.8) }) + group(checkout(s), { x: 44 * (1 - s.page), o: clamp(s.page * 1.6 - .5) });
const picture = () => stagePanel('#d3dfff') + product(DONE) + receipt(1);

/* A map is what the agent reads: where the controls are, and which one it used. */
function map(i) {
  const g = '#d9d9d9', on = j => i === j ? C.blue : g, b = ([x, y, w, h], r, c) => rect(x, y, w, h, r, c);
  const first = i < 5;
  return rect(0, 0, 1360, 765, 72, C.card) + rect(70, 70, 560, 625, 40, '#ececec') + rect(X, 64, 280, 48, 20, g) +
    (first ? b(BOX.shape[0], 20, g) + b(BOX.shape[1], 20, on(0)) + b(BOX.shape[2], 20, g) + BOX.glaze.map((q, k) => dot(q[0] + 30, 336, 32, k === 3 ? on(1) : g)).join('') +
      rect(X, 424, 170, 40, 18, g) + b(BOX.minus, 18, g) + b(BOX.plus, 18, on(2)) + rect(X, 518, 210, 40, 18, g) + b(BOX.wrap, 26, on(3)) + b(BOX.add, 26, on(4))
    : b(BOX.day[0], 20, on(5)) + b(BOX.day[1], 20, g) + b(BOX.place[0], 20, g) + b(BOX.place[1], 20, on(6)) + b(BOX.pay[0], 20, on(7)) + b(BOX.pay[1], 20, g) +
      rect(X, 536, 52, 52, 16, on(8)) + rect(X + 76, 544, 260, 36, 18, g) + b(BOX.order, 26, on(9)));
}
const MAPS = T.clicks.map((_, i) => map(i));
const slotX = i => APP.x + i * (SLOT.w + SLOT.gap);
const rowX = i => 960 + (i - 4.5) * ROW.step - ROW.w / 2;

/* ── scenes ── */
const regrow = t => { const p = move(span(t, T.leave + .16, .46)); return { p, k: mix(.05, 1, p), cy: mix(MARK.cy, APP.y + APP.h / 2, p) }; };
function clicksScene(t) {
  const back = t >= T.leave, gone = back ? 0 : swap(span(t, T.rise, .24));
  if (!back && gone >= 1) return '';
  const re = regrow(t), grow = back ? re.p : 1;
  if (grow <= 0) return '';
  const s = formAt(back ? 0 : t), k = back ? re.k : 1 - .07 * gone, o = 1 - gone;
  let out = '';
  const slots = back ? move(span(t, T.leave + .34, .3)) : 1 - span(t, T.rise, .16);
  if (slots > 0) for (let i = 0; i < 10; i++) out += rect(slotX(i), SLOT.y + (back ? 14 * (1 - slots) : 0), SLOT.w, SLOT.h, 10, '#e9e9e9', `opacity="${n(slots)}"`);
  const cx = back ? markX(t) : 960, cy = back ? re.cy : APP.y + APP.h / 2;
  const body = shadow(0, 0, APP.w, APP.h, APP.r) + rect(0, 0, APP.w, APP.h, APP.r, C.card) + group(form(s), { o: back ? span(grow, .3, .5) : 1 });
  return out + `<g transform="translate(${n(cx)} ${n(cy)}) scale(${n(k)}) translate(${-APP.w / 2} ${-APP.h / 2})" opacity="${n(o)}">${body}</g>`;
}

function mapsScene(t) {
  if (t >= T.open + .2 || t < T.clicks[0]) return '';
  let out = '';
  for (let i = 9; i >= 0; i--) {                               // left on top, so each map shows its controls
    const c = T.clicks[i]; if (t < c) continue;
    const arrive = spring(t, c + .02, 2.9, .74), up = move(span(t, T.rise + .08 + .012 * i, .5));
    const inward = crush(span(t, T.crush + .018 * (4.5 - Math.abs(i - 4.5)), .3));
    let x = mix(slotX(i), rowX(i), up), y = mix(SLOT.y, ROW.y, up), w = mix(SLOT.w, ROW.w, up);
    y -= 62 * (1 - arrive);
    const lean = (i - 4.5) * 3 * (1 - span(t, T.crush + .32, .1));
    x = mix(x, 960 - w / 2 + lean, inward); y = mix(y, SHOT.cy - w * .28125, inward);
    const k = w / 1360, o = clamp((t - c) / .07) * (1 - span(t, T.open + .06, .1));
    const lift = up > 0 ? up : 0;
    out += `<g opacity="${n(o)}" transform="translate(${n(x)} ${n(y)}) scale(${n(k)})">${lift ? `<rect x="-6" y="-6" width="1372" height="777" rx="78" fill="#000" opacity="${n(.07 * lift)}"/><rect x="-26" y="0" width="1412" height="805" rx="96" fill="#000" opacity="${n(.035 * lift)}"/>` : ''}${MAPS[i]}</g>`;
  }
  return out;
}

function pointer(t) {
  const back = t >= T.leave;
  if (!back && t > T.rise + .2) return '';
  if (back) {                                                  // mark centre to resting pointer
    const p = swap(span(t, T.leave + .16, .48)), from = markX(t);
    const r = mix(11 * MARK.s, 19, p);
    const x = mix(from, APP.x + REST[0], p), y = mix(MARK.cy, APP.y + REST[1], p);
    return dot(x, y + 3 * p, r + 7 * p, '#00000014') + dot(x, y, r + 5 * p, '#fff') + dot(x, y, r);
  }
  const i = T.clicks.findIndex(c => t < c), k = i < 0 ? 9 : i;
  const start = k ? T.clicks[k - 1] + .07 : 0, stop = T.clicks[k] - .03;
  const a = k ? HIT[k - 1] : REST, b = HIT[k], p = swap(span(t, start, stop - start));
  const bow = Math.sin(Math.PI * p) * .09, dx = b[0] - a[0], dy = b[1] - a[1];
  const x = APP.x + mix(a[0], b[0], p) - dy * bow, y = APP.y + mix(a[1], b[1], p) + dx * bow;
  const press = Math.max(...formAt(t).press), o = 1 - span(t, T.rise, .14);
  let rings = '';
  T.clicks.forEach((c, j) => { const q = span(t, c, .34); if (q > 0 && q < 1) rings += `<circle cx="${n(APP.x + HIT[j][0])}" cy="${n(APP.y + HIT[j][1])}" r="${n(19 + 38 * move(q))}" fill="none" stroke="${C.blue}" stroke-width="${n(5 * (1 - q))}" opacity="${n(1 - q)}"/>`; });
  const r = 19 * (1 - .24 * press);
  return `<g opacity="${n(o)}">${rings}${dot(x, y + 3, r + 7, '#00000014')}${dot(x, y, r + 5, '#fff')}${dot(x, y, r)}</g>`;
}

function shotScene(t) {
  if (t < T.open || t >= T.bite + .02) return '';
  const e = spring(t, T.open, 2.2, .8), q = swap(span(t, T.shrink, T.bite - T.shrink));
  const small = 22 * MARK.s;
  const w = mix(mix(ROW.w, SHOT.w, e), small, q), h = mix(mix(ROW.h, SHOT.h, e), small, q);
  const cy = mix(SHOT.cy, MARK.cy, q), r = mix(mix(15, 27, clamp(e)), small / 2, q);
  const x = 960 - w / 2, y = cy - h / 2, k = Math.max(w / 1360, h / 765), blue = span(q, .3, .5);
  return shadow(x, y, w, h, r, clamp(e) * (1 - q)) + `<clipPath id="shot"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}"/></clipPath>
    <g clip-path="url(#shot)">${t < T.open + .16 ? `<g transform="translate(${n(x)} ${n(y)}) scale(${n(w / 1360)})">${MAPS[0]}</g>` : rect(x, y, w, h, 0, C.card)}<g transform="translate(${n(960 - 680 * k)} ${n(cy - 382.5 * k)}) scale(${n(k)})" opacity="${n(span(t, T.open + .02, .14))}">${picture()}</g>${blue ? rect(x, y, w, h, 0, C.blue, `opacity="${n(blue)}"`) : ''}</g>`;
}

/* The corners that frame the picture are the outer jaws of the mark. */
let lockup;
function measure() {                                           // centre the mark and name as one shape
  if (lockup) return lockup;
  const probe = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  probe.innerHTML = nameText(0, 0); document.body.append(probe);
  const w = Math.max(...[...probe.querySelectorAll('text')].map(e => e.getBBox().width)); probe.remove();
  const mark = 84 * MARK.s, gap = 64, left = 960 - (mark + gap + w) / 2;
  return lockup = { markX: left + mark / 2, nameX: left + mark + gap };
}
const nameText = (x, y) => text(x - 7, y + 36, 156, 'Cruncher', C.ink, 500, 'letter-spacing="-6.5"') + text(x, y + 100, 45, 'Browser automation for Linux', C.second, 400, 'letter-spacing="-0.7"');
const markX = t => mix(960, measure().markX, move(span(t, T.name, .5)) * (1 - swap(span(t, T.leave + .05, .25))));

function markScene(t) {
  if (t < T.open + .08 || t >= T.end) return '';
  const S = MARK.s, x = markX(t), frame = spring(t, T.open + .08, 2, .8), q = swap(span(t, T.shrink, T.bite - T.shrink));
  const re = regrow(t), open = swap(span(t, T.leave + .08, .2)), o = clamp((t - T.open - .08) / .1) * (1 - span(t, T.leave + .3, .16));
  // bite: jaws close past their rest, then ease back
  const b = t - T.bite, bite = b > 0 ? -7 * Math.exp(-9 * b) * Math.sin(b * 22) : 0;
  const pad = mix(120, 34, frame);
  const hx = mix(mix(SHOT.w / 2 + pad, 38 * S, q), Math.max(38 * S, 680 * re.k + 34), open) + bite, hy = mix(mix(SHOT.h / 2 + pad, 38 * S, q), Math.max(38 * S, 382.5 * re.k + 34), open) + bite;
  const cy = mix(mix(SHOT.cy, MARK.cy, q), re.cy, open);
  let out = o > 0 ? bracket(x, cy, hx, hy, mix(mix(54, 26 * S, q), 60, open), mix(mix(118, 48 * S, q), 130, open), mix(12, 8 * S, q), o) : '';
  const inner = move(span(t, T.bite - .1, .24)), io = clamp(inner * 2) * (1 - span(t, T.leave + .06, .12));
  if (io > 0) { const i = mix(38, 22, inner) * S + bite * 1.5 + 30 * open; out += bracket(x, MARK.cy, i, i, mix(26, 10, inner) * S, mix(48, 22, inner) * S, 8 * S, io); }
  if (t >= T.bite && t < T.leave) { const sq = b < .5 ? 1 - .2 * Math.exp(-10 * b) * Math.sin(b * 20) : 1; out += dot(x, MARK.cy, 11 * S * sq); }
  const come = move(span(t, T.name + .06, .46)), go = move(span(t, T.leave, .2));
  return out + group(nameText(measure().nameX, MARK.cy), { x: 54 * (1 - come) - 36 * go, o: clamp(come * 1.3 - .2) * (1 - go) });
}

function headlines(t) {
  const line = (s, size, y, a, z) => { const i = move(span(t, a, .4)), o = swap(span(t, z, .2));
    return group(text(960, y, size, s, C.ink, 500, `text-anchor="middle" letter-spacing="${-size * .04}"`), { y: 26 * (1 - i) - 22 * o, o: clamp(i * 1.2) * (1 - o) }); };
  return (t > T.rise && t < T.open ? line('Ten clicks', 176, 462, T.rise + .2, T.crush + .02) : '') +
    (t > T.open && t < T.bite ? line('One screenshot', 128, 176, T.open + .12, T.shrink - .04) : '');
}

const stage = document.getElementById('stage');
