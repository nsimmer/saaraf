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

// ---- Order-split solver (Excel Solver model) ----
const LP = require('../js/lp.js');
const workbook = () => ({ orderKg: 300000, commission: 8.7, newCapPct: 25, maxDefectPct: 0.65, useNewCap: true, useDefect: true,
  suppliers: [
    { code: 'SUP-CT-01', isNew: false, capacityKg: 162921,    price: 349.64099,  defectPct: 0.677 },
    { code: 'SUP-CT-02', isNew: false, capacityKg: 123745.19, price: 352.815722, defectPct: 0.6748 },
    { code: 'SUP-CT-03', isNew: true,  capacityKg: 91909,     price: 364.806461, defectPct: 0.4211 },
    { code: 'SUP-CT-04', isNew: true,  capacityKg: 78979,     price: 347.31004,  defectPct: 0.6052 },
    { code: 'SUP-CT-05', isNew: true,  capacityKg: 62750,     price: 360.134853, defectPct: 0.8749 },
    { code: 'SUP-CT-06', isNew: true,  capacityKg: 60338,     price: 344.960943, defectPct: 0.348 }] });

test('solver reproduces the Excel Solver result exactly', () => {
  const r = LP.procure(workbook());
  assert.deepStrictEqual(r.q, [162921, 62079, 0, 14662, 0, 60338]);
  near(r.cost, 104772820.12304202, 0.01);
  near(r.defectKg, 1820.594926, 1e-6);
  near(r.avgPrice, 349.24273374347337, 1e-9);
  assert.strictEqual(r.commission, 2610000);
});

test('solver respects every constraint', () => {
  const p = workbook(), r = LP.procure(p);
  near(r.totalKg, p.orderKg, 0.01);
  r.q.forEach((v, i) => assert.ok(v >= 0 && v <= p.suppliers[i].capacityKg + 0.01));
  assert.ok(r.newKg <= 75000 + 0.01);
  assert.ok(r.defectKg <= 1950 + 1e-6);
});

test('turning off the new-supplier cap lets cheaper new ginners in', () => {
  const p = workbook(), a = LP.procure(p); p.useNewCap = false;
  const b = LP.procure(p);
  assert.ok(b.cost < a.cost);
  assert.ok(b.newKg > 75000);
});

test('a tight quality limit changes the split', () => {
  const p = workbook(); p.maxDefectPct = 0.6;
  const r = LP.procure(p);
  assert.strictEqual(r.status, 'optimal');
  assert.ok(r.defectKg <= 1800 + 1e-6);
  assert.ok(r.cost > 104772820.12);
});

test('infeasible inputs are reported with a reason', () => {
  const p = workbook(); p.orderKg = 700000;
  assert.strictEqual(LP.procure(p).status, 'infeasible');
  assert.match(LP.diagnose(p), /capacity/);
  const q = workbook(); q.maxDefectPct = 0.2;
  assert.strictEqual(LP.procure(q).status, 'infeasible');
  assert.match(LP.diagnose(q), /defect limit/);
});

test('new-supplier cap sensitivity: +1 point saves PKR 16,517', () => {
  const p = workbook(), r = LP.procure(p);
  near(LP.sensitivity(p, r).newCap, 16517.05, 0.05);
});

test('simplex agrees with brute-force optimum on small random problems', () => {
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 150; k++) {
    // 2 suppliers: optimum lies on a 1-D segment, so a fine grid search finds it
    const s = [0, 1].map(() => ({ isNew: rnd() < 0.5, capacityKg: 50000 + rnd() * 100000, price: 340 + rnd() * 30, defectPct: 0.2 + rnd() * 0.8 }));
    const p = { orderKg: 60000 + rnd() * 120000, commission: 8.7, newCapPct: rnd() * 80, maxDefectPct: 0.3 + rnd() * 0.6, useNewCap: true, useDefect: true, suppliers: s };
    const D = p.orderKg; let best = Infinity;
    for (let g = 0; g <= 20000; g++) {
      const a = D * g / 20000, b = D - a; if (a > s[0].capacityKg || b > s[1].capacityKg) continue;
      const nw = (s[0].isNew ? a : 0) + (s[1].isNew ? b : 0); if (nw > p.newCapPct / 100 * D + 1e-6) continue;
      if (a * s[0].defectPct / 100 + b * s[1].defectPct / 100 > p.maxDefectPct / 100 * D + 1e-6) continue;
      best = Math.min(best, a * s[0].price + b * s[1].price);
    }
    const r = LP.procure(p);
    if (best === Infinity) { assert.strictEqual(r.status, 'infeasible'); continue; }
    assert.strictEqual(r.status, 'optimal');
    assert.ok(r.cost <= best + 1e-6 * best + 1, `solver ${r.cost} worse than grid ${best}`);
    assert.ok(r.cost >= best - D * 40 / 20000 - 1, 'solver beat the grid by more than one grid step');
  }
});
