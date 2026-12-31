const test = require('node:test'), assert = require('node:assert');
const O = require('../engine.js');
const INF = { size: 0, ban33: false }, STD = { size: 15, ban33: false };
// 흑/백 돌 목록을 번갈아 수순으로
const mix = (b, w) => b.flatMap((m, i) => (w[i] ? [m, w[i]] : [m]));

test('5목 판정: 네 방향, 4개는 아님', () => {
  for (const [dx, dy] of O.DIRS) {
    const m = new Map();
    for (let i = 0; i < 4; i++) m.set(O.key(100 + dx * i, dy * i), 1);
    assert.equal(O.winLine(m, 100, 0), null);
    m.set(O.key(100 + dx * 4, dy * 4), 1);
    assert.equal(O.winLine(m, 100 + dx * 2, dy * 2).length, 5);
  }
});
test('판 경계와 겹치는 자리', () => {
  assert.equal(O.illegal([], STD, 15, 0), 'outside');
  assert.equal(O.illegal([], INF, -5000, 99999), null);
  assert.equal(O.illegal([[1, 1]], INF, 1, 1), 'taken');
  assert.equal(O.illegal([], INF, 1.5, 0), 'outside');
});
test('쌍삼: 열린 3 두 개만 금지', () => {
  const b = [[1, 0], [2, 0], [0, 1], [0, 2]], far = [[50, 50], [53, 57], [60, 50], [57, 63]];
  const o = { size: 0, ban33: true };
  assert.equal(O.illegal(mix(b, far), o, 0, 0), 'ban33');
  assert.equal(O.illegal(mix(b, far), INF, 0, 0), null);
  // 한쪽이 막히면 허용
  assert.equal(O.illegal(mix(b, [[3, 0], ...far.slice(1)]), o, 0, 0), null);
});
test('위협 찾기', () => {
  const far = [[50, 50], [53, 57], [60, 50], [57, 63]];
  assert.equal(O.threats(mix([[0, 0], [1, 0], [3, 0]], far), INF, 1)[0].kind, 3);
  assert.equal(O.threats(mix([[0, 0], [1, 0], [2, 0], [4, 0]], far), INF, 1)[0].kind, 4);
  assert.equal(O.threats(mix([[0, 0], [1, 0]], far), INF, 1).length, 0);
});
test('AI: 이길 수 있으면 이기고, 4는 막는다 (아주 멀어도)', () => {
  for (const level of [1, 2, 3]) {
    const line = [[9000, -9000], [9001, -9000], [9002, -9000], [9003, -9000]];
    const other = [[0, 0], [3, 1], [6, 5], [1, 7]];
    const win = O.think(mix(line, other), INF, level);
    assert.ok([8999, 9004].includes(win[0]) && win[1] === -9000);
    const block = O.think(mix(line, [[8999, -9000], ...other.slice(1, 3)]), INF, level);
    assert.deepEqual(block, [9004, -9000]);
  }
});
test('AI: 멀리 떨어진 열린 3을 막는다', () => {
  const m = mix([[500, 500], [501, 500], [502, 500]], [[0, 0], [5, 9]]);
  for (const level of [2, 3]) {
    const [x, y] = O.think(m, INF, level);
    assert.equal(y, 500);
    assert.ok([498, 499, 503, 504].includes(x), x);
  }
});
test('막힌 칸: 결정적이고, 중앙은 비고, 줄을 끊는다', () => {
  const o = { size: 0, seed: 77 };
  let n = 0, cell = null;
  for (let x = -50; x < 50; x++) for (let y = -50; y < 50; y++) if (O.blocked(o, x, y)) { n++; if (x > 20) cell ||= [x, y]; }
  assert.ok(n > 300 && n < 600, n);
  assert.equal(O.blocked(o, 0, 0), false);
  assert.equal(O.illegal([], o, ...cell), 'blocked');
  assert.equal(O.blocked(INF, ...cell), false);
  for (const size of [0, 15]) for (const level of [1, 2, 3]) {
    const opts = { size, seed: 5 + level }, moves = [];
    for (let i = 0; i < 30; i++) {
      const m = O.think(moves, opts, level, 30);
      assert.equal(O.illegal(moves, opts, ...m), null);
      moves.push(m);
      if (O.winLine(O.toMap(moves), ...m)) break;
    }
  }
});
test('찬스: 같은 쪽이 한 번 더 두고, 5는 만들 수 없다', () => {
  const m = [[0, 0], [9, 9, 1], [9, 5], [1, 0]];
  assert.deepEqual(O.sides(m).list, [1, 2, 2, 1]);
  assert.equal(O.sides(m).next, 2);
  assert.ok(O.usedChance(m, 2) && !O.usedChance(m, 1));
  const four = mix([[0, 0], [1, 0], [2, 0], [3, 0]], [[50, 50], [53, 57], [60, 50], [57, 63]]);
  assert.equal(O.illegal(four, INF, 4, 0), null);
  assert.equal(O.illegal(four, INF, 4, 0, true), 'five');
  assert.equal(O.illegal([...four, [20, 20, 1]], INF, 4, 0), 'five');
});
test('찬스: AI가 양쪽이 열린 4를 두 수로 막는다', () => {
  const m = mix([[0, 0], [1, 0], [2, 0], [3, 0]], [[50, 50], [53, 57], [60, 50]]);
  const r = O.turn(m, { size: 0, chance: true }, 2);
  assert.equal(r.length, 2);
  assert.equal(r[0][2], 1);
  assert.deepEqual(r.map(p => p[0]).sort((a, b) => a - b), [-1, 4]);
  assert.equal(O.turn(m, { size: 0 }, 2).length, 1);
});
test('실력 맞추기: 백만 쌍삼 금지', () => {
  const o = { size: 0, banW: true }, b = [[1, 0], [2, 0], [0, 1], [0, 2]], far = [[50, 50], [53, 57], [60, 50], [57, 63]];
  assert.equal(O.illegal(mix(b, far), o, 0, 0), null);
  assert.equal(O.illegal([...mix(far, b), [70, 70]], o, 0, 0), 'ban33');
});
function play(a, b, opts, ms, open) {
  const moves = [...open];
  for (;;) {
    if (opts.size && moves.length === opts.size ** 2) return 0;
    if (moves.length > 160) return 0;
    const m = O.think(moves, opts, moves.length % 2 ? b : a, ms);
    if (!m) return 0;
    assert.equal(O.illegal(moves, opts, ...m), null);
    moves.push(m);
    if (O.winLine(O.toMap(moves), ...m)) return moves.length % 2 ? 1 : 2;
  }
}
test('AI 실력: 어려움이 쉬움을, 보통이 쉬움을 이긴다', () => {
  let hard = 0, mid = 0;
  for (let i = 0; i < 4; i++) {
    const opts = { size: i % 2 ? 15 : 0, ban33: i > 1 };
    if (play(1, 3, opts, 80, [[7, 7]]) === 2) hard++;
    if (play(1, 2, opts, 80, [[7, 7]]) === 2) mid++;
  }
  console.log({ hard, mid });
  assert.ok(hard >= 3);
  assert.ok(mid >= 3);
});
