// Unit tests for the decision engine. Run: npm test  (Node 18+, no dependencies)
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/engine.js');

const base = () => ({
  sims: 20000,
  order: { qty: 200, sellPrice: 1850, payTerms: 30, upfrontPct: 30, deadline: 45 },
  finance: { cash: 200000, creditLimit: 400000, collateralPct: 25, rate: 16 },
  risk: { rejectCost: 400, failPenaltyPct: 10, advanceRecovery: 50, priceVol: 5, priorOnTime: 80, priorDefect: 8,
          priorWeight: 10, maxLossProb: 20, latePenalty: 600, newThreshold: 5 },
  logistics: { choice: 'auto', borderClosed: false,
    land: { cost: 60, days: 12, pDisrupt: 25, extraCost: 90, extraDays: 15 },
    sea:  { cost: 110, days: 28, pDisrupt: 5, extraCost: 30, extraDays: 7 } },
  suppliers: [
    { name: 'A', price: 1560, capacity: 500, defectPct: 2,   onTimePct: 96, orders: 45, leadDays: 14 },
    { name: 'B', price: 1520, capacity: 250, defectPct: 3.5, onTimePct: 92, orders: 20, leadDays: 18 },
    { name: 'C', price: 1430, capacity: 300, defectPct: 6,   onTimePct: 95, orders: 3,  leadDays: 21 },
    { name: 'D', price: 1400, capacity: 150, defectPct: 4,   onTimePct: 90, orders: 1,  leadDays: 20 } ]
});
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('track record blends with the cautious default', () => {
  near(E.shrink(0.96, 45, 0.8, 10), (45 * 0.96 + 10 * 0.8) / 55, 1e-12);
  assert.strictEqual(E.shrink(0.99, 0, 0.8, 10), 0.8);
  assert.strictEqual(E.shrink(0.99, 0, 0.8, 0), 0.8); // no data and no weight -> default, not NaN
});

test('profit if delivered matches a hand calculation', () => {
  const st = base(), A = st.suppliers[0], d = E.shrink(0.02, 45, 0.08, 10);
  const purchase = 200 * 1560, r = 0.16 / 365;
  const fin = r * (0.3 * purchase * (14 + 12 + 30) + 0.7 * purchase * 30 + 200 * 60 * (12 + 30));
  const hand = 200 * 1850 - purchase - 200 * d * 400 - 200 * 60 - fin;
  near(E.successProfit(st, A, E.modeParams(st, 'land'), false, d, 0), hand, 1e-6);
});

test('late penalty applies only past the buyer deadline', () => {
  const st = base(), A = st.suppliers[0], mp = E.modeParams(st, 'sea'), d = 0.03;
  st.order.deadline = 30; // lead 14 + sea 28 = 42 days -> 12 days late
  const late = E.successProfit(st, A, mp, false, d, 0);
  st.risk.latePenalty = 0;
  near(E.successProfit(st, A, mp, false, d, 0) - late, 12 * 600, 1e-6);
});

test('loss if the supplier fails', () => {
  const st = base(), A = st.suppliers[0], adv = 0.3 * 200 * 1560;
  near(E.failLoss(st, A), 0.1 * 200 * 1850 + 0.5 * adv + (0.16 / 365) * adv * 14, 1e-6);
});

test('borrowing with collateral funds exactly the cash need', () => {
  const st = base(), cap = E.capital(st, st.suppliers[0], 82.5);
  near(st.finance.cash - cap.collateral + cap.borrow, cap.need, 1e-6);
  assert.ok(cap.feasible);
  st.finance.creditLimit = 1000;
  assert.strictEqual(E.capital(st, st.suppliers[0], 82.5).feasible, false);
});

test('100% collateral makes borrowing impossible, not an error', () => {
  const st = base(); st.finance.collateralPct = 100;
  const cap = E.capital(st, st.suppliers[0], 60);
  assert.strictEqual(cap.feasible, false);
  assert.strictEqual(cap.borrow, Infinity);
});

test('simulation average agrees with the expected-value formula', () => {
  const st = base(); st.sims = 200000; st.risk.priceVol = 0;
  const res = E.evaluate(st);
  // With no price swing, the simulated median is not the mean; compare via a direct simulation instead
  const A = st.suppliers[0], mp = E.modeParams(st, 'land'), p = res.rows[0].adj.p, d = res.rows[0].adj.d;
  let a = 7; const rng = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  let sum = 0; const N = 200000;
  for (let i = 0; i < N; i++) sum += rng() < p ? E.successProfit(st, A, mp, rng() < mp.pd, d, 0) : -E.failLoss(st, A);
  near(sum / N, res.rows[0].modes.land.expected, 1500);
});

test('recommendation respects capacity, credit and risk appetite', () => {
  const st = base();
  let r = E.evaluate(st);
  assert.strictEqual(r.best.s.name, 'C');
  assert.match(r.rows[3].why[0], /^Capacity/);
  st.risk.maxLossProb = 15; st.logistics.borderClosed = true;
  r = E.evaluate(st);
  assert.strictEqual(r.best.s.name, 'A');
  assert.strictEqual(r.best.pick, 'sea');
  st.finance.creditLimit = 0; st.finance.cash = 0;
  r = E.evaluate(st);
  assert.strictEqual(r.best, null);
});

test('closing the land border lowers the land result', () => {
  const st = base(), before = E.evaluate(st).rows[0].modes.land.expected;
  st.logistics.borderClosed = true;
  assert.ok(E.evaluate(st).rows[0].modes.land.expected < before);
});

test('forcing a route is honoured', () => {
  const st = base(); st.logistics.choice = 'sea';
  assert.ok(E.evaluate(st).rows.every(x => x.pick === 'sea'));
});

test('higher supplier price lowers expected profit', () => {
  const st = base(), before = E.evaluate(st).rows[2].m.expected;
  st.suppliers[2].price += 50;
  assert.ok(E.evaluate(st).rows[2].m.expected < before);
});

test('zero quantity gives finite numbers', () => {
  const st = base(); st.order.qty = 0;
  for (const x of E.evaluate(st).rows) for (const v of [x.m.expected, x.m.margin, x.m.pLoss]) assert.ok(Number.isFinite(v));
});

test('results are repeatable (seeded simulation)', () => {
  const a = E.evaluate(base()), b = E.evaluate(base());
  assert.deepStrictEqual(a.rows.map(x => x.m.pLoss), b.rows.map(x => x.m.pLoss));
});
