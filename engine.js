// 오목 규칙과 AI. 브라우저(window.Omok), 웹 워커, Node 어디서나 동작한다.
// 수순은 [[x, y], ...]이며 흑(1)부터 번갈아 둔다. [x, y, 1]은 찬스: 같은 쪽이 한 번 더 둔다.
// opts: { size: 0(무한판) | 15, ban33: 쌍삼 금지, banW: 백만 쌍삼 금지, seed: 0이 아니면 막힌 칸이 있는 판 }
(function (root) {
  'use strict';
  const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];
  const LIMIT = 1e6;                       // 좌표 안전 한계(사실상 무한)
  const key = (x, y) => x + ',' + y;
  const inside = (size, x, y) => Number.isInteger(x) && Number.isInteger(y) &&
    (size ? x >= 0 && y >= 0 && x < size && y < size : Math.abs(x) < LIMIT && Math.abs(y) < LIMIT);

  // 막힌 칸은 저장하지 않고 seed로 계산한다. 그래서 무한판 어디에나 있고, 온라인 양쪽이 같다
  function blocked(opts, x, y) {
    if (!opts.seed) return false;
    const mid = opts.size >> 1;
    if (Math.abs(x - mid) <= 1 && Math.abs(y - mid) <= 1) return false;
    let h = Math.imul(x + 1000003, 374761393) ^ Math.imul(y + 2000003, 668265263) ^ Math.imul(opts.seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    h = Math.imul(h ^ (h >>> 16), 2246822519);
    return ((h ^ (h >>> 13)) >>> 0) % 22 === 0;
  }
  const open = (opts, x, y) => inside(opts.size, x, y) && !blocked(opts, x, y);
  const bans = (opts, c) => !!(opts.ban33 || (opts.banW && c === 2));

  // 각 수를 둔 쪽과, 다음에 둘 쪽(next)
  function sides(moves) {
    const list = [];
    let c = 1;
    for (const m of moves) { list.push(c); if (!m[2]) c = 3 - c; }
    return { list, next: c, mid: moves.length > 0 && !!moves[moves.length - 1][2] };
  }
  const usedChance = (moves, c) => { const { list } = sides(moves); return moves.some((m, i) => m[2] && list[i] === c); };

  function toMap(moves) {
    const m = new Map(), { list } = sides(moves);
    moves.forEach(([x, y], i) => m.set(key(x, y), list[i]));
    return m;
  }

  // (x, y)를 지나는 5개 이상의 줄. 없으면 null
  function winLine(map, x, y) {
    const c = map.get(key(x, y));
    if (!c) return null;
    for (const [dx, dy] of DIRS) {
      const line = [[x, y]];
      for (let i = 1; map.get(key(x + dx * i, y + dy * i)) === c; i++) line.push([x + dx * i, y + dy * i]);
      for (let i = 1; map.get(key(x - dx * i, y - dy * i)) === c; i++) line.unshift([x - dx * i, y - dy * i]);
      if (line.length >= 5) return line;
    }
    return null;
  }

  // (x, y)의 돌이 이 방향에서 열린 3이면 그 돌들을, 아니면 null.
  // 열린 3 = 한 수를 더하면 양쪽이 빈 4가 되는 모양
  function openThree(map, opts, x, y, [dx, dy]) {
    const c = map.get(key(x, y));
    const at = i => {
      const X = x + dx * i, Y = y + dy * i;
      return open(opts, X, Y) ? map.get(key(X, Y)) || 0 : 3;
    };
    for (let f = -4; f <= 4; f++) {
      if (at(f) !== 0) continue;
      const v = i => (i === f ? c : at(i));
      let a = 0, b = 0;
      while (v(a - 1) === c) a--;
      while (v(b + 1) === c) b++;
      if (f < a || f > b || b - a !== 3) continue;
      if (at(a - 1) === 0 && at(b + 1) === 0) {
        const cells = [];
        for (let i = a; i <= b; i++) if (i !== f) cells.push([x + dx * i, y + dy * i]);
        return cells;
      }
    }
    return null;
  }

  // 색 c가 (x, y)에 두면 쌍삼인가 (5가 되는 수는 예외)
  function isDoubleThree(map, opts, x, y, c) {
    const k = key(x, y);
    map.set(k, c);
    let n = 0;
    if (!winLine(map, x, y)) for (const d of DIRS) if (openThree(map, opts, x, y, d)) n++;
    map.delete(k);
    return n >= 2;
  }

  const makesFive = (map, x, y, c) => {
    map.set(key(x, y), c);
    const w = winLine(map, x, y);
    map.delete(key(x, y));
    return !!w;
  };

  // 둘 수 없으면 이유, 둘 수 있으면 null. chance: 이 수로 찬스를 쓰는가 (찬스의 두 수로는 5를 만들 수 없다)
  function illegal(moves, opts, x, y, chance) {
    if (!inside(opts.size, x, y)) return 'outside';
    if (blocked(opts, x, y)) return 'blocked';
    const map = toMap(moves), { next: c, mid } = sides(moves);
    if (map.has(key(x, y))) return 'taken';
    if ((chance || mid) && makesFive(map, x, y, c)) return 'five';
    if (bans(opts, c) && isDoubleThree(map, opts, x, y, c)) return 'ban33';
    return null;
  }

  // 색 c의 위협 목록: 한 수면 5가 되는 4, 그리고 열린 3
  function threats(moves, opts, c) {
    const map = toMap(moves), who = sides(moves).list, out = [], seen = new Set();
    const add = (kind, cells) => {
      const id = kind + cells.map(p => p.join()).join(';');
      if (!seen.has(id)) { seen.add(id); out.push({ kind, cells }); }
    };
    moves.forEach(([x, y], i) => {
      if (who[i] !== c) return;
      for (const d of DIRS) {
        let four = false;
        for (let s = -4; s <= 0; s++) {
          const cells = [];
          let ok = true;
          for (let j = s; j < s + 5; j++) {
            const X = x + d[0] * j, Y = y + d[1] * j, v = map.get(key(X, Y));
            if (v === c) cells.push([X, Y]);
            else if (v || !open(opts, X, Y)) { ok = false; break; }
          }
          if (ok && cells.length === 4) { four = true; add(4, cells); }
        }
        if (!four) { const t = openThree(map, opts, x, y, d); if (t) add(3, t); }
      }
    });
    return out.sort((a, b) => b.kind - a.kind);
  }

  /* ---------- AI ---------- */

  // 무한판에서 돌 사이의 긴 빈 구간을 줄여 작은 배열에 담는다.
  // 구간을 GAP칸은 남기므로 5칸짜리 줄이 서로 다른 무리를 잇는 일은 없다.
  const GAP = 14, PAD = 7;
  function axis(vals) {
    const s = [...new Set(vals)].sort((a, b) => a - b), real = [], pos = new Map();
    for (let i = PAD; i > 0; i--) real.push(s[0] - i);
    s.forEach((v, i) => {
      if (i) {
        const p = s[i - 1], gap = v - p - 1;
        if (gap <= GAP) for (let q = p + 1; q < v; q++) real.push(q);
        else {
          for (let q = 1; q <= GAP / 2; q++) real.push(p + q);
          for (let q = GAP / 2; q >= 1; q--) real.push(v - q);
        }
      }
      pos.set(v, real.length);
      real.push(v);
    });
    for (let i = 1; i <= PAD; i++) real.push(s[s.length - 1] + i);
    return { real, pos };
  }

  const EVAL = [0, 1, 12, 70, 500, 0], ATT = [1, 8, 60, 420, 1e6], DEF = [0, 6, 45, 300, 1e5];
  const WIN = 1e7;

  class Grid {
    constructor(moves, opts) {
      const size = opts.size;
      if (size) {
        const real = [...Array(size).keys()];
        this.ax = this.ay = { real, pos: new Map(real.map(v => [v, v])) };
      } else {
        this.ax = axis(moves.map(m => m[0]));
        this.ay = axis(moves.map(m => m[1]));
      }
      const w = this.w = this.ax.real.length, h = this.h = this.ay.real.length, n = w * h;
      this.b = new Uint8Array(n);
      this.stamp = new Int32Array(n);
      this.tick = 0;
      this.stones = [];
      this.sum = [0, 0, 0];
      this.step = DIRS.map(([dx, dy]) => dx + dy * w);
      // cnt[색][방향][시작칸]: 그 칸에서 시작하는 5칸 창 안의 돌 수
      this.cnt = [null, 1, 2].map(c => c && DIRS.map(() => new Uint8Array(n)));
      this.ok = DIRS.map(([dx, dy]) => {
        const a = new Uint8Array(n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const X = x + dx * 4, Y = y + dy * 4;
          a[y * w + x] = X < w && Y >= 0 && Y < h ? 1 : 0;
        }
        return a;
      });
      if (opts.seed) for (let p = 0; p < n; p++) {
        const [x, y] = this.real(p);
        if (!blocked(opts, x, y)) continue;
        this.b[p] = 3;                     // 막힌 칸이 든 창은 모두 무효
        for (let d = 0; d < 4; d++) for (let k = 0, q = p, lim = this.span(p, d); k <= lim; k++, q -= this.step[d]) this.ok[d][q] = 0;
      }
      const { list } = sides(moves);
      moves.forEach(([x, y], i) => this.put(this.ay.pos.get(y) * w + this.ax.pos.get(x), list[i]));
    }
    real(p) { return [this.ax.real[p % this.w], this.ay.real[(p / this.w) | 0]]; }
    // 칸 p를 포함하는 창이 방향 d에서 시작하는 위치 범위: p - k*step, k = 0..4 (판 안쪽만)
    span(p, d) {
      const x = p % this.w, y = (p / this.w) | 0;
      return d === 0 ? Math.min(4, x) : d === 1 ? Math.min(4, y) : d === 2 ? Math.min(4, x, y) : Math.min(4, x, this.h - 1 - y);
    }
    shift(p, c, by) {
      const me = this.cnt[c], op = this.cnt[3 - c];
      for (let d = 0; d < 4; d++) {
        const st = this.step[d], ok = this.ok[d], m = me[d], o = op[d], lim = this.span(p, d);
        for (let k = 0, s = p; k <= lim; k++, s -= st) {
          if (!ok[s]) continue;
          const a = m[s], b = o[s];
          if (!b) this.sum[c] += EVAL[a + by] - EVAL[a];
          else if (by > 0 && !a) this.sum[3 - c] -= EVAL[b];
          else if (by < 0 && a === 1) this.sum[3 - c] += EVAL[b];
          m[s] = a + by;
        }
      }
    }
    put(p, c) { this.b[p] = c; this.stones.push(p); this.shift(p, c, 1); }
    pop() { const p = this.stones.pop(), c = this.b[p]; this.shift(p, c, -1); this.b[p] = 0; }
    // c가 p에 두는 수의 가치. 1e6 이상이면 승리, 1e5 이상이면 상대의 5를 막는 수
    score(p, c) {
      let v = 0;
      for (let d = 0; d < 4; d++) {
        const st = this.step[d], ok = this.ok[d], m = this.cnt[c][d], o = this.cnt[3 - c][d], lim = this.span(p, d);
        for (let k = 0, s = p; k <= lim; k++, s -= st) {
          if (!ok[s]) continue;
          const a = m[s], b = o[s];
          if (!b) v += ATT[a];
          if (!a) v += DEF[b];
        }
      }
      return v;
    }
    // 돌에서 2칸 이내의 빈칸을 좋은 순서로 최대 k개
    candidates(c, k) {
      const t = ++this.tick, w = this.w, h = this.h, out = [];
      for (const s of this.stones) {
        const sx = s % w, sy = (s / w) | 0;
        for (let y = Math.max(0, sy - 2); y <= Math.min(h - 1, sy + 2); y++)
          for (let x = Math.max(0, sx - 2); x <= Math.min(w - 1, sx + 2); x++) {
            const p = y * w + x;
            if (this.b[p] || this.stamp[p] === t) continue;
            this.stamp[p] = t;
            out.push([p, this.score(p, c)]);
          }
      }
      out.sort((a, b) => b[1] - a[1]);
      return out.length > k ? out.slice(0, k) : out;
    }
    // c가 두면 4가 되는 [두는 칸, 상대가 막아야 할 칸] 목록
    fours(c) {
      const out = [], t = ++this.tick;
      for (const s0 of this.stones) {
        if (this.b[s0] !== c) continue;
        for (let d = 0; d < 4; d++) {
          const st = this.step[d], lim = this.span(s0, d);
          for (let k = 0, s = s0; k <= lim; k++, s -= st) {
            if (!this.ok[d][s] || this.cnt[c][d][s] !== 3 || this.cnt[3 - c][d][s]) continue;
            const e = [];
            for (let j = 0; j < 5; j++) if (!this.b[s + st * j]) e.push(s + st * j);
            out.push([e[0], e[1]], [e[1], e[0]]);
          }
        }
      }
      const seen = new Set();
      return out.filter(([a, b]) => { const q = a * 4194304 + b; return !seen.has(q) && seen.add(q); });
    }
    winCell(c) {
      for (const s0 of this.stones) {
        if (this.b[s0] !== c) continue;
        for (let d = 0; d < 4; d++) {
          const st = this.step[d], lim = this.span(s0, d);
          for (let k = 0, s = s0; k <= lim; k++, s -= st)
            if (this.ok[d][s] && this.cnt[c][d][s] === 4 && !this.cnt[3 - c][d][s])
              for (let j = 0; j < 5; j++) if (!this.b[s + st * j]) return s + st * j;
        }
      }
      return -1;
    }
  }

  const TIMEOUT = {};
  // 연속 4로 이기는 첫 수. 없으면 -1
  function vcf(g, c, depth, budget) {
    const w = g.winCell(c);
    if (w >= 0) return w;
    const must = g.winCell(3 - c);
    if (depth <= 0 || --budget.n < 0) return -1;
    for (const [a, b] of g.fours(c)) {
      if (must >= 0 && a !== must) continue;
      g.put(a, c);
      g.put(b, 3 - c);
      const r = vcf(g, c, depth - 1, budget);
      g.pop(); g.pop();
      if (r >= 0) return a;
    }
    return -1;
  }

  function search(g, c, depth, alpha, beta, ply, ctx) {
    if ((++ctx.nodes & 63) === 0 && Date.now() > ctx.end) throw TIMEOUT;
    let cand = g.candidates(c, ctx.width);
    if (!cand.length) return 0;
    if (cand[0][1] >= 1e6) return WIN - ply;
    const forced = cand[0][1] >= 1e5;
    if (forced) cand = cand.filter(m => m[1] >= 1e5);
    else if (depth <= 0) return g.sum[c] * 1.4 - g.sum[3 - c];
    if (ply > 24) return 0;
    if (cand.length > 1 && forced) return -(WIN - ply - 1);   // 막을 곳이 둘이면 진다
    let best = -Infinity;
    for (const [p] of cand) {
      g.put(p, c);
      let v;
      try { v = -search(g, 3 - c, forced ? depth : depth - 1, -beta, -alpha, ply + 1, ctx); } finally { g.pop(); }
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  // level: 1 쉬움, 2 보통, 3 어려움. 둘 곳이 없으면 null
  function think(moves, opts, level, ms, rnd = Math.random) {
    const size = opts.size;
    if (!moves.length) return size ? [size >> 1, size >> 1] : [0, 0];
    const g = new Grid(moves, opts), { next: c, mid } = sides(moves);
    const map = toMap(moves);
    const legal = p => { const [x, y] = g.real(p); return !(bans(opts, c) && isDoubleThree(map, opts, x, y, c)) && !(mid && makesFive(map, x, y, c)); };
    let cand = g.candidates(c, 400).filter(m => legal(m[0]));
    if (!cand.length) {
      if (!size) return null;
      for (let p = 0; p < g.b.length; p++) if (!g.b[p] && legal(p)) return g.real(p);
      return null;
    }
    const pick = p => g.real(p);
    if (cand[0][1] >= 1e5) return pick(cand[0][0]);            // 이기거나 5를 막는다
    if (moves.length < 3) {
      const near = cand.filter(m => m[1] >= cand[0][1] * 0.75);
      return pick(near[Math.floor(rnd() * near.length)][0]);
    }
    if (level === 1) {
      const top = cand.slice(0, 5).map(([p, v]) => [p, v * (0.45 + rnd() * 0.75)]);
      return pick(top.sort((a, b) => b[1] - a[1])[0][0]);
    }
    const end = Date.now() + (ms || (level === 2 ? 500 : 1800));
    const hard = level >= 3;
    if (hard) {
      const v = vcf(g, c, 12, { n: 4000 });
      if (v >= 0 && legal(v)) return pick(v);
    }
    cand = cand.slice(0, hard ? 18 : 10);
    if (hard && vcf(g, 3 - c, 10, { n: 3000 }) >= 0) {
      // 상대의 연속 4 승리를 끊는 수만 남긴다
      const safe = cand.filter(([p]) => {
        g.put(p, c);
        const bad = vcf(g, 3 - c, 10, { n: 1500 }) >= 0;
        g.pop();
        return !bad;
      });
      if (safe.length) cand = safe;
    }
    const ctx = { end, nodes: 0, width: hard ? 12 : 8 };
    let best = cand[0][0];
    try {
      for (let depth = 1; depth <= (hard ? 10 : 2); depth++) {
        let alpha = -Infinity, top = null;
        const vals = [];
        for (const [p] of cand) {
          g.put(p, c);
          let v;
          try { v = -search(g, 3 - c, depth, -Infinity, -alpha, 1, ctx); } finally { g.pop(); }
          vals.push([p, v]);
          if (v > alpha) { alpha = v; top = p; }
        }
        best = top;
        cand = vals.sort((a, b) => (b[0] === top) - (a[0] === top) || b[1] - a[1]);
        if (alpha > WIN / 2 || alpha < -WIN / 2) break;
      }
    } catch (e) { if (e !== TIMEOUT) throw e; }
    return pick(best);
  }

  // AI의 한 차례. 한 수로 막지 못할 위협이 남으면 찬스를 써서 두 수를 둔다
  function turn(moves, opts, level) {
    const m = think(moves, opts, level);
    if (!m) return null;
    const { next: c } = sides(moves), one = [...moves, m];
    if (!opts.chance || moves.length < 6 || usedChance(moves, c) || winLine(toMap(one), ...m)) return [m];
    const left = threats(one, opts, 3 - c), mine = threats(one, opts, c);
    if (!left.length || (left[0].kind === 3 && mine.length && mine[0].kind === 4) || illegal(moves, opts, m[0], m[1], true)) return [m];
    const first = [m[0], m[1], 1], second = think([...moves, first], opts, level);
    return second ? [first, second] : [m];
  }

  const api = { blocked, open, bans, sides, usedChance, turn, DIRS, key, inside, toMap, winLine, openThree, isDoubleThree, illegal, threats, think };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Omok = api;
  if (typeof WorkerGlobalScope !== 'undefined' && root instanceof WorkerGlobalScope)
    root.onmessage = e => {
      const { id, moves, opts, level } = e.data;
      root.postMessage({ id, played: turn(moves, opts, level) });
    };
})(typeof self !== 'undefined' ? self : globalThis);
