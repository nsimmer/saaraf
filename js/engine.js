// Saraaf supplier decision engine. Pure functions, no DOM.
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function gauss(rng){let u=0,v=0;while(u===0)u=rng();while(v===0)v=rng();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}

// Blend a supplier's own record with a cautious default, weighted by how many orders back it up.
function shrink(observed,n,prior,k){n=Math.max(0,+n||0);k=Math.max(0,+k||0);if(n+k===0)return prior;return (n*observed+k*prior)/(n+k)}

function modeParams(st,mode){
  const m=st.logistics[mode];
  const pd=(mode==='land'&&st.logistics.borderClosed)?1:Math.min(1,Math.max(0,m.pDisrupt/100));
  return {cost:m.cost,days:m.days,pd,extraCost:m.extraCost,extraDays:m.extraDays};
}

// Capital and financing for one supplier + mode, given realised transit days and freight/ton.
function capital(st,s,freightPerTon){
  const o=st.order,f=st.finance;
  const purchase=o.qty*s.price, freight=o.qty*freightPerTon;
  const need=purchase+freight;
  const cash=Math.max(0,f.cash), k=Math.min(1,Math.max(0,f.collateralPct/100));
  let borrow=0;
  if(need>cash) borrow=k<1?(need-cash)/(1-k):Infinity;
  if(!isFinite(borrow)) return {purchase,freight,need,borrow:Infinity,collateral:Infinity,feasible:false};
  return {purchase,freight,need,borrow,collateral:borrow*k,feasible:borrow<=f.creditLimit+1e-6};
}
function financing(st,s,freightPerTon,transitDays){
  const o=st.order,r=st.finance.rate/100/365;
  const purchase=o.qty*s.price,up=o.upfrontPct/100;
  return r*(up*purchase*(s.leadDays+transitDays+o.payTerms)+(1-up)*purchase*o.payTerms+o.qty*freightPerTon*(transitDays+o.payTerms));
}
function lateDays(st,s,transit){return Math.max(0,s.leadDays+transit-st.order.deadline)}

// Profit if the supplier delivers, for a given disruption outcome, defect fraction and price shock.
function successProfit(st,s,mp,disrupted,defect,shock){
  const o=st.order;
  const fpt=mp.cost+(disrupted?mp.extraCost:0), transit=mp.days+(disrupted?mp.extraDays:0);
  return o.qty*o.sellPrice*(1+shock) - o.qty*s.price - o.qty*defect*st.risk.rejectCost
    - o.qty*fpt - financing(st,s,fpt,transit) - st.risk.latePenalty*lateDays(st,s,transit);
}
function failLoss(st,s){
  const o=st.order,adv=o.upfrontPct/100*o.qty*s.price;
  return st.risk.failPenaltyPct/100*o.qty*o.sellPrice
    + (1-st.risk.advanceRecovery/100)*adv
    + st.finance.rate/100/365*adv*s.leadDays;
}

function evalMode(st,s,mode,adj,seed){
  const mp=modeParams(st,mode),p=Math.min(1,Math.max(0,adj.p)),d=Math.min(1,Math.max(0,adj.d));
  const okNo=successProfit(st,s,mp,false,d,0), okYes=successProfit(st,s,mp,true,d,0);
  const success=(1-mp.pd)*okNo+mp.pd*okYes, loss=failLoss(st,s);
  const expected=p*success-(1-p)*loss;
  // Monte Carlo for downside
  const N=Math.max(100,st.sims||4000),rng=mulberry32(seed),vol=st.risk.priceVol/100,out=new Float64Array(N);
  let neg=0;
  for(let i=0;i<N;i++){
    let v;
    if(rng()<p){
      const dis=rng()<mp.pd;
      let def=d+gauss(rng)*d*0.5; def=Math.min(1,Math.max(0,def));
      v=successProfit(st,s,mp,dis,def,gauss(rng)*vol);
    } else v=-loss;
    out[i]=v; if(v<0)neg++;
  }
  out.sort();
  const q=x=>out[Math.min(N-1,Math.floor(x*N))];
  const cap=capital(st,s,mp.cost+mp.pd*mp.extraCost);
  return {mode,expected,success,loss,pLoss:neg/N,p5:q(.05),p50:q(.5),p95:q(.95),
    transit:mp.days+mp.pd*mp.extraDays,late:(1-mp.pd)*lateDays(st,s,mp.days)+mp.pd*lateDays(st,s,mp.days+mp.extraDays),
    pd:mp.pd,cap,margin:(st.order.qty*st.order.sellPrice)>0?expected/(st.order.qty*st.order.sellPrice):0};
}

function evaluate(st){
  const r=st.risk,o=st.order;
  const rows=st.suppliers.map((s,i)=>{
    const adj={p:shrink(s.onTimePct/100,s.orders,r.priorOnTime/100,r.priorWeight),
               d:shrink(s.defectPct/100,s.orders,r.priorDefect/100,r.priorWeight)};
    const modes={land:evalMode(st,s,'land',adj,1000+i*7),sea:evalMode(st,s,'sea',adj,2000+i*7)};
    let pick=st.logistics.choice==='auto'?(modes.land.expected>=modes.sea.expected?'land':'sea'):st.logistics.choice;
    const m=modes[pick],why=[];
    if(s.capacity<o.qty) why.push('Capacity '+s.capacity+' t is below the '+o.qty+' t order');
    if(!m.cap.feasible) why.push('Needs more credit than the line allows');
    if(m.pLoss>r.maxLossProb/100) why.push('Chance of a loss ('+Math.round(m.pLoss*100)+'%) is above your '+r.maxLossProb+'% limit');
    if(m.expected<=0) why.push('Expected profit is not positive');
    return {i,s,adj,modes,pick,m,why,eligible:why.length===0,isNew:s.orders<r.newThreshold};
  });
  const ranked=rows.slice().sort((a,b)=>(b.eligible-a.eligible)||(b.m.expected-a.m.expected));
  return {rows,ranked,best:ranked.find(x=>x.eligible)||null};
}

if(typeof module!=='undefined')module.exports={evaluate,shrink,successProfit,failLoss,financing,capital,modeParams};
