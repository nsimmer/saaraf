// Small dense two-phase simplex (Bland's rule) for:  minimise c·x  s.t.  A_ub x <= b_ub,  A_eq x = b_eq,  x >= 0.
// Plus the procurement model from Saraaf's Excel Solver workbook, built on top of it.
function solveLP(c, Aub, bub, Aeq, beq) {
  Aub = Aub || []; bub = bub || []; Aeq = Aeq || []; beq = beq || [];
  const n = c.length, EPS = 1e-9;
  const rows = [];
  // Normalise so every right-hand side is >= 0.
  Aub.forEach((a, i) => rows.push({ a: a.slice(), b: bub[i], type: 'ub' }));
  Aeq.forEach((a, i) => rows.push({ a: a.slice(), b: beq[i], type: 'eq' }));
  for (const r of rows) if (r.b < 0) { r.a = r.a.map(v => -v); r.b = -r.b; if (r.type === 'ub') r.type = 'lb'; }
  const m = rows.length;
  // Columns: x (n) | slack/surplus (one per ub/lb row) | artificial (one per lb/eq row)
  let ns = 0, na = 0;
  for (const r of rows) { if (r.type !== 'eq') r.s = n + ns++; }
  for (const r of rows) { if (r.type !== 'ub') r.art = -1; }
  const artStart = n + ns;
  for (const r of rows) if (r.type !== 'ub') r.art = artStart + na++;
  const W = n + ns + na;
  const T = rows.map(r => {
    const row = new Float64Array(W + 1);
    for (let j = 0; j < n; j++) row[j] = r.a[j];
    if (r.type === 'ub') row[r.s] = 1;
    if (r.type === 'lb') row[r.s] = -1;
    if (r.art !== undefined && r.art >= 0) row[r.art] = 1;
    row[W] = r.b;
    return row;
  });
  const basis = rows.map(r => (r.type === 'ub' ? r.s : r.art));

  function pivot(pr, pc) {
    const prow = T[pr], pv = prow[pc];
    for (let j = 0; j <= W; j++) prow[j] /= pv;
    for (let i = 0; i < m; i++) if (i !== pr) {
      const f = T[i][pc]; if (Math.abs(f) > 0) { const row = T[i]; for (let j = 0; j <= W; j++) row[j] -= f * prow[j]; }
    }
    basis[pr] = pc;
  }
  function run(cost, allowed) {
    for (let iter = 0; iter < 5000; iter++) {
      // reduced costs
      let enter = -1;
      for (let j = 0; j < W; j++) {
        if (!allowed(j) || basis.includes(j)) continue;
        let rc = cost[j];
        for (let i = 0; i < m; i++) rc -= cost[basis[i]] * T[i][j];
        if (rc < -EPS) { enter = j; break; } // Bland: lowest index
      }
      if (enter < 0) return 'optimal';
      let leave = -1, best = Infinity;
      for (let i = 0; i < m; i++) {
        const a = T[i][enter];
        if (a > EPS) {
          const ratio = T[i][W] / a;
          if (ratio < best - EPS || (Math.abs(ratio - best) <= EPS && basis[i] < basis[leave])) { best = ratio; leave = i; }
        }
      }
      if (leave < 0) return 'unbounded';
      pivot(leave, enter);
    }
    return 'iteration_limit';
  }
  // Phase 1: minimise the sum of artificials.
  if (na > 0) {
    const c1 = new Float64Array(W); for (let j = artStart; j < W; j++) c1[j] = 1;
    run(c1, () => true);
    let infeas = 0; for (let i = 0; i < m; i++) if (basis[i] >= artStart) infeas += T[i][W];
    if (infeas > 1e-7 * Math.max(1, ...rows.map(r => Math.abs(r.b)))) return { status: 'infeasible' };
    // Drive any zero-level artificials out of the basis.
    for (let i = 0; i < m; i++) if (basis[i] >= artStart) {
      for (let j = 0; j < artStart; j++) if (Math.abs(T[i][j]) > EPS && !basis.includes(j)) { pivot(i, j); break; }
    }
  }
  const c2 = new Float64Array(W); for (let j = 0; j < n; j++) c2[j] = c[j];
  const st = run(c2, j => j < artStart);
  if (st !== 'optimal') return { status: st };
  const x = new Array(n).fill(0);
  for (let i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = Math.max(0, T[i][W]);
  return { status: 'optimal', x, obj: x.reduce((s, v, j) => s + v * c[j], 0) };
}

// Saraaf procurement model (mirrors "Cotton_Procurement_Solver" sheet):
//   minimise  Σ price_i · q_i
//   s.t.      Σ q_i = order                          (fulfil the order exactly)
//             0 <= q_i <= capacity_i                 (ginner capacity)
//             Σ_{new} q_i <= newCap% · order          (risk: cap on new / growth suppliers)
//             Σ defect_i · q_i <= maxDefect% · order  (quality: expected defect weight)
function procure(p) {
  const S = p.suppliers, n = S.length, K = 1000; // solve in tonnes for numerical comfort
  const D = p.orderKg / K;
  const c = S.map(s => s.price);
  const rowsUb = [], bUb = [], tags = [];
  S.forEach((s, i) => { const a = new Array(n).fill(0); a[i] = 1; rowsUb.push(a); bUb.push(Math.max(0, s.capacityKg) / K); tags.push('cap' + i); });
  if (p.useNewCap) { rowsUb.push(S.map(s => (s.isNew ? 1 : 0))); bUb.push(p.newCapPct / 100 * D); tags.push('new'); }
  if (p.useDefect) { rowsUb.push(S.map(s => s.defectPct / 100)); bUb.push(p.maxDefectPct / 100 * D); tags.push('defect'); }
  const r = solveLP(c, rowsUb, bUb, [new Array(n).fill(1)], [D]);
  if (r.status !== 'optimal') return { status: r.status };
  const q = r.x.map(v => Math.round(v * K * 1000) / 1000); // kg, to the gram
  const cost = q.reduce((s, v, i) => s + v * S[i].price, 0);
  const defectKg = q.reduce((s, v, i) => s + v * S[i].defectPct / 100, 0);
  const newKg = q.reduce((s, v, i) => s + (S[i].isNew ? v : 0), 0);
  return { status: 'optimal', q, cost, defectKg, newKg, totalKg: q.reduce((a, b) => a + b, 0),
    commission: p.orderKg * p.commission, avgPrice: p.orderKg > 0 ? cost / p.orderKg : 0,
    avgDefect: p.orderKg > 0 ? defectKg / p.orderKg : 0 };
}

// When infeasible, find which single rule is the blocker.
function diagnose(p) {
  const capKg = p.suppliers.reduce((s, x) => s + Math.max(0, x.capacityKg), 0);
  if (capKg < p.orderKg) return 'Total supplier capacity (' + Math.round(capKg).toLocaleString('en-US') + ' kg) is less than the order.';
  const out = [];
  if (p.useNewCap && procure({ ...p, useNewCap: false }).status === 'optimal') out.push('the new-supplier cap');
  if (p.useDefect && procure({ ...p, useDefect: false }).status === 'optimal') out.push('the defect limit');
  if (out.length) return 'The order cannot be filled within ' + out.join(' or ') + '. Relax ' + (out.length > 1 ? 'one of them' : 'it') + ' or add capacity.';
  return 'The new-supplier cap and defect limit cannot both be met with this capacity. Relax one of them or add capacity.';
}

// Cost change from loosening each policy rule a little (finite difference = shadow price).
function sensitivity(p, base) {
  const out = {};
  if (p.useNewCap) {
    const r = procure({ ...p, newCapPct: p.newCapPct + 1 });
    out.newCap = r.status === 'optimal' ? base.cost - r.cost : null; // PKR saved per +1 percentage point
  }
  if (p.useDefect) {
    const r = procure({ ...p, maxDefectPct: p.maxDefectPct + 0.01 });
    out.defect = r.status === 'optimal' ? base.cost - r.cost : null; // PKR saved per +0.01 pt
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { solveLP, procure, diagnose, sensitivity };
