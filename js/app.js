// Saraaf supplier decision tool: UI. Depends on engine.js (loaded first).
{
const DEF={sims:4000,
 order:{name:'Cotton lint',qty:200,sellPrice:1850,payTerms:30,upfrontPct:30,deadline:45},
 finance:{cash:200000,creditLimit:400000,collateralPct:25,rate:16},
 risk:{rejectCost:400,failPenaltyPct:10,advanceRecovery:50,priceVol:5,priorOnTime:80,priorDefect:8,priorWeight:10,maxLossProb:20,latePenalty:600,newThreshold:5},
 logistics:{choice:'auto',borderClosed:false,
  land:{cost:60,days:12,pDisrupt:25,extraCost:90,extraDays:15},
  sea:{cost:110,days:28,pDisrupt:5,extraCost:30,extraDays:7}},
 suppliers:[
  {name:'Supplier A · Multan',price:1560,capacity:500,defectPct:2,onTimePct:96,orders:45,leadDays:14},
  {name:'Supplier B · Karachi',price:1520,capacity:250,defectPct:3.5,onTimePct:92,orders:20,leadDays:18},
  {name:'Supplier C · Tashkent',price:1430,capacity:300,defectPct:6,onTimePct:95,orders:3,leadDays:21},
  {name:'Supplier D · Fergana',price:1400,capacity:150,defectPct:4,onTimePct:90,orders:1,leadDays:20}]};
const KEY='saraaf-tool-v1';
function merge(d,s){if(Array.isArray(d))return Array.isArray(s)?s:d;if(d&&typeof d==='object'){const o={};for(const k in d)o[k]=merge(d[k],s&&typeof s==='object'?s[k]:undefined);return o}return s===undefined||s===null||(typeof d==='number'&&typeof s!=='number')?d:s}
let st;try{const saved=JSON.parse(localStorage.getItem(KEY));if(saved)st=merge(DEF,saved)}catch(e){}
if(!st||!Array.isArray(st.suppliers)||!st.suppliers.length)st=JSON.parse(JSON.stringify(DEF));
st.suppliers=st.suppliers.map(x=>merge(DEF.suppliers[0],x));
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=v=>!isFinite(v)?'Not possible':(v<0?'−':'')+'$'+Math.round(Math.abs(v)).toLocaleString('en-US');
const pct=(v,d=0)=>(v*100).toFixed(d)+'%';
const groups={o:'order',f:'finance',r:'risk',l:'logistics'};
const fields=[...document.querySelectorAll('input[id^="o_"],input[id^="f_"],input[id^="r_"],input[id^="l_"],select[id^="l_"]')];
function bindTop(){for(const el of fields){const[g,k]=el.id.split('_');const obj=st[groups[g]];
 if(el.type==='checkbox')el.checked=!!obj[k];else el.value=obj[k];}}
for(const el of fields)el.addEventListener('input',()=>{const[g,k]=el.id.split('_');const obj=st[groups[g]];
 obj[k]=el.type==='checkbox'?el.checked:(el.type==='number'||el.type==='range')?(+el.value||0):el.value;schedule()});
const SF=[['name','Supplier','text'],['price','Price (USD/t)'],['capacity','Capacity (t)'],['onTimePct','Reliability (%)'],['defectPct','Defect rate (%)'],['orders','Orders with you'],['leadDays','Lead time (days)']];
function drawSup(){$('sup').innerHTML='<thead><tr>'+SF.map(f=>`<th${f[2]?'':' class="n"'}>${f[1]}</th>`).join('')+'<th><span class="small">Remove</span></th></tr></thead><tbody>'+
 st.suppliers.map((s,i)=>'<tr>'+SF.map(f=>`<td><input aria-label="${f[1]} for supplier ${i+1}" data-i="${i}" data-k="${f[0]}" type="${f[2]||'number'}" value="${esc(s[f[0]])}"${f[2]?'':' min="0" step="any"'}></td>`).join('')+
 `<td><button class="ghost" data-del="${i}" aria-label="Remove supplier ${i+1}">✕</button></td></tr>`).join('')+'</tbody>'}
$('sup').addEventListener('input',e=>{const t=e.target;if(!t.dataset.k)return;st.suppliers[t.dataset.i][t.dataset.k]=t.type==='number'?(+t.value||0):t.value;schedule()});
$('sup').addEventListener('click',e=>{const b=e.target.closest('[data-del]');if(!b)return;if(st.suppliers.length<=1){toast('Keep at least one supplier.');return}
 st.suppliers.splice(+b.dataset.del,1);drawSup();schedule()});
$('add').onclick=()=>{st.suppliers.push({name:'New supplier',price:st.order.sellPrice*0.8|0,capacity:st.order.qty,defectPct:5,onTimePct:90,orders:0,leadDays:20});drawSup();schedule()};
const LF=[['cost','Freight (USD/ton)'],['days','Transit (days)'],['pDisrupt','Chance of disruption (%)'],['extraCost','Extra cost if disrupted (USD/ton)'],['extraDays','Extra days if disrupted']];
function drawLog(){$('logi').innerHTML=['land','sea'].map(m=>`<div class="card"><h3>${m==='land'?'Land route':'Sea route'}</h3><div class="grid">`+
 LF.map(f=>`<label>${f[1]}<input type="number" min="0" step="any" data-m="${m}" data-k="${f[0]}" value="${esc(st.logistics[m][f[0]])}"></label>`).join('')+`</div><div id="lr_${m}" style="margin-top:12px"></div></div>`).join('')}
$('logi').addEventListener('input',e=>{const t=e.target;if(!t.dataset.m)return;st.logistics[t.dataset.m][t.dataset.k]=+t.value||0;schedule()});
let timer;function schedule(){clearTimeout(timer);timer=setTimeout(run,120)}
let last;
function run(){
 try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}
 $('mlpv').textContent=st.risk.maxLossProb+'%';
 const res=evaluate(st);last=res;const b=res.best,o=st.order;
 // verdict
 if(b){const m=b.m,ru=res.ranked.filter(x=>x!==b&&x.eligible)[0];
  const pts=[];
  pts.push(`Ship by <b>${m.mode}</b>: about ${Math.round(m.transit)} days in transit${m.mode==='land'&&st.logistics.borderClosed?' (border closed, expect re-routing)':''}.`);
  if(ru)pts.push(`Beats ${esc(ru.s.name)} by ${usd(m.expected-ru.m.expected)} in expected profit.`);
  if(b.isNew)pts.push(`New supplier: its record is thin, so the tool assumed ${pct(b.adj.p)} reliability instead of the ${b.s.onTimePct}% claimed. Consider a smaller trial order or third-party inspection.`);
  pts.push(m.cap.borrow>0?`Needs ${usd(m.cap.borrow)} of credit with ${usd(m.cap.collateral)} of cash held as collateral.`:'Can be paid from cash without borrowing.');
  $('verdict').innerHTML=`<div class="vrow"><div><div class="lab">Recommended supplier</div><div class="big">${esc(b.s.name)}</div>
  <div style="margin-top:10px"><span class="pill">${b.isNew?'New supplier':'Established'}</span> <span class="pill">Ship by ${m.mode}</span></div></div>
  <div class="orbs"><div class="orb"><b>${usd(m.expected)}</b><span>expected profit</span></div><div class="orb2"><b>${pct(m.margin,1)}</b><span>margin</span></div></div></div>
  <div class="kpis"><div><b>${pct(m.pLoss)}</b><span>chance of a loss</span></div><div><b>${usd(m.p5)}</b><span>bad case (1 in 20)</span></div><div><b>${Math.round(m.transit)} days</b><span>expected transit</span></div></div>
  <ul>${pts.slice(1).map(p=>'<li>'+p+'</li>').join('')}</ul>`;
 } else $('verdict').innerHTML=`<div class="lab">No supplier passes every check</div><div class="big" style="font-size:30px;margin-bottom:8px">Adjust the order or your limits</div><ul>${res.ranked.slice(0,3).map(x=>`<li><b>${esc(x.s.name)}</b>: ${esc(x.why.join('; '))}</li>`).join('')}</ul><div class="lab">Try a smaller quantity, a higher risk appetite, or splitting the order.</div>`;
 // ranking table
 $('rank').innerHTML=`<thead><tr><th>#</th><th>Supplier</th><th class="n">Price</th><th class="n">Adj. reliability</th><th class="n">Adj. defects</th><th>Route</th><th class="n">Expected profit</th><th class="n">Margin</th><th class="n">Chance of loss</th><th class="n">Bad case</th><th class="n">Credit needed</th><th>Status</th></tr></thead><tbody>`+
 res.ranked.map((x,i)=>{const m=x.m;return `<tr class="${x===b?'best':''}"><td>${i+1}</td><td><b>${esc(x.s.name)}</b><br><span class="tag ${x.isNew?'new':''}">${x.isNew?'New':'Established'} · ${x.s.orders} order${x.s.orders==1?"":"s"}</span></td>
 <td class="n">${usd(x.s.price)}</td><td class="n">${pct(x.adj.p,1)}</td><td class="n">${pct(x.adj.d,1)}</td><td>${m.mode}</td><td class="n"><b>${usd(m.expected)}</b></td><td class="n">${pct(m.margin,1)}</td>
 <td class="n">${pct(m.pLoss)}</td><td class="n">${usd(m.p5)}</td><td class="n">${usd(m.cap.borrow)}</td><td>${x===b?'<span class="ok">Recommended</span>':x.eligible?'<span class="ok">OK</span>':'<span class="no">'+esc(x.why.join('; '))+'</span>'}</td></tr>`}).join('')+'</tbody>';
 // range chart
 let lo=Math.min(0,...res.ranked.map(x=>x.m.p5)),hi=Math.max(0,...res.ranked.map(x=>x.m.p95));const pad=(hi-lo)*.04||1;lo-=pad;hi+=pad;
 const X=v=>((v-lo)/(hi-lo)*100).toFixed(2)+'%';
 $('range').innerHTML=res.ranked.map(x=>`<div class="rr"><span title="${esc(x.s.name)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.s.name)}</span><div class="track" aria-label="${esc(x.s.name)}: ${usd(x.m.p5)} to ${usd(x.m.p95)}, expected ${usd(x.m.expected)}">
 <div class="zero" style="left:${X(0)}"></div><div class="span" style="left:${X(x.m.p5)};width:calc(${X(x.m.p95)} - ${X(x.m.p5)})"></div><div class="dot" style="left:${X(x.m.expected)}"></div></div></div>`).join('');
 $('axis').innerHTML=`<span>${usd(lo)}</span><span>${usd((lo+hi)/2)}</span><span>${usd(hi)}</span>`;
 // logistics
 const ref=b||res.ranked[0];
 $('logsub').textContent=`Compared for ${ref.s.name}. Expected cost includes the chance of disruption. Sea is slower but steadier; land is cheaper while borders stay open.`;
 for(const md of ['land','sea']){const v=ref.modes[md];const fpt=st.logistics[md].cost+v.pd*st.logistics[md].extraCost;
  $('lr_'+md).innerHTML=`<table><tr><td>Expected freight</td><td class="n">${usd(fpt*o.qty)}</td></tr><tr><td>Expected transit</td><td class="n">${v.transit.toFixed(1)} days</td></tr><tr><td>Expected days late</td><td class="n">${v.late.toFixed(1)}</td></tr><tr><td>Expected profit</td><td class="n"><b>${usd(v.expected)}</b></td></tr><tr><td>Chance of loss</td><td class="n">${pct(v.pLoss)}</td></tr></table>${ref.pick===md?'<p style="margin:12px 0 0"><span class="pill">Selected route</span></p>':''}`}
 // capital
 const c=ref.m.cap,f=st.finance,tot=Math.max(c.need,f.cash+f.creditLimit*(1-f.collateralPct/100)),w=v=>(v/tot*100).toFixed(1)+'%';
 const own=c.need-c.borrow;
 $('capcard').innerHTML=`<h3>For ${esc(ref.s.name)}</h3><table><tr><td>Cash needed before buyer pays</td><td class="n">${usd(c.need)}</td></tr><tr><td>Paid from your cash</td><td class="n">${usd(Math.max(0,own))}</td></tr><tr><td>Borrowed</td><td class="n">${usd(c.borrow)}</td></tr><tr><td>Cash held as collateral</td><td class="n">${usd(c.collateral)}</td></tr><tr><td>Credit line left</td><td class="n ${c.feasible?'':'no'}">${usd(f.creditLimit-c.borrow)}</td></tr></table>
 <div class="meter" role="img" aria-label="Funding mix"><i style="width:${w(Math.max(0,own))};background:var(--slab)"></i><i style="width:${w(c.borrow)};background:var(--peri)"></i></div>
 <p class="small" style="margin:0">Charcoal: own cash. Blue: borrowed. Full width: the most you could fund (${usd(tot)}).${c.feasible?'':' <b class="no">This order exceeds your credit line.</b>'}</p>`;
}
function summary(){const r=last,b=r.best,o=st.order;let t=`Saraaf supplier decision: ${o.qty} t ${o.name} at ${usd(o.sellPrice)}/t\n`;
 t+=b?`Recommended: ${b.s.name} via ${b.m.mode}. Expected profit ${usd(b.m.expected)} (${pct(b.m.margin,1)} margin), chance of loss ${pct(b.m.pLoss)}, bad case ${usd(b.m.p5)}.\n`:'No supplier passes every check.\n';
 r.ranked.forEach((x,i)=>{t+=`${i+1}. ${x.s.name} (${x.m.mode}): ${usd(x.m.expected)}, loss chance ${pct(x.m.pLoss)}${x.eligible?'':' - '+x.why.join('; ')}\n`});return t}
