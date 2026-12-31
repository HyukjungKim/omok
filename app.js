'use strict';
{
const O = window.Omok, $ = id => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('omok.' + k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('omok.' + k) : localStorage.setItem('omok.' + k, JSON.stringify(v)); } catch {} }
};
const cfg = Object.assign({ confirm: true, sound: true, warn: 'far', name: '', name2: '' }, store.get('cfg'));
const tidy = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim().slice(0, 8);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- 상태 ---------- */
// G: { mode, opts, moves, level, human, black, gid, hint, free, late, over, view }
// 두 사람은 'h'(방 주인, 또는 폰 하나일 때 첫 번째 사람)와 'g'로 부른다. black은 흑을 잡은 사람
let G = null, net = null, pending = null, marked = [], busy = false, armed = false;
const other = r => (r === 'h' ? 'g' : 'h');
let sdMemo = {};
const sides = () => (sdMemo.m === G.moves ? sdMemo : (sdMemo = { m: G.moves, ...O.sides(G.moves) }));
const turn = () => sides().next;
const lastSide = () => sides().list[G.moves.length - 1];
const black = () => (net ? net.st.black : G.black);
const colorOf = r => (black() === r ? 1 : 2);
const mine = () => (net ? colorOf(net.role) : G.human);                        // 내 돌 색
const myTurn = () => !!G && !G.over && !busy && (G.mode === 'duo' || turn() === mine()) && !(net && !net.st.joined);
const shown = () => (G.view == null ? G.moves : G.moves.slice(0, G.view));       // 복기 중에는 일부만
const foeName = () => tidy(net.names[other(net.role)]) || '상대';
const LEVEL = ['', '쉬움', '보통', '어려움'], FREE = 3;
function nameOf(c) {
  if (G.mode === 'duo') return colorOf('h') === c ? tidy(cfg.name) || '첫째' : tidy(cfg.name2) || '둘째';
  if (c === mine()) return tidy(cfg.name) || '나';
  return net ? foeName() : 'AI ' + LEVEL[G.level];
}
// 약한 쪽(hand)은 늘 흑이고 무르기 3번을 마음대로 쓴다. 센 쪽(백)은 쌍삼 금지에 무르기도 없다
function canUndo() {
  if (!G.moves.length || busy || G.view != null) return false;
  if (G.opts.hand && (G.over || G.free >= FREE || (net && colorOf(net.role) !== 1))) return false;
  if (net) return !G.over && !net.st.undo && net.st.joined && back(mine()).length < G.moves.length;
  return G.mode === 'duo' || back(G.human) !== G.moves;
}
// 색 c가 다시 둘 차례가 될 때까지 되돌린 수순. 되돌릴 자기 수가 없으면 그대로
function back(c) {
  const list = sides().list;
  if (!list.includes(c)) return G.moves;
  let m = G.moves.slice(0, -1);
  while (m.length) { const s = O.sides(m); if (s.next === c && !s.mid) break; m = m.slice(0, -1); }
  return m;
}

function judge() {
  G.over = null;
  const m = G.moves;
  if (m.length) {
    const line = O.winLine(O.toMap(m), ...m[m.length - 1]);
    if (line) G.over = { winner: lastSide(), line };
    else if (G.opts.size) {
      const map = O.toMap(m), n = G.opts.size;
      let free = false;
      for (let i = 0; i < n * n && !free; i++) free = O.open(G.opts, i % n, (i / n) | 0) && !map.has(O.key(i % n, (i / n) | 0));
      if (!free) G.over = { winner: 0 };
    }
  }
  const lost = net ? net.st.late || net.st.resign : null;
  if (!G.over && lost) G.over = { winner: 3 - colorOf(lost), why: net.st.late ? '시간 초과' : '기권' };
  if (!G.over && !net && G.late) G.over = { winner: 3 - G.late, why: '시간 초과' };
}
function rules(o) {
  return [o.size ? '일반판 15×15' : '무한판', o.sec && `한 수 ${o.sec}초`, o.seed && '막힌 칸', o.chance && '두 수 찬스',
    o.hand && '실력 맞추기', o.ban33 && '쌍삼 금지'].filter(Boolean).join(', ');
}

/* ---------- 화면(카메라) ---------- */
const cv = $('board'), cx = cv.getContext('2d'), mini = $('mini'), mx = mini.getContext('2d');
const cam = { x: 0, y: 0, s: 36 };
let W = 0, H = 0, raf = 0, anim = 0;
const sx = x => W / 2 + (x - cam.x) * cam.s, sy = y => H / 2 + (y - cam.y) * cam.s;
const visible = ([x, y], pad = 0) => sx(x) >= pad && sx(x) <= W - pad && sy(y) >= pad && sy(y) <= H - pad;
const redraw = () => { raf ||= requestAnimationFrame(() => { raf = 0; draw(); }); };
const boardScale = () => Math.min(W, H) / 15.4;
function clampCam() {
  const n = G && G.opts.size;
  const min = n ? Math.min(boardScale(), 22) : 5;
  cam.s = Math.max(min, Math.min(72, cam.s));
  if (n) for (const [k, L] of [['x', W], ['y', H]]) {
    const half = L / 2 / cam.s, mid = (n - 1) / 2, ext = k === 'y' && G.over ? H * 0.3 / cam.s : 0;
    const lo = Math.min(mid, -0.7 + half), hi = Math.max(mid, n - 0.3 - half) + ext;
    cam[k] = Math.max(lo > mid ? mid : lo, Math.min(hi, cam[k]));
    if (-0.7 + half > n - 0.3 - half) cam[k] = Math.max(mid, Math.min(mid + ext, cam[k]));
  }
}
function moveTo(x, y, s = cam.s, done) {
  cancelAnimationFrame(anim);
  const a = { ...cam }, t0 = performance.now(), D = calm ? 1 : 420;
  const step = t => {
    const p = Math.min(1, Math.max(0, (t - t0) / D)), e = 1 - (1 - p) ** 3;
    cam.s = a.s * (s / a.s) ** e; cam.x = a.x + (x - a.x) * e; cam.y = a.y + (y - a.y) * e;
    clampCam(); redraw();
    if (p < 1) anim = requestAnimationFrame(step); else if (done) done();
  };
  anim = requestAnimationFrame(step);
}
function frame(pts, minS = 5, maxS = 40) {
  if (!pts.length) return home();
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = Math.min(W / (x1 - x0 + 4), H / (y1 - y0 + 4));
  moveTo((x0 + x1) / 2, (y0 + y1) / 2, Math.max(minS, Math.min(maxS, s)));
}
function home(jump) {
  const n = G.opts.size, x = n ? (n - 1) / 2 : 0, s = n ? boardScale() : 36;
  if (jump) { cancelAnimationFrame(anim); Object.assign(cam, { x, y: x, s }); clampCam(); redraw(); } else moveTo(x, x, s);
}
function size() {
  const r = $('stage').getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
  if (!r.width) return;
  W = r.width; H = r.height;
  cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0);
  mini.width = mini.height = 104 * d; mx.setTransform(d, 0, 0, d, 0, 0);
  if (G) { clampCam(); redraw(); }
}
new ResizeObserver(size).observe($('stage'));

