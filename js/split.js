// Saraaf order-split optimizer: UI for the Excel Solver procurement model. Depends on lp.js.
{
const DEF = {
  commodity: 'Cotton lint', orderKg: 300000, commission: 8.7,
  useNewCap: true, newCapPct: 25, useDefect: true, maxDefectPct: 0.65,
  suppliers: [
    { code: 'SUP-CT-01', isNew: false, capacityKg: 162921,    price: 349.64099,  defectPct: 0.677 },
    { code: 'SUP-CT-02', isNew: false, capacityKg: 123745.19, price: 352.815722, defectPct: 0.6748 },
    { code: 'SUP-CT-03', isNew: true,  capacityKg: 91909,     price: 364.806461, defectPct: 0.4211 },
    { code: 'SUP-CT-04', isNew: true,  capacityKg: 78979,     price: 347.31004,  defectPct: 0.6052 },
    { code: 'SUP-CT-05', isNew: true,  capacityKg: 62750,     price: 360.134853, defectPct: 0.8749 },
    { code: 'SUP-CT-06', isNew: true,  capacityKg: 60338,     price: 344.960943, defectPct: 0.348 }]
};
const KEY = 'saraaf-split-v1';
const clone = o => JSON.parse(JSON.stringify(o));
function merge(d, s) {
  if (Array.isArray(d)) return Array.isArray(s) ? s : d;
  if (d && typeof d === 'object') { const o = {}; for (const k in d) o[k] = merge(d[k], s && typeof s === 'object' ? s[k] : undefined); return o; }
  return s === undefined || s === null || typeof s !== typeof d ? d : s;
}
let st;
try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved) st = merge(DEF, saved); } catch (e) {}
if (!st || !st.suppliers.length) st = clone(DEF);
st.suppliers = st.suppliers.map(x => merge(DEF.suppliers[0], x));

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => (+v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pkr = (v, d = 0) => 'PKR ' + num(v, d);
const pkrM = v => Math.abs(v) >= 1e6 ? 'PKR ' + (v / 1e6).toFixed(2) + 'M' : pkr(v);
const kg = v => num(v) + ' kg';
const t = v => num(v / 1000, 1) + ' t';
const toast = m => { $('ptoast').textContent = m; setTimeout(() => { $('ptoast').textContent = ''; }, 3000); };

// Top-level fields
const pf = [...document.querySelectorAll('[id^="p_"]')];
function bindTop() { for (const el of pf) { const k = el.id.slice(2); if (el.type === 'checkbox') el.checked = !!st[k]; else el.value = st[k]; } }
for (const el of pf) el.addEventListener('input', () => {
  const k = el.id.slice(2);
  st[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (+el.value || 0) : el.value;
  schedule();
});

// Ginner editor
const SF = [['code', 'Supplier code', 'text'], ['isNew', 'Status', 'sel'], ['capacityKg', 'Capacity (kg)'], ['price', 'Unit price (PKR/kg)'], ['defectPct', 'Defect rate (%)']];
function drawSup() {
  $('psup').innerHTML = '<thead><tr>' + SF.map(f => `<th${f[2] ? '' : ' class="n"'}>${f[1]}</th>`).join('') + '<th><span class="small">Remove</span></th></tr></thead><tbody>' +
    st.suppliers.map((s, i) => '<tr>' + SF.map(f => f[2] === 'sel'
      ? `<td><select aria-label="Status for ginner ${i + 1}" data-i="${i}" data-k="isNew"><option value="0"${s.isNew ? '' : ' selected'}>Established</option><option value="1"${s.isNew ? ' selected' : ''}>New / Growth</option></select></td>`
      : `<td><input aria-label="${f[1]} for ginner ${i + 1}" data-i="${i}" data-k="${f[0]}" type="${f[2] || 'number'}" value="${esc(s[f[0]])}"${f[2] ? '' : ' min="0" step="any"'}></td>`).join('') +
      `<td><button class="ghost" data-del="${i}" aria-label="Remove ginner ${i + 1}">✕</button></td></tr>`).join('') + '</tbody>';
}
$('psup').addEventListener('input', e => {
  const el = e.target, k = el.dataset.k; if (!k) return;
  st.suppliers[el.dataset.i][k] = k === 'isNew' ? el.value === '1' : el.type === 'number' ? (+el.value || 0) : el.value;
  schedule();
});
$('psup').addEventListener('change', e => { if (e.target.tagName === 'SELECT') e.target.dispatchEvent(new Event('input', { bubbles: true })); });
$('psup').addEventListener('click', e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  if (st.suppliers.length <= 1) { toast('Keep at least one ginner.'); return; }
  st.suppliers.splice(+b.dataset.del, 1); drawSup(); schedule();
});
$('padd').onclick = () => {
  st.suppliers.push({ code: 'SUP-CT-' + String(st.suppliers.length + 1).padStart(2, '0'), isNew: true, capacityKg: 50000, price: 350, defectPct: 0.6 });
  drawSup(); schedule();
};

let timer, last;
function schedule() { clearTimeout(timer); timer = setTimeout(run, 100); }

function run() {
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
  const p = st, S = p.suppliers, r = procure(p);
  last = r;
  $('p_newCapPct').disabled = !p.useNewCap; $('p_maxDefectPct').disabled = !p.useDefect;
  const newLimit = p.newCapPct / 100 * p.orderKg, defLimit = p.maxDefectPct / 100 * p.orderKg;

  if (r.status !== 'optimal') {
    $('pverdict').innerHTML = `<div class="lab">No split meets every rule</div><div class="big" style="font-size:30px;margin-bottom:8px">Adjust the order or the rules</div><ul><li>${esc(diagnose(p))}</li></ul>`;
    $('alloc').innerHTML = '<tbody><tr><td>No feasible split for these inputs.</td></tr></tbody>';
    $('rulestab').innerHTML = '<tbody><tr><td>No feasible split for these inputs.</td></tr></tbody>';
    $('senshint').textContent = '';
    return;
  }
  const used = r.q.filter(v => v > 0.5).length, sens = sensitivity(p, r);
  const avgQuote = S.reduce((s, x) => s + x.price, 0) / S.length;
  const atCap = S.filter((x, i) => r.q[i] > 0.5 && r.q[i] >= x.capacityKg - 0.5).length;
  const newBind = p.useNewCap && r.newKg >= newLimit - 0.5, defBind = p.useDefect && r.defectKg >= defLimit - 0.01;

  const order = S.map((x, i) => i).filter(i => r.q[i] > 0.5).sort((a, b) => r.q[b] - r.q[a]);
  const pts = order.map(i => `<b>${esc(S[i].code)}</b>: ${t(r.q[i])} (${num(r.q[i] / p.orderKg * 100, 1)}%)${r.q[i] >= S[i].capacityKg - 0.5 ? ', full capacity' : ''}`);
  if (newBind && sens.newCap > 0.5) pts.push(`The new-supplier cap is holding cost up: each extra 1 point (${kg(p.orderKg / 100)}) would save ${pkr(sens.newCap)}.`);
  $('pverdict').innerHTML = `<div class="vrow"><div><div class="lab">Cheapest split</div><div class="big">Buy from ${used} of ${S.length} ginners</div>
    <div style="margin-top:10px"><span class="pill">${t(p.orderKg)} ${esc(p.commodity)}</span> <span class="pill">Avg ${pkr(r.avgPrice, 2)} / kg</span></div></div>
    <div class="orbs"><div class="orb"><span>PKR</span><b>${Math.abs(r.cost)>=1e6?(r.cost/1e6).toFixed(2)+'M':num(r.cost)}</b><span>total sourcing cost</span></div><div class="orb2"><b>${num(r.avgDefect * 100, 3)}%</b><span>avg defects</span></div></div></div>
    <div class="kpis"><div><b>${pkr(r.commission)}</b><span>Saraaf commission</span></div><div><b>${num(r.newKg / p.orderKg * 100, 1)}%</b><span>from new ginners</span></div>
    <div><b>${pkrM((avgQuote - r.avgPrice) * p.orderKg)}</b><span>saved vs. average quote</span></div></div>
    <ul>${pts.map(x => '<li>' + x + '</li>').join('')}</ul>`;

  // Allocation table
  const maxCap = Math.max(...S.map(x => x.capacityKg), 1);
  $('alloc').innerHTML = `<thead><tr><th>Supplier</th><th>Status</th><th class="n">Capacity (kg)</th><th class="n">Price (PKR/kg)</th><th class="n">Defect</th><th class="n">Allocated (kg)</th><th class="n">Allocated (t)</th><th class="n">Share</th><th class="n">Sourcing cost (PKR)</th><th class="n">Commission (PKR)</th><th style="min-width:150px">Used capacity</th></tr></thead><tbody>` +
    S.map((x, i) => { const q = r.q[i]; return `<tr class="${q > 0.5 ? 'best' : ''}"><td class="code"><b>${esc(x.code)}</b></td><td><span class="tag ${x.isNew ? 'new' : ''}">${x.isNew ? 'New / Growth' : 'Established'}</span></td>
      <td class="n">${num(x.capacityKg, x.capacityKg % 1 ? 2 : 0)}</td><td class="n">${num(x.price, 2)}</td><td class="n">${num(x.defectPct, 2)}%</td><td class="n"><b>${num(q)}</b></td><td class="n">${num(q / 1000, 3)}</td>
      <td class="n">${num(q / p.orderKg * 100, 1)}%</td><td class="n">${num(q * x.price)}</td><td class="n">${num(q * p.commission)}</td>
      <td><div class="cap" title="${num(q)} of ${num(x.capacityKg)} kg" style="width:${(x.capacityKg / maxCap * 100).toFixed(1)}%"><i style="width:${x.capacityKg > 0 ? Math.min(100, q / x.capacityKg * 100).toFixed(1) : 0}%"></i></div></td></tr>`; }).join('') +
    `<tr class="tot"><td><b>Total</b></td><td></td><td class="n">${num(S.reduce((s, x) => s + x.capacityKg, 0), 2)}</td><td class="n">${num(r.avgPrice, 2)} avg</td><td class="n">${num(r.avgDefect * 100, 3)}%</td><td class="n"><b>${num(r.totalKg)}</b></td><td class="n">${num(r.totalKg / 1000, 3)}</td><td class="n">100%</td><td class="n"><b>${num(r.cost, 2)}</b></td><td class="n">${num(r.commission)}</td><td></td></tr></tbody>`;

  // Rules check
  const status = (on, bind, room, unit) => !on ? '<span class="tag">Off</span>' : bind ? '<span class="pill">Binding</span>' : `<span class="ok">Met · ${room} ${unit} spare</span>`;
  $('rulestab').innerHTML = `<thead><tr><th>Rule</th><th class="n">Optimal split</th><th class="n">Limit</th><th>Status</th></tr></thead><tbody>
    <tr><td>Objective: total sourcing cost</td><td class="n">${pkr(r.cost, 2)}</td><td class="n">Minimise</td><td><span class="ok">Optimal</span></td></tr>
    <tr><td>Fulfil the order exactly</td><td class="n">${kg(r.totalKg)}</td><td class="n">= ${kg(p.orderKg)}</td><td><span class="ok">Met exactly</span></td></tr>
    <tr><td>Each ginner within capacity</td><td class="n">${atCap} at full capacity</td><td class="n">≤ capacity</td><td><span class="ok">Met for all ${S.length}</span></td></tr>
    <tr><td>New / growth suppliers cap</td><td class="n">${kg(r.newKg)}</td><td class="n">${p.useNewCap ? '≤ ' + kg(newLimit) + ' (' + num(p.newCapPct, 1) + '%)' : '—'}</td><td>${status(p.useNewCap, newBind, num(newLimit - r.newKg), 'kg')}</td></tr>
    <tr><td>Expected defect weight</td><td class="n">${num(r.defectKg, 1)} kg</td><td class="n">${p.useDefect ? '≤ ' + num(defLimit, 1) + ' kg (' + num(p.maxDefectPct, 2) + '%)' : '—'}</td><td>${status(p.useDefect, defBind, num(defLimit - r.defectKg, 1), 'kg')}</td></tr>
    <tr><td>Saraaf commission</td><td class="n">${pkr(r.commission)}</td><td class="n">${num(p.commission, 2)} PKR/kg</td><td>Output</td></tr></tbody>`;
  const hints = [];
  if (p.useNewCap) hints.push(newBind && sens.newCap > 0.5 ? `Raising the new-supplier cap by 1 point would save ${pkr(sens.newCap)}.` : 'The new-supplier cap is not limiting cost right now.');
  if (p.useDefect) hints.push(defBind && sens.defect > 0.5 ? `Loosening the defect limit by 0.01 points would save ${pkr(sens.defect)}.` : 'The quality limit is not limiting cost right now.');
  $('senshint').textContent = hints.join(' ');
}

function summary() {
  const p = st, r = last;
  if (!r || r.status !== 'optimal') return 'Saraaf order split: no feasible split. ' + diagnose(p);
  let s = `Saraaf order split: ${num(p.orderKg)} kg ${p.commodity}\nTotal sourcing cost ${pkr(r.cost, 2)} (avg ${pkr(r.avgPrice, 2)}/kg), avg defect ${num(r.avgDefect * 100, 3)}%, commission ${pkr(r.commission)}\n`;
  p.suppliers.forEach((x, i) => { if (r.q[i] > 0.5) s += `${x.code} (${x.isNew ? 'New/Growth' : 'Established'}): ${num(r.q[i])} kg @ PKR ${num(x.price, 2)}\n`; });
  return s;
}
function copyText(txt) {
  const fb = () => { const a = document.createElement('textarea'); a.value = txt; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} a.remove(); toast(ok ? 'Summary copied.' : 'Copy was blocked by the browser.'); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(() => toast('Summary copied.'), fb); else fb();
}
$('pcopy').onclick = () => copyText(summary());
$('pcsv').onclick = () => {
  const r = last, p = st;
  if (!r || r.status !== 'optimal') { toast('No feasible split to download.'); return; }
  const rows = [['Supplier Code', 'Supplier Status', 'Available Capacity (kg)', 'Unit Price (PKR/kg)', 'Historic Defect Rate (%)', 'Allocated Order Quantity (kg)', 'Allocated Order Quantity (MT)', 'Total Sourcing Cost (PKR)', 'Saraaf Commission (PKR)']];
  p.suppliers.forEach((x, i) => rows.push([x.code, x.isNew ? 'New/Growth' : 'Established', x.capacityKg, x.price, x.defectPct, r.q[i], r.q[i] / 1000, (r.q[i] * x.price).toFixed(2), (r.q[i] * p.commission).toFixed(2)]));
  rows.push(['Total', '', p.suppliers.reduce((s, x) => s + x.capacityKg, 0), '', '', r.totalKg, r.totalKg / 1000, r.cost.toFixed(2), r.commission.toFixed(2)]);
  const csv = rows.map(row => row.map(v => { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'saraaf-order-split.csv';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast('CSV downloaded.');
};
$('preset').onclick = () => { st = clone(DEF); bindTop(); drawSup(); run(); toast('Workbook data restored.'); };

window.addEventListener('pagehide', () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} });
bindTop(); drawSup(); run();
}