function toast(m){$('toast').textContent=m;setTimeout(()=>{$('toast').textContent=''},3000)}
function fallbackCopy(t){const a=document.createElement('textarea');a.value=t;a.setAttribute('readonly','');a.style.position='fixed';a.style.opacity='0';document.body.appendChild(a);a.select();let ok=false;try{ok=document.execCommand('copy')}catch(e){}a.remove();return ok}
$('copy').onclick=()=>{const t=summary();const done=()=>toast('Summary copied.'),fail=()=>toast(fallbackCopy(t)?'Summary copied.':'Copy was blocked by the browser.');
 if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(t).then(done,fail);else fail()};
$('csv').onclick=()=>{const r=last,rows=[['Rank','Supplier','Type','Price USD/t','Capacity t','Adj reliability','Adj defect rate','Route','Expected profit USD','Margin','Chance of loss','Bad case USD (5th pct)','Credit needed USD','Status']];
 r.ranked.forEach((x,i)=>rows.push([i+1,x.s.name,x.isNew?'New':'Established',x.s.price,x.s.capacity,x.adj.p.toFixed(4),x.adj.d.toFixed(4),x.m.mode,Math.round(x.m.expected),x.m.margin.toFixed(4),x.m.pLoss.toFixed(4),Math.round(x.m.p5),isFinite(x.m.cap.borrow)?Math.round(x.m.cap.borrow):'',x===r.best?'Recommended':x.eligible?'OK':x.why.join('; ')]));
 const csv=rows.map(r=>r.map(v=>{v=String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',')).join('\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='saraaf-supplier-ranking.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);toast('CSV downloaded.')};
$('reset').onclick=()=>{st=JSON.parse(JSON.stringify(DEF));bindTop();drawSup();drawLog();run();toast('Example data restored.')};
window.addEventListener('pagehide',()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}});
bindTop();drawSup();drawLog();run();
}