/* ---------- 그리기 ---------- */
function stone(c, X, Y, r, ghost) {
  cx.globalAlpha = ghost ? 0.55 : 1;
  if (!ghost && r > 6) { cx.fillStyle = 'rgba(90,52,10,.45)'; cx.beginPath(); cx.arc(X + r * 0.12, Y + r * 0.18, r, 0, 7); cx.fill(); }
  if (r > 6) {
    const g = cx.createRadialGradient(X - r * 0.35, Y - r * 0.4, r * 0.1, X, Y, r * 1.1);
    if (c === 1) { g.addColorStop(0, '#5d5851'); g.addColorStop(0.5, '#25211d'); g.addColorStop(1, '#0d0b09'); }
    else { g.addColorStop(0, '#fff'); g.addColorStop(0.65, '#f4efe5'); g.addColorStop(1, '#cfc4b0'); }
    cx.fillStyle = g;
  } else cx.fillStyle = c === 1 ? '#16120e' : '#fff';
  cx.beginPath(); cx.arc(X, Y, r, 0, 7); cx.fill();
  cx.globalAlpha = 1;
}
function draw() {
  if (!G || !W) return;
  const n = G.opts.size, s = cam.s, r = s * 0.45;
  cx.fillStyle = n ? '#c98f3e' : '#e2ad5c'; cx.fillRect(0, 0, W, H);
  if (n) { cx.fillStyle = '#e2ad5c'; cx.fillRect(sx(-0.7), sy(-0.7), (n + 0.4) * s, (n + 0.4) * s); }
  let x0 = Math.floor(cam.x - W / 2 / s), x1 = Math.ceil(cam.x + W / 2 / s), y0 = Math.floor(cam.y - H / 2 / s), y1 = Math.ceil(cam.y + H / 2 / s);
  if (n) { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(n - 1, x1); y1 = Math.min(n - 1, y1); }
  cx.strokeStyle = '#7d5320'; cx.lineWidth = s > 14 ? 1 : 0.5; cx.globalAlpha = s < 12 ? 0.5 : 1;
  cx.beginPath();
  for (let x = x0; x <= x1; x++) { cx.moveTo(sx(x), n ? sy(y0) : 0); cx.lineTo(sx(x), n ? sy(y1) : H); }
  for (let y = y0; y <= y1; y++) { cx.moveTo(n ? sx(x0) : 0, sy(y)); cx.lineTo(n ? sx(x1) : W, sy(y)); }
  cx.stroke(); cx.globalAlpha = 1;
  // 화점: 일반판은 3·7·11, 무한판은 6칸마다 (움직임을 가늠하게)
  cx.fillStyle = '#7d5320';
  if (s > 9) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
    if (n ? (x === 7 && y === 7) || ((x === 3 || x === 11) && (y === 3 || y === 11)) : x % 6 === 0 && y % 6 === 0) {
      cx.beginPath(); cx.arc(sx(x), sy(y), Math.max(1.5, s * 0.09), 0, 7); cx.fill();
    }
  if (G.opts.seed) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (O.blocked(G.opts, x, y)) {
    const X = sx(x), Y = sy(y), q = s * 0.4;
    cx.fillStyle = '#8f5d24'; cx.fillRect(X - q, Y - q, q * 2, q * 2);
    if (s > 14) { cx.strokeStyle = '#e2ad5c'; cx.lineWidth = Math.max(1.5, s * 0.07); cx.beginPath(); const k = q * 0.45; cx.moveTo(X - k, Y - k); cx.lineTo(X + k, Y + k); cx.moveTo(X + k, Y - k); cx.lineTo(X - k, Y + k); cx.stroke(); }
  }
  const seen = shown(), who = sides().list;
  seen.forEach((m, i) => {
    if (!visible(m, -s)) return;
    stone(who[i], sx(m[0]), sy(m[1]), r);
    if (G.view != null && s > 17) {
      cx.fillStyle = i === seen.length - 1 ? '#ff4a33' : who[i] === 1 ? '#fbf4e6' : '#1d1814';
      cx.font = `700 ${Math.round(s * (i > 98 ? 0.34 : 0.42))}px 'Omok Sans',sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText(i + 1, sx(m[0]), sy(m[1]) + s * 0.02);
    }
  });
  const ring = (m, col, w, q) => { cx.strokeStyle = col; cx.lineWidth = w; cx.beginPath(); cx.arc(sx(m[0]), sy(m[1]), q, 0, 7); cx.stroke(); };
  const hot = [...marked, ...(cfg.warn === 'all' ? warnings().flatMap(t => t.cells) : [])];
  hot.forEach(m => ring(m, '#d2301c', Math.max(2, s * 0.08), r + s * 0.03));
  if (G.over && G.over.line && (G.view == null || G.view === G.moves.length)) {
    const l = G.over.line, a = l[0], b = l[l.length - 1];
    cx.strokeStyle = '#d2301c'; cx.lineWidth = Math.max(3, s * 0.14); cx.lineCap = 'round';
    cx.beginPath(); cx.moveTo(sx(a[0]), sy(a[1])); cx.lineTo(sx(b[0]), sy(b[1])); cx.stroke();
  }
  const lm = seen[seen.length - 1];
  if (lm && !(G.view != null && s > 17)) { cx.fillStyle = '#d2301c'; cx.beginPath(); cx.arc(sx(lm[0]), sy(lm[1]), Math.max(2.5, r * 0.3), 0, 7); cx.fill(); }
  if (pending) {
    stone(turn(), sx(pending[0]), sy(pending[1]), r, true);
    ring(pending, '#d2301c', 2.5, r + 3);
  }
  drawMini(); drawArrows();
}

/* 돌 무리: 4칸 안에 이어진 돌끼리 묶는다 */
let clMemo = { key: null };
function clusters() {
  const m = shown(), k = JSON.stringify(m);
  if (clMemo.key === k) return clMemo.v;
  const left = new Set(m), v = [];
  while (left.size) {
    const first = left.values().next().value, c = [first];
    left.delete(first);
    for (let i = 0; i < c.length; i++) for (const p of left)
      if (Math.max(Math.abs(p[0] - c[i][0]), Math.abs(p[1] - c[i][1])) <= 4) { c.push(p); left.delete(p); }
    v.push(c);
  }
  clMemo = { key: k, v };
  return v;
}
// 지금 둘 사람이 조심해야 할 상대의 3·4
let wMemo = { key: null };
function warnings() {
  if (!myTurn() || cfg.warn === 'off') return [];
  const k = JSON.stringify([G.moves, G.opts]);
  if (wMemo.key !== k) wMemo = { key: k, v: O.threats(G.moves, G.opts, 3 - turn()) };
  return wMemo.v;
}

const pool = [];
function drawArrows() {
  const lm = shown()[shown().length - 1], warn = warnings(), out = [];
  const has = (c, p) => c.some(q => q[0] === p[0] && q[1] === p[1]);
  for (const c of clusters()) {
    const t = warn.find(t => has(c, t.cells[0]) && !t.cells.every(p => visible(p)));
    const last = lm && has(c, lm) && !visible(lm);
    if (!t && !last && c.some(p => visible(p))) continue;
    const pts = t ? t.cells : last ? [lm] : c;
    // 화면 가운데에서 가장 가까운 돌까지의 거리
    let best = pts[0], bd = Infinity;
    for (const p of pts) { const d = Math.max(Math.abs(p[0] - cam.x), Math.abs(p[1] - cam.y)); if (d < bd) { bd = d; best = p; } }
    // 화면 바로 바깥의 돌은 미니맵으로 충분하다. 위협과 마지막 수만 늘 표시한다
    if (!t && !last && pts.some(p => visible(p, -3 * cam.s))) continue;
    if (!t && !last && pending) continue;
    out.push({ p: best, d: Math.round(bd), go: t ? t.cells : last ? [lm] : c, cls: t ? 'hot' : last ? 'last' : '',
      txt: (t ? (t.kind === 4 ? '상대 4 · ' : '상대 3 · ') : last ? '마지막 수 · ' : '') + Math.round(bd) + '칸', rank: t ? 0 : last ? 1 : 2 });
  }
  out.sort((a, b) => a.rank - b.rank || a.d - b.d);
  const show = out.slice(0, 8), used = [];
  let plain = 0;
  while (pool.length < show.length) {
    const b = document.createElement('button');
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6"/></svg><span></span>';
    b.onclick = () => goSee(b.to);
    $('arrows').append(b); pool.push(b);
  }
  pool.forEach((b, i) => {
    const o = show[i];
    b.hidden = !o;
    if (!o) return;
    b.className = o.cls; b.to = o.go; b.style.visibility = '';
    b.setAttribute('aria-label', `${o.txt} 떨어진 돌 보기`);
    const sp = b.lastChild;
    if (sp.textContent !== o.txt) { sp.textContent = o.txt; b.bw = 0; }
    b.bw ||= b.offsetWidth;
    const dx = (o.p[0] - cam.x) * cam.s, dy = (o.p[1] - cam.y) * cam.s;
    b.firstChild.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    const hw = W / 2 - b.bw / 2 - 8, hh = H / 2 - 28, k = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9), 1);
    let X = W / 2 + dx * k, Y = H / 2 + dy * k;
    // 미니맵과 다른 화살표를 피한다
    if (!mini.hidden && X + b.bw / 2 > W - 122 && Y < 142) Y = 142;
    const clash = () => used.some(u => Math.abs(u.X - X) < (u.w + b.bw) / 2 + 4 && Math.abs(u.Y - Y) < 44);
    if (!o.cls && (plain >= 4 || clash())) { b.style.visibility = 'hidden'; return; }   // 같은 쪽은 가까운 것 하나만
    for (let j = 0, dir = Y > H / 2 ? -46 : 46; j < 6 && clash(); j++) Y += dir;
    if (!o.cls) plain++;
    used.push({ X, Y, w: b.bw });
    b.style.transform = `translate(${X - b.bw / 2}px,${Y - 20}px)`;
  });
}

let mm = null;
function drawMini() {
  const n = G.opts.size, all = shown();
  mini.hidden = !!n && cam.s <= boardScale() * 1.05 || !all.length;
  if (mini.hidden) return;
  const hw = W / 2 / cam.s, hh = H / 2 / cam.s;
  let x0 = Math.min(cam.x - hw, ...all.map(p => p[0])), x1 = Math.max(cam.x + hw, ...all.map(p => p[0]));
  let y0 = Math.min(cam.y - hh, ...all.map(p => p[1])), y1 = Math.max(cam.y + hh, ...all.map(p => p[1]));
  if (n) { x0 = y0 = -0.7; x1 = y1 = n - 0.3; }
  const k = 92 / Math.max(x1 - x0, y1 - y0), ox = 52 - (x0 + x1) / 2 * k, oy = 52 - (y0 + y1) / 2 * k;
  mm = { k, ox, oy };
  mx.clearRect(0, 0, 104, 104);
  mx.fillStyle = '#e2ad5c'; mx.globalAlpha = 0.45;
  mx.fillRect(ox + (cam.x - hw) * k, oy + (cam.y - hh) * k, hw * 2 * k, hh * 2 * k);
  mx.globalAlpha = 1; mx.strokeStyle = '#e2ad5c'; mx.lineWidth = 1.5;
  mx.strokeRect(ox + (cam.x - hw) * k, oy + (cam.y - hh) * k, hw * 2 * k, hh * 2 * k);
  const dot = (p, c, r) => { mx.fillStyle = c; mx.beginPath(); mx.arc(ox + p[0] * k, oy + p[1] * k, r, 0, 7); mx.fill(); };
  const r = Math.max(2, Math.min(5, k * 0.45));
  const who = sides().list;
  all.forEach((p, i) => { if (who[i] === 1) dot(p, '#a99b88', r + 0.8); dot(p, who[i] === 1 ? '#000' : '#fff', r); });
  dot(all[all.length - 1], '#ff4a33', r + 0.8);
}
let miniDrag = null;
const miniGo = e => {
  const mm = miniDrag;               // 끄는 동안 축척을 고정한다
  if (!mm) return;
  const b = mini.getBoundingClientRect();
  cancelAnimationFrame(anim);
  cam.x = (e.clientX - b.left - mm.ox) / mm.k; cam.y = (e.clientY - b.top - mm.oy) / mm.k;
  clampCam(); redraw();
};
mini.onpointerdown = e => { try { mini.setPointerCapture(e.pointerId); } catch {} miniDrag = mm && { ...mm }; miniGo(e); };
mini.onpointermove = e => { if (miniDrag) miniGo(e); };
mini.onpointerup = mini.onpointercancel = () => { miniDrag = null; };

/* ---------- 알림 ---------- */
function note(text, { hot, label, act, ms, id = 'n' } = {}) {
  unnote(id);
  const d = document.createElement('div'), s = document.createElement('span');
  d.dataset.id = id; d.className = hot ? 'hot' : ''; s.textContent = text; d.append(s);
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { d.remove(); act(); }; d.append(b); }
  $('notes').append(d);
  if (ms) setTimeout(() => d.remove(), ms);
}
function unnote(id) { document.querySelectorAll('#notes > div').forEach(d => { if (!id || d.dataset.id === id) d.remove(); }); }
function ask(title, text, acts, body, cls = '') {
  const d = $('dlg'), box = d.querySelector('.acts');
  if (d.open) d.close();
  d.className = cls;
  d.querySelector('h2').textContent = title;
  d.querySelector('p').textContent = text || '';
  d.querySelector('.body').replaceChildren(...(body ? [body] : []));
  box.replaceChildren(...acts.map(([t, cls, fn, stay]) => {
    const b = document.createElement('button');
    b.type = stay ? 'button' : 'submit'; b.className = 'wide ' + cls; b.textContent = t;
    b.onclick = () => fn && fn(b);
    return b;
  }));
  d.showModal();
}
// 나무 두드리는 녹음(sounds/README.md). 첫 터치 때 소리를 켠다: 그 전에는 브라우저가 재생을 막는다
let ac = null;
const clips = {};
function wake() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      for (const n of ['black', 'white', 'low'])
        fetch(`sounds/${n}.wav`).then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).then(b => { clips[n] = b; }).catch(() => {});
    }
    if (ac.state !== 'running') ac.resume().catch(() => {});
  } catch {}
}
addEventListener('pointerdown', wake, true);
addEventListener('pointerup', wake, true);
addEventListener('keydown', wake, true);
function play(n, rate = 1, vol = 1, at = 0) {
  if (!cfg.sound || !ac || ac.state !== 'running' || !clips[n]) return;
  const s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = clips[n]; s.playbackRate.value = rate; g.gain.value = vol;
  s.connect(g).connect(ac.destination); s.start(ac.currentTime + at);
}
// 돌 놓는 소리: 매번 높이를 조금씩 달리해 기계적으로 들리지 않게 한다
function click(c) {
  play(c === 1 ? 'black' : 'white', 0.96 + Math.random() * 0.08);
  if (cfg.sound && navigator.vibrate) navigator.vibrate(12);
}
function endSound(o) {
  if (o.winner && (G.mode === 'duo' || o.winner === mine())) [1, 1.26, 1.5, 2].forEach((r, i) => play('black', r, 0.8, 0.3 + i * 0.13));
  else [1, 0.75].forEach((r, i) => play('low', r, 0.8, 0.3 + i * 0.24));
}

/* ---------- 진행 ---------- */
function refresh() {
  [1, 2].forEach(c => {
    const el = $('p' + c), gone = net && c !== mine() && !net.peer;
    el.lastElementChild.textContent = gone ? (net.st.joined ? nameOf(c) + ' 끊김' : '기다리는 중') : nameOf(c);
    el.classList.toggle('turn', !G.over && turn() === c);
  });
  const rev = G.view != null;
  document.querySelector('#game footer').hidden = rev; $('review').hidden = !rev;
  $('place').disabled = !(pending && myTurn()) && !G.over;
  $('place').textContent = G.over ? '결과' : !myTurn() && G.mode !== 'duo' ? (busy ? '생각 중' : net && !net.st.joined ? '대기 중' : '상대 차례') : '두기';
  $('undo').disabled = !canUndo();
  $('undo-n').textContent = G.opts.hand ? `무르기 ${FREE - G.free}` : '무르기';
  $('last').disabled = !G.moves.length;
  // 도구 줄: 쓰는 기능이 있을 때만 보인다
  const on = G.opts.chance, left = on && !O.usedChance(G.moves, G.mode === 'duo' ? turn() : mine());
  $('chance').hidden = !on || rev;
  $('chance').disabled = !(left && myTurn() && !sides().mid && G.moves.length >= 6);
  $('chance').textContent = !left ? '찬스 씀' : armed ? '찬스 취소' : '두 수 찬스';
  $('chance').classList.toggle('on', armed);
  $('hint').hidden = G.mode !== 'ai' || rev;
  $('hint').disabled = !myTurn() || G.hint >= 1;
  $('hint').textContent = G.hint >= 1 ? '힌트 씀' : '힌트';
  $('emoji').hidden = !(net && G.opts.emoji) || rev;
  $('emoji').disabled = !(net && net.peer);
  $('clock').hidden = !G.opts.sec || rev || !!G.over;
  $('revtext').hidden = !rev;
  const tools = $('tools'), show = [...tools.children].some(e => !e.hidden);
  if (tools.hidden === show) tools.hidden = !show;
  redraw();
}
function setArmed(v) { armed = v; if (v) note('두 수를 이어서 둬요. 찬스로 5개를 완성할 수는 없어요', { ms: 3500 }); else unnote('n'); refresh(); }
$('chance').onclick = () => { pending = null; setArmed(!armed); };
$('hint').onclick = () => {
  if (!myTurn()) return;
  const m = G.moves;
  G.hint = 1; busy = true; save(); refresh(); note('좋은 자리를 찾는 중이에요', { id: 'n' });
  compute(3, played => {
    busy = false; unnote('n');
    if (G.moves !== m || !played) return refresh();
    const p = played[0];
    pending = [p[0], p[1]]; armed = played.length > 1;
    if (!visible(p, 50)) moveTo(p[0], p[1]);
    note(armed ? '여기에 찬스를 써 보세요' : '여기가 좋아 보여요', { ms: 3500 });
    refresh();
  });
};

/* 시간 제한: 첫 수 다음부터 한 수마다 잰다 */
const clock = { key: '', left: 0, t: 0, beep: 0 };
function tick() {
  if (!G || !G.opts.sec) return;
  const now = performance.now(), dt = now - clock.t, key = G.gid + ':' + G.moves.length + ':' + turn();
  clock.t = now;
  if (clock.key !== key) { clock.key = key; clock.left = G.opts.sec * 1000; clock.beep = 5; }
  const live = !G.over && G.moves.length > 0 && !(net && !net.st.joined);
  // 혼자나 한 폰에서는 창을 열거나 화면을 벗어나면 멈춘다. 온라인은 계속 흐른다
  const hold = net ? turn() !== mine() && !net.peer : document.hidden || $('dlg').open || (G.mode === 'ai' && turn() !== G.human) || busy;
  if (live && !hold) clock.left -= dt;
  const sec = Math.max(0, Math.ceil(clock.left / 1000)), hot = live && sec <= 5;
  $('clock').classList.toggle('hot', hot);
  $('clock-n').textContent = sec + '초';
  $('clock-b').style.width = Math.max(0, clock.left / G.opts.sec / 10) + '%';
  if (hot && !hold && sec && sec <= clock.beep) { clock.beep = sec - 1; play('low', 1.8, 0.35); }
  if (!live || hold) return;
  if (net) {
    if (turn() === mine() && clock.left <= 0) net.send({ late: net.role, undo: null });
    else if (turn() !== mine() && clock.left <= -6000) net.send({ late: other(net.role), undo: null });   // 상대 폰이 멈춘 경우
  } else if (clock.left <= 0) { G.late = turn(); pending = null; armed = false; unnote(); after(); }
}
setInterval(tick, 200);

/* 전적: 이 폰에 저장한다 */
const recKey = () => (G.mode === 'ai' ? 'ai:' + G.level : G.mode === 'net' ? 'net:' + foeName() : 'duo:' + nameOf(colorOf('h')) + ':' + nameOf(3 - colorOf('h')));
function record() {
  const all = store.get('rec') || {}, k = recKey(), e = all[k] || { w: 0, l: 0, d: 0, run: 0 };
  const first = G.mode === 'duo' ? colorOf('h') : mine(), res = !G.over.winner ? 'd' : G.over.winner === first ? 'w' : 'l';
  if (e.gid === G.gid) {                       // 무르고 다시 끝낸 판은 고쳐 적는다
    if (e.res === res) return line(k, e);
    e[e.res]--; e.run = e.prev;
  }
  e.gid = G.gid; e.res = res; e.prev = e.run; e[res]++;
  e.run = res === 'd' ? 0 : res === 'w' ? Math.max(0, e.run) + 1 : Math.min(0, e.run) - 1;
  all[k] = e; store.set('rec', all);
  return line(k, e);
}
function line(k, e) {
  const [m, a, b] = k.split(':'), me = m === 'duo' ? a : tidy(cfg.name) || '나', foe = m === 'ai' ? 'AI ' + LEVEL[a] : m === 'duo' ? b : a;
  const run = Math.abs(e.run) > 1 ? ` · ${e.run > 0 ? me : foe} ${Math.abs(e.run)}연승` : '';
  return `${me} ${e.w}승 · ${foe} ${e.l}승${e.d ? ` · 무 ${e.d}` : ''}${run}`;
}
const recLines = () => Object.entries(store.get('rec') || {}).map(([k, e]) => line(k, e));
function rows(lines) {
  const d = document.createElement('div');
  d.className = 'rec';
  lines.forEach(t => { const q = document.createElement('div'); q.textContent = t; d.append(q); });
  return d;
}

/* 복기 */
function review(n) {
  G.view = Math.max(0, Math.min(G.moves.length, n));
  pending = null; marked = []; unnote();
  const v = G.view, who = v && sides().list[v - 1], r = $('rev');
  r.max = G.moves.length; r.value = v;
  let txt = v ? `${v}/${G.moves.length}수 · ${nameOf(who)}` : '시작';
  if (v) {
    const p = G.moves[v - 1], t = O.threats(G.moves.slice(0, v), G.opts, who).filter(t => t.cells.some(q => q[0] === p[0] && q[1] === p[1]));
    if (v === G.moves.length && G.over && G.over.line) txt += ' · 5개 완성';
    else if (t.length > 1) txt += ` · ${t[0].kind}-${t[1].kind} 공격`;
    else if (t.length) txt += t[0].kind === 4 ? ' · 4를 만듦' : ' · 열린 3을 만듦';
    if (!visible(p, 40)) moveTo(p[0], p[1], Math.max(cam.s, 26));
  }
  $('revtext').textContent = txt;
  $('rev-prev').disabled = !v; $('rev-next').disabled = v === G.moves.length;
  refresh();
}
$('rev').oninput = () => review(+$('rev').value);
$('rev-prev').onclick = () => review(G.view - 1);
$('rev-next').onclick = () => review(G.view + 1);
$('rev-end').onclick = () => { G.view = null; refresh(); result(); };

function goSee(pts) {
  marked = pts.length <= 4 && pts.length > 2 ? pts : [];
  frame(pts, 5, Math.max(30, Math.min(40, cam.s)));
}
// 상대가 둔 수로 화면을 옮기고, 외딴 곳이면 알린다
function follow() {
  const m = G.moves, p = m[m.length - 1], old = { ...cam };
  const far = m.length > 1 ? Math.min(...m.slice(0, -1).map(q => Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])))) : 0;
  const pad = Math.min(56, W / 6);
  if (!visible(p, pad) || cam.s < 18) moveTo(p[0], p[1], Math.max(cam.s, 30));
  if (far >= 7) note(`${nameOf(lastSide())}: ${far}칸 떨어진 곳에 뒀어요`, { id: 'far', label: '돌아가기', act: () => moveTo(old.x, old.y, old.s) });
  if (!G.over && cfg.warn !== 'off') setTimeout(() => {
    if (!G || G.moves.length !== m.length) return;
    const t = warnings().find(t => !t.cells.every(q => visible(q)));
    if (t) note(`화면 밖에 상대의 ${t.kind === 4 ? '4가' : '열린 3이'} 있어요`, { id: 'warn', hot: true, label: '보기', act: () => goSee(t.cells) });
  }, calm ? 60 : 520);
}
function finish() {
  const o = G.over;
  store.set('save', null);
  G.recText = record();
  endSound(o);
  if (o.line) {
    // 결과 창이 아래에 뜨므로 이긴 줄을 화면 위쪽에 놓는다
    const l = o.line, a = l[0], b = l[l.length - 1], s = Math.max(18, Math.min(40, cam.s));
    moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + H * 0.24 / s, s);
  }
  unnote();
  setTimeout(() => { if (G && G.over === o) result(); }, calm ? 200 : 1000);
}
function result() {
  const o = G.over;
  const title = !o.winner ? '비겼어요' : G.mode === 'duo' ? nameOf(o.winner) + ' 승리' : o.winner === mine() ? '이겼어요' : '졌어요';
  ask(title, `${o.why ? o.why + ', ' : ''}${G.moves.length}수`, [
    [net && net.st.again === other(net.role) ? '상대가 기다려요, 다시 하기' : '다시 하기', 'red', again], G.opts.review ? ['복기', 'dark', () => review(G.moves.length)] : ['판 살펴보기', 'dark'], ['처음 화면', 'dark', leave]], G.recText ? rows([G.recText]) : null, 'low');
}
const reseed = o => (o.seed ? { ...o, seed: 1 + Math.floor(Math.random() * 1e9) } : o);   // 새 판마다 막힌 칸을 바꾼다
function again() {
  if (net) {
    if (net.st.again === other(net.role)) return net.send({ moves: [], black: G.opts.hand || other(net.st.black), opts: reseed(G.opts), undo: null, resign: null, late: null, free: 0, again: null, game: net.st.game + 1 });
    net.want = true;
    net.send({ again: net.role });
    return note('상대가 누르면 새 판이 시작돼요', { id: 'again' });
  }
  begin({ ...G, opts: reseed(G.opts), moves: [], gid: 0, hint: 0, free: 0, late: 0, black: G.mode === 'duo' && !G.opts.hand ? other(G.black) : G.black });
}
const WHY = { ban33: '쌍삼 자리라 둘 수 없어요', five: '찬스로는 5개를 완성할 수 없어요', blocked: '막힌 칸이에요' };
function commit(q) {
  const why = O.illegal(G.moves, G.opts, q[0], q[1], armed), p = armed ? [q[0], q[1], 1] : [q[0], q[1]];
  if (why) { if (WHY[why]) note(WHY[why], { ms: 2200 }); return; }
  pending = null; marked = []; armed = false; unnote();
  click(turn());
  if (p[2]) note('찬스! 한 수 더 두세요', { ms: 2500 });
  if (net) return net.send({ moves: [...G.moves, p], undo: null });
  G.moves = [...G.moves, p];
  after();
}
function after() {
  judge();
  if (G.over) { refresh(); return finish(); }
  save();
  if (G.mode === 'ai' && turn() !== G.human) aiMove();
  refresh();
}
const save = () => { if (!net && !G.over) store.set('save', { mode: G.mode, opts: G.opts, moves: G.moves, level: G.level, human: G.human, black: G.black, gid: G.gid, hint: G.hint, free: G.free }); };

let worker = null, job = 0;
// 워커에서 한 차례를 계산한다. 그 사이 판이 바뀌면(job 증가) 결과를 버린다
function compute(level, done) {
  const id = ++job, args = { id, moves: G.moves, opts: G.opts, level };
  const got = v => { if (id === job && G) done(v); };
  const local = () => setTimeout(() => { if (id === job && G) got(O.turn(args.moves, args.opts, level)); }, 30);
  try {
    worker ||= new Worker('engine.js');
    worker.onmessage = e => { if (e.data.id === id) got(e.data.played); };
    worker.onerror = () => { worker = { postMessage: () => worker.run() }; worker.run = local; local(); };
    worker.run = local;
    worker.postMessage(args);
  } catch { worker = null; local(); }
}
function aiMove() {
  busy = true;
  const t0 = Date.now();
  compute(G.level, played => {
    const id = job;
    if (!played) { busy = false; G.over = { winner: 0 }; refresh(); return finish(); }
    const step = i => setTimeout(() => {
      if (id !== job || !G) return;
      const last = i === played.length - 1;
      if (last) busy = false;
      G.moves = [...G.moves, played[i]]; click(lastSide());
      if (!last) { note(nameOf(3 - G.human) + ': 찬스! 두 수를 둬요', { id: 'ch', ms: 3500 }); save(); refresh(); follow(); return step(i + 1); }
      after(); if (!G.over) follow();
    }, i ? 800 : Math.max(0, 450 - (Date.now() - t0)));
    step(0);
  });
}

// 휴대폰의 뒤로 가기가 페이지를 떠나지 않고 처음 화면으로 오게 한다
const bare = () => location.pathname + location.search;
function setHash(h) { try { history.replaceState(history.state, '', bare() + h); } catch {} }
function pushGame() {
  if (history.state && history.state.game) return;
  const h = net ? '#' + net.role + '-' + net.code : '';
  try { history.replaceState(null, '', bare()); history.pushState({ game: 1 }, '', bare() + h); } catch {}
}
addEventListener('popstate', () => {
  if (!G || (history.state && history.state.game)) return;
  const m = INVITE.exec(location.hash);
  if (m && !(net && net.code === m[2])) return;      // 다른 초대 링크로 이동한 경우
  if ($('dlg').open) { $('dlg').close(); return pushGame(); }
  if (net && !G.over && G.moves.length) { pushGame(); $('back').click(); } else leave();
});
function show(game) {
  $('home').hidden = game; $('game').hidden = !game;
  if (game) pushGame();
  if (game) size();
}
function begin(g) {
  job++; busy = false; pending = null; marked = []; armed = false; unnote();
  G = { black: 'h', hint: 0, free: 0, late: 0, ...g, over: null, view: null };
  G.gid ||= Date.now() + Math.floor(Math.random() * 1e6);
  show(true); home(true);
  if (G.moves.length) { const p = G.moves[G.moves.length - 1]; if (!G.opts.size) { cam.x = p[0]; cam.y = p[1]; } }
  if (!net) after(); else { judge(); refresh(); }
}
function leave() {
  job++; busy = false; armed = false; unnote();
  if (net) net.close();
  G = null; net = null; pending = null;
  if (location.hash) setHash('');
  $('name').value = cfg.name; $('name2').value = cfg.name2; $('emos').hidden = true;
  show(false); setupHome();
}

/* ---------- 입력 ---------- */
const ptr = new Map();
let moved = 0, multi = false;
const local = e => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
function zoom(k, X, Y) {
  const wx = cam.x + (X - W / 2) / cam.s, wy = cam.y + (Y - H / 2) / cam.s;
  cam.s *= k; clampCam();
  cam.x = wx - (X - W / 2) / cam.s; cam.y = wy - (Y - H / 2) / cam.s;
  clampCam(); redraw();
}
cv.onpointerdown = e => {
  try { cv.setPointerCapture(e.pointerId); } catch {}
  cancelAnimationFrame(anim);
  if (!ptr.size) { moved = 0; multi = false; }
  ptr.set(e.pointerId, local(e));
  if (ptr.size > 1) multi = true;
};
cv.onpointermove = e => {
  const a = ptr.get(e.pointerId);
  if (!a || !G) return;
  const b = local(e);
  if (ptr.size === 1) {
    moved += Math.hypot(b.x - a.x, b.y - a.y);
    if (moved > 9 || multi) { cam.x -= (b.x - a.x) / cam.s; cam.y -= (b.y - a.y) / cam.s; clampCam(); redraw(); }
  } else if (ptr.size === 2) {
    const o = [...ptr].find(([i]) => i !== e.pointerId)[1];
    cam.x -= (b.x - a.x) / 2 / cam.s; cam.y -= (b.y - a.y) / 2 / cam.s;
    zoom(Math.hypot(b.x - o.x, b.y - o.y) / Math.max(1, Math.hypot(a.x - o.x, a.y - o.y)), (b.x + o.x) / 2, (b.y + o.y) / 2);
  }
  ptr.set(e.pointerId, b);
};
cv.onpointerup = cv.onpointercancel = e => {
  const p = ptr.get(e.pointerId);
  ptr.delete(e.pointerId);
  if (p && e.type === 'pointerup' && !multi && moved <= 9 && !ptr.size) tap(p);
};
cv.addEventListener('wheel', e => { e.preventDefault(); const p = local(e); zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y); }, { passive: false });
function tap(p) {
  if (!myTurn()) return;
  const c = [Math.round(cam.x + (p.x - W / 2) / cam.s), Math.round(cam.y + (p.y - H / 2) / cam.s)].map(v => v + 0);
  // 너무 축소된 상태에서는 잘못 두기 쉬우니 먼저 확대한다
  if (cam.s < 16) { moveTo(c[0], c[1], 32); return; }
  choose(c);
}
function choose(c) {
  const why = O.illegal(G.moves, G.opts, c[0], c[1], armed);
  if (why) { pending = null; if (WHY[why]) note(WHY[why], { ms: 2200 }); return refresh(); }
  if (!cfg.confirm || (pending && pending[0] === c[0] && pending[1] === c[1])) return commit(c);
  pending = c; unnote('n'); refresh();
}
cv.onkeydown = e => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!myTurn()) return;
  if (d) {
    e.preventDefault();
    const b = pending || [Math.round(cam.x), Math.round(cam.y)], q = pending ? [b[0] + d[0], b[1] + d[1]] : b;
    if (!O.inside(G.opts.size, ...q)) return;
    pending = q; if (!visible(q, 40)) moveTo(q[0], q[1]); refresh();
  } else if (e.key === 'Enter' && pending) commit(pending);
};
$('place').onclick = () => { if (G.over) result(); else if (pending && myTurn()) commit(pending); };
$('last').onclick = () => { const p = G.moves[G.moves.length - 1]; moveTo(p[0], p[1], Math.max(cam.s, 30)); };
$('fit').onclick = () => (G.opts.size ? home() : frame(G.moves));
$('undo').onclick = () => {
  if (!canUndo()) return;
  if (net && !G.opts.hand) { net.send({ undo: net.role }); return note('상대에게 무르기를 부탁했어요', { ms: 2500 }); }
  if (net) return net.send({ moves: back(mine()), free: G.free + 1 });
  G.moves = G.opts.hand ? back(1) : G.mode === 'ai' ? back(G.human) : G.moves.slice(0, -1);
  if (G.opts.hand) G.free++;
  G.late = 0; pending = null; armed = false; marked = []; unnote(); after();
};
$('back').onclick = () => {
  if (net && !G.over && G.moves.length) ask('방에서 나갈까요?', '판은 남아 있어서 처음 화면에서 이어 할 수 있어요.', [['나가기', 'red', leave], ['계속 두기', 'dark']]);
  else leave();
};
$('menu').onclick = () => {
  const b = document.createElement('div');
  b.style.cssText = 'display:grid;gap:10px';
  b.append($('t-menu').content.cloneNode(true));
  const q = s => b.querySelector(s);
  q('#set-confirm').checked = cfg.confirm; q('#set-sound').checked = cfg.sound; q('#w-' + cfg.warn).checked = true;
  b.onchange = () => {
    cfg.confirm = q('#set-confirm').checked; cfg.sound = q('#set-sound').checked; cfg.warn = q('[name=warn]:checked').value;
    store.set('cfg', cfg); refresh();
  };
  const acts = [];
  if (net) acts.push(['초대 링크 보기', 'dark', invite]);
  if (net && !G.over && net.st.joined) acts.push(['기권', 'dark', () => ask('기권할까요?', '이 판은 상대의 승리로 끝나요.', [['기권하기', 'red', () => { if (G && !G.over) net.send({ resign: net.role, undo: null }); }], ['계속 두기', 'dark']])]);
  if (!net) acts.push(['새 판', 'dark', () => (G.moves.length && !G.over ? ask('새 판을 시작할까요?', '지금 두던 판은 지워져요.', [['새 판 시작', 'red', again], ['계속 두기', 'dark']]) : again())]);
  if (G.mode !== 'ai' || cfg.name) acts.push(['이름 바꾸기', 'dark', askName]);
  acts.push(['닫기', 'light']);
  ask('메뉴', rules(G.opts), acts, b);
};

// 이름 묻기: 온라인은 내 이름, 한 폰은 두 사람 이름
function askName() {
  const box = document.createElement('div'), duo = G && G.mode === 'duo';
  box.className = 'names';
  (duo ? ['name', 'name2'] : ['name']).forEach((k, i) => {
    const e = document.createElement('input');
    e.id = 'ask-' + k; e.maxLength = 8; e.autocomplete = 'off'; e.value = cfg[k]; e.placeholder = duo ? ['첫째', '둘째'][i] : '이름이나 애칭';
    e.setAttribute('aria-label', duo ? ['첫 번째 사람 이름', '두 번째 사람 이름'][i] : '내 이름');
    box.append(e);
  });
  ask(duo ? '두 사람의 이름' : '이름을 알려주세요', duo ? '' : '상대 화면에 보여요. 8자까지예요.', [['확인', 'red', () => {
    box.querySelectorAll('input').forEach(e => { cfg[e.id.slice(4)] = tidy(e.value); });
    store.set('cfg', cfg);
    if (net) net.tell('name', cfg.name, true);
    if (G) refresh();
  }], ['나중에', 'dark']], box);
}

/* 이모티콘 */
const EMO = ['😂', '👍', '😱', '😭', '😎', '❤️', '빨리!', '아깝다'];
let emoAt = 0;
$('emoji').onclick = () => { const r = $('emos'); r.hidden = !r.hidden; };
$('emos').append(...EMO.map((t, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = t;
  b.onclick = () => {
    $('emos').hidden = true;
    if (!net || Date.now() - emoAt < 900) return;
    emoAt = Date.now();
    net.tell('say', { i, id: newCode() }, false); bubble(i, true);
  };
  return b;
}));
function bubble(i, own) {
  const b = document.createElement('div');
  b.className = 'bubble' + (own ? ' own' : ''); b.textContent = EMO[i];
  $('stage').querySelectorAll('.bubble' + (own ? '.own' : ':not(.own)')).forEach(e => e.remove());
  $('stage').append(b);
  if (!own) play('black', 1.6, 0.6);
  setTimeout(() => b.remove(), 2800);
}

/* ---------- 온라인 ---------- */
// 판 전체를 공개 MQTT 중계 서버의 방 주제에 보관(retain)한다. 폰이 잠겼다 돌아와도 이어진다.
// 서버 둘에 함께 보내고, seq가 가장 큰 상태를 따른다.
const lan = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('broker');
const BROKERS = lan ? [lan] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const CODE = /^[a-z2-9]{12}$/, INVITE = /^#([hg])-([a-z2-9]{12})$/;
const newCode = () => [...crypto.getRandomValues(new Uint8Array(12))].map(v => 'abcdefghjkmnpqrstuvwxyz23456789'[v % 31]).join('');

// 밖에서 온 상태는 모두 검사한다
function clean(s) {
  if (!s || typeof s !== 'object' || !Number.isSafeInteger(s.seq) || s.seq < 1 || !Array.isArray(s.moves) || s.moves.length > 3000) return null;
  const role = v => (v === 'h' || v === 'g' ? v : null), q = s.opts || {}, seen = new Set(), used = new Set();
  const opts = { size: q.size === 15 ? 15 : 0, ban33: !!q.ban33, sec: [15, 30, 60].includes(q.sec) ? q.sec : 0, seed: Number.isSafeInteger(q.seed) && q.seed > 0 ? q.seed : 0,
    chance: !!q.chance, hand: role(q.hand), banW: !!role(q.hand), emoji: !!q.emoji, review: !!q.review };
  let c = 1;
  for (const m of s.moves) {
    if (!Array.isArray(m) || m.length < 2 || m.length > 3 || !O.open(opts, m[0], m[1]) || seen.has(O.key(m[0], m[1]))) return null;
    if (m.length === 3 && (m[2] !== 1 || !opts.chance || used.has(c))) return null;
    seen.add(O.key(m[0], m[1]));
    if (m[2]) used.add(c); else c = 3 - c;
  }
  return { seq: s.seq, opts, moves: s.moves, late: role(s.late), free: Number.isSafeInteger(s.free) && s.free > 0 ? Math.min(s.free, FREE) : 0, black: role(s.black) || 'h', game: Number.isSafeInteger(s.game) ? s.game : 1,
    undo: role(s.undo), resign: role(s.resign), joined: !!s.joined, no: role(s.no), again: role(s.again) };
}
// 공개 서버를 지나므로 방 코드에서 만든 열쇠로 암호화한다. 주제 이름도 코드에서 만든 해시라 서버는 코드를 모른다
const utf = new TextEncoder(), b64 = u => btoa(String.fromCharCode(...u)), un64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function vault(code) {
  const hash = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', utf.encode(t + code)));
  const key = await crypto.subtle.importKey('raw', await hash('omok key '), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    topic: [...(await hash('omok topic ')).slice(0, 16)].map(v => v.toString(16).padStart(2, '0')).join(''),
    async seal(v) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), d = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf.encode(JSON.stringify(v))));
      let t = '';
      for (let i = 0; i < d.length; i += 3000) t += b64(d.subarray(i, i + 3000));
      return b64(iv) + '.' + t;
    },
    async open(t) {
      const [iv, d] = t.split('.');
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv) }, key, un64(d))));
    }
  };
}
const newer = (a, b) => !b || a.seq > b.seq || (a.seq === b.seq && JSON.stringify(a) > JSON.stringify(b));

let lib = null;
const loadLib = () => lib ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'vendor/mqtt.min.js'; s.onload = () => ok(window.mqtt); s.onerror = () => { lib = null; no(); };
  document.head.append(s);
});

async function enter(code, role, fresh) {
  const saved = store.get('room');
  let base = '', box = null, line = Promise.resolve();
  // 보낸 순서가 바뀌지 않게 한 줄로 세운다
  const post = (topic, v, retain, only) => { line = line.then(async () => {
    if (!box) return;
    const t = await box.seal(v);
    (only ? [only] : me.clients).forEach(c => { if (c.connected) c.publish(base + topic, t, { qos: 1, retain }); });
  }).catch(() => {}); };
  const me = net = {
    code, role, peer: false, names: (saved && saved.code === code && saved.names) || {}, heard: '', want: false, clients: [], seen: {}, timers: [],
    st: clean(fresh) || (saved && saved.code === code && clean(saved.st)) || null,
    // 바뀐 부분만 받아 다음 상태를 만들고 알린다
    send(part) {
      const st = clean({ ...me.st, no: null, ...part, seq: me.st.seq + 1 });
      me.take(st, true); me.push();
    },
    push(only) { post('state', me.st, true, only); },
    tell(kind, v, retain, only) { post(kind + '/' + role, v, retain, only); },
    keep() { store.set('room', { code, role, st: me.st, names: me.names }); },
    take(st, own) {
      const old = me.st;
      me.st = st;
      me.keep();
      sync(old, st, own);
    },
    close() {
      me.dead = true; me.timers.forEach(clearInterval);
      me.clients.forEach(c => { if (c.connected) c.publish(base + 'on/' + role, '0', { qos: 1, retain: true }); c.end(false); });
    }
  };
  setHash('#' + role + '-' + code);
  const start = () => begin({ mode: 'net', opts: me.st.opts, moves: me.st.moves, free: me.st.free, gid: code + me.st.game });
  if (me.st) { start(); if (G.over) { G.recText = record(); result(); } }
  else { G = null; show(false); }
  const wait = () => ask('방에 들어가는 중', '상대의 판을 불러오고 있어요.', [['취소', 'dark', leave]]);
  if (!me.st) wait(); else if (!me.st.joined) invite();
  let mqtt;
  try { mqtt = await loadLib(); box = await vault(code); base = 'omok/v2/' + box.topic + '/'; } catch { if (!me.dead) offline(); return; }
  if (me.dead) return;
  me.timers.push(setTimeout(() => {
    if (me.dead) return;
    if (!me.clients.some(c => c.connected)) offline();
    else if (!me.st) ask('방을 찾지 못했어요', '초대 코드를 확인하거나, 방을 만든 쪽의 화면이 켜져 있는지 확인해 주세요.', [['계속 기다리기', 'red', wait], ['처음 화면', 'dark', leave]]);
  }, 12000));
  for (const url of BROKERS) {
    const c = mqtt.connect(url, { clientId: 'omok' + newCode(), keepalive: 25, reconnectPeriod: 2500, connectTimeout: 9000, queueQoSZero: false,
      will: { topic: base + 'on/' + role, payload: '0', qos: 1, retain: true } });
    me.clients.push(c);
    let got = false;
    c.on('connect', () => {
      if (me.dead) return;
      unnote('off'); got = false;
      c.subscribe(['state', 'on/' + other(role), 'name/' + other(role), 'say/' + other(role)].map(t => base + t), { qos: 1 });
      me.tell('name', tidy(cfg.name), true, c);
      c.publish(base + 'on/' + role, '1', { qos: 1, retain: true });
      // 서버에 보관된 판이 없으면 이쪽 기록으로 되살린다
      setTimeout(() => { if (!got && !me.dead && me.st && c.connected) me.push(c); }, 1500);
    });
    c.on('message', async (topic, buf) => {
      if (me.dead) return;
      const text = buf.toString();
      if (topic === base + 'on/' + other(role)) {
        me.seen[url] = text === '1';
        me.peer = Object.values(me.seen).some(Boolean);
        if (G) refresh();
        return;
      }
      if (topic === base + 'state') got = true;
      let v = null;
      try { v = await box.open(text); } catch { return; }
      if (me.dead) return;
      if (topic === base + 'name/' + other(role)) {
        me.names[other(role)] = tidy(v);
        if (me.st) me.keep();
        if (G) refresh();
        return;
      }
      if (topic === base + 'say/' + other(role)) {
        if (!v || v.id === me.heard || !EMO[v.i] || !G || !G.opts.emoji) return;
        me.heard = v.id;
        return bubble(v.i, false);
      }
      const st = clean(v);
      if (!st) return;
      if (newer(st, me.st)) {
        const first = !me.st;
        me.take(st);
        if (first && $('dlg').open) $('dlg').close();
      } else if (newer(me.st, st)) me.push(c);
      if (role === 'g' && !me.st.joined) { me.send({ joined: true }); if (!cfg.name) askName(); else note(rules(me.st.opts), { ms: 4000 }); }
    });
    c.on('close', () => { delete me.seen[url]; if (!me.dead && G && !me.clients.some(c => c.connected)) { me.peer = false; refresh(); note('연결이 끊겨 다시 잇는 중이에요', { id: 'off' }); } });
    c.on('error', () => {});
  }
}
function offline() {
  ask('연결하지 못했어요', '인터넷 연결을 확인해 주세요. 회사나 공용 와이파이라면 모바일 데이터로 바꿔 보세요.', [['다시 시도', 'red', () => { const n = net; n.close(); enter(n.code, n.role, n.st); }], ['처음 화면', 'dark', leave]]);
}
// 새 상태를 화면에 반영
function sync(old, st, own) {
  if (!old || !G || old.game !== st.game) {
    if ($('dlg').open) $('dlg').close();
    net.want = false;
    begin({ mode: 'net', opts: st.opts, moves: st.moves, free: st.free, gid: net.code + st.game });
    if (old && !own) note(mine() === 1 ? '새 판이에요. 내가 흑이에요' : '새 판이에요. 내가 백이에요', { ms: 3000 });
    if (G.over) finish();
    return;
  }
  const was = !!G.over, n = G.moves.length;
  if (JSON.stringify(G.moves) !== JSON.stringify(st.moves)) G.moves = st.moves;
  G.opts = st.opts; G.free = st.free;
  judge();
  if (st.moves.length !== n) { pending = null; marked = []; armed = false; }
  if (!old.joined && st.joined) { if ($('dlg').open) $('dlg').close(); if (!own) note(foeName() === '상대' ? '상대가 들어왔어요' : foeName() + ' 들어왔어요', { ms: 3000 }); }
  if (st.moves.length > n && !own) { unnote(); click(lastSide()); if (st.moves[n][2]) note(foeName() + ': 찬스! 두 수를 둬요', { id: 'ch', ms: 3500 }); if (!G.over) follow(); }
  if (st.moves.length < n) { unnote(); note('한 수 물렀어요', { ms: 2500 }); }
  if (st.no === net.role && old.no !== st.no) note('상대가 무르기를 거절했어요', { ms: 3000 });
  if (old.undo && !st.undo && old.undo !== net.role && $('dlg').open) $('dlg').close();
  refresh();
  if (st.undo === other(net.role) && old.undo !== st.undo) undoAsk();
  if (G.over && !was) finish();
  if (G.over && st.again === other(net.role) && old.again !== st.again) {
    if (net.want) return again();
    if (was && !$('dlg').open) note('상대가 다시 하자고 해요', { id: 'again', label: '다시 하기', act: again });
    else if (was) result();
  }
}
function undoAsk() {
  const who = net.st.undo;
  ask('상대가 무르기를 부탁했어요', '받아 주면 상대가 다시 둘 차례가 돼요.', [
    ['받아 주기', 'red', () => {
      if (!net || net.st.undo !== who) return;
      net.send({ moves: back(colorOf(who)), undo: null });
    }],
    ['거절', 'dark', () => { if (net && net.st.undo === who) net.send({ undo: null, no: who }); }]]);
}
const inviteUrl = () => location.origin + location.pathname + location.search + '#' + other(net.role) + '-' + net.code;
function invite() {
  const o = document.createElement('output');
  o.textContent = net.code;
  const copy = async b => { try { await navigator.clipboard.writeText(inviteUrl()); b.textContent = '복사했어요'; } catch { o.textContent = inviteUrl(); o.style.fontSize = '15px'; o.style.overflowWrap = 'anywhere'; b.textContent = '위 링크를 길게 눌러 복사하세요'; } };
  const acts = [];
  if (navigator.share) acts.push(['초대 링크 보내기', 'red', () => navigator.share({ title: '오목', text: '오목 한 판 두실래요?', url: inviteUrl() }).catch(() => {}), true]);
  acts.push(['링크 복사', navigator.share ? 'dark' : 'red', copy, true], [net.st.joined ? '닫기' : '판 보며 기다리기', 'dark']);
  ask('상대를 초대하세요', net.st.joined ? '이 링크로 상대가 다시 들어올 수 있어요.' : '카카오톡 등으로 링크를 보내세요. 상대가 열면 바로 시작돼요.', acts, o);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && net) net.clients.forEach(c => { if (!c.connected) c.reconnect(); });
});
$('dlg').addEventListener('cancel', e => { if (net && !net.st || net && net.st && net.st.undo === other(net.role)) e.preventDefault(); });

/* ---------- 처음 화면 ---------- */
const form = $('setup'), embedded = !!window.claude || /claudeusercontent|claude\.ai/.test(location.hostname);
function setupHome() {
  const m = form.mode.value, off = m === 'net' && embedded;
  document.querySelectorAll('.for-ai').forEach(e => { e.hidden = m !== 'ai'; });
  document.querySelectorAll('.for-two').forEach(e => { e.hidden = m === 'ai'; });
  document.querySelectorAll('.for-duo').forEach(e => { e.hidden = m !== 'duo'; });
  $('emo-row').hidden = m !== 'net';
  $('name').placeholder = m === 'duo' ? '첫째 이름' : '내 이름이나 애칭';
  $('hd-h').nextElementSibling.textContent = (tidy(cfg.name) || (m === 'duo' ? '첫째' : '나')) + '에게';
  $('hd-g').nextElementSibling.textContent = (m === 'duo' && tidy(cfg.name2) || (m === 'duo' ? '둘째' : '상대')) + '에게';
  const o = options();
  $('sum').textContent = [o.sec && o.sec + '초', o.seed && '막힌 칸', o.chance && '두 수 찬스', o.hand && '실력 맞추기', o.ban33 && '쌍삼 금지'].filter(Boolean).join(', ');
  $('sp-note').textContent = o.seed ? '판 곳곳에 돌을 놓을 수 없는 칸이 있어요. 판마다 바뀌어요.' : o.chance ? '판마다 한 번, 7번째 수부터 두 수를 이어서 둘 수 있어요. 찬스로 5개를 완성할 수는 없어요.' : '';
  $('hd-note').textContent = o.hand ? '약한 쪽이 늘 먼저 두고 무르기 3번을 바로 쓸 수 있어요. 상대는 무르기가 없고 쌍삼도 금지예요.' : '';
  $('recs').hidden = !recLines().length;
  $('joinrow').hidden = m !== 'net' || off;
  $('netnote').hidden = !off;
  $('start').textContent = m === 'net' ? '방 만들기' : '시작';
  $('start').disabled = off;
  const s = store.get('save'), r = store.get('room'), b = $('resume');
  if (r && !embedded && CODE.test(r.code)) { b.hidden = false; b.textContent = '온라인 방 이어 하기'; b.onclick = () => enter(r.code, r.role === 'g' ? 'g' : 'h'); }
  else b.hidden = true;
  if (s && Array.isArray(s.moves) && s.moves.length && (b.hidden || m !== 'net')) {
    b.hidden = false; b.textContent = `하던 판 이어 하기 (${s.mode === 'ai' ? 'AI' : '둘이'}, ${s.moves.length}수)`; b.onclick = () => begin(s);
  }
}
const RADIO = ['mode', 'size', 'level', 'human', 'sec', 'special', 'hand'], CHECK = ['ban33', 'review', 'emoji'];
function options() {
  const m = form.mode.value, hand = m !== 'ai' && form.hand.value || null, sp = form.special.value;
  return { size: +form.size.value, ban33: form.ban33.checked, sec: +form.sec.value, seed: sp === 'block' ? 1 + Math.floor(Math.random() * 1e9) : 0, chance: sp === 'chance',
    hand, banW: !!hand, emoji: m === 'net' && form.emoji.checked, review: form.review.checked };
}
form.onchange = () => {
  store.set('form', Object.fromEntries([...RADIO.map(k => [k, form[k].value]), ...CHECK.map(k => [k, form[k].checked])]));
  cfg.name = tidy($('name').value); cfg.name2 = tidy($('name2').value); store.set('cfg', cfg);
  setupHome();
};
$('recs').onclick = () => ask('전적', '이 폰에서 둔 판을 모았어요.', [['닫기', 'light'], ['전적 지우기', 'dark', () => ask('전적을 모두 지울까요?', '되돌릴 수 없어요.', [['지우기', 'red', () => { store.set('rec', null); setupHome(); }], ['그대로 두기', 'dark']])]], rows(recLines()));
form.onsubmit = e => {
  e.preventDefault();
  if (document.activeElement === $('code')) return $('join').click();
  form.onchange();
  const opts = options(), mode = form.mode.value;
  if (mode === 'net') { if (!embedded) enter(newCode(), 'h', { seq: 1, opts, moves: [], black: opts.hand || 'h', game: 1 }); }
  else begin({ mode, opts, moves: [], level: +form.level.value, human: +form.human.value, black: opts.hand || 'h' });
};
$('join').onclick = () => {
  const c = $('code').value.trim().toLowerCase().replace(/^.*#[hg]-/, '');
  if (CODE.test(c)) enter(c, 'g');
  else ask('코드를 확인해 주세요', '초대 코드는 영문과 숫자 12자리예요.', [['확인', 'light']]);
};
function route() {
  const m = INVITE.exec(location.hash);
  if (!m || embedded || (net && net.code === m[2])) return;
  if (net) net.close();
  enter(m[2], m[1]);
}
addEventListener('hashchange', route);
const f = store.get('form');
if (f) { for (const k of RADIO) if (f[k] != null) form[k].value = f[k]; for (const k of CHECK) if (f[k] != null) form[k].checked = f[k]; }
$('name').value = cfg.name; $('name2').value = cfg.name2;
setupHome();
route();
window.__omok = { get G() { return G; }, get net() { return net; }, cam, redraw, clips, clock, get ac() { return ac; } };   // 테스트용
}
