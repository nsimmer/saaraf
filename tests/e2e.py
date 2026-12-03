# End-to-end browser test. Needs: pip install playwright && playwright install chromium
# Run: python3 -m http.server 8123   (in the repo folder, separate terminal)
#      python3 tests/e2e.py
import asyncio,json,re
from playwright.async_api import async_playwright
import os,sys
URL=os.environ.get('URL','http://localhost:8123/')
R=[];errs=[]
def chk(n,c,info=''):R.append((n,bool(c)));print(('PASS ' if c else 'FAIL ')+n+(' '+str(info) if not c and info else ''))
async def clean(pg,step):
  t=await pg.inner_text('body')
  bad=[w for w in ['NaN','undefined','Infinity','[object'] if w in t]
  chk(f'no NaN/undefined/Infinity text after: {step}',not bad,bad)
async def state(pg):return json.loads(await pg.evaluate("localStorage.getItem('saraaf-tool-v1')"))
async def setv(pg,sel,v):
  await pg.fill(sel,str(v));await pg.wait_for_timeout(250)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(**({'executable_path':os.environ['CHROME']} if os.environ.get('CHROME') else {}))
    ctx=await b.new_context(viewport={'width':1280,'height':900},accept_downloads=True)
    await ctx.grant_permissions(['clipboard-read','clipboard-write'],origin=URL.rstrip('/').rsplit('/',0)[0] if URL.count('/')<=3 else '/'.join(URL.split('/')[:3]))
    pg=await ctx.new_page()
    pg.on('pageerror',lambda e:errs.append('pageerror: '+str(e)))
    pg.on('console',lambda m:errs.append('console: '+m.text) if m.type=='error' and 'fonts.g' not in m.text and 'ERR_TUNNEL' not in m.text else None)
    failed=[];pg.on('requestfailed',lambda r:failed.append(r.url))
    await pg.goto(URL);await pg.wait_for_timeout(700)
    chk('css and js files load (no failed local requests)',not [u for u in failed if 'localhost' in u],failed)
    chk('styles applied (verdict slab is dark)',(await pg.evaluate("getComputedStyle(document.getElementById('verdict')).color"))=='rgb(255, 255, 255)')
    v=await pg.inner_text('#verdict')
    chk('default recommendation = Supplier C',"Supplier C" in v and '$32,995' in v and '8.9%' in v,v[:120])
    chk('ranking has 4 rows',await pg.locator('#rank tbody tr').count()==4)
    chk('range chart has 4 bars',await pg.locator('#range .rr').count()==4)
    chk('page numbers match engine run in page',await pg.evaluate("Math.round(evaluate(JSON.parse(localStorage.getItem('saraaf-tool-v1'))).best.m.expected)")==32995)
    await clean(pg,'load')
    # every top-level field binds to state
    ids=await pg.eval_on_selector_all('input[id^="o_"],input[id^="f_"],input[id^="r_"]','e=>e.map(x=>[x.id,x.type])')
    grp={'o':'order','f':'finance','r':'risk'}
    await pg.click('details >> nth=0');await pg.wait_for_timeout(100)
    for i,t in ids:
      g,k=i.split('_');val='Onyx' if t=='text' else ('12' if t!='range' else '12')
      if t=='range': await pg.evaluate(f"(()=>{{const e=document.getElementById('{i}');e.value=12;e.dispatchEvent(new Event('input'))}})()");await pg.wait_for_timeout(250)
      else: await setv(pg,'#'+i,val)
      s=await state(pg);got=s[grp[g]][k]
      chk(f'field {i} updates the model',str(got)==val or got==float(val) if t!='text' else got==val,got)
    await clean(pg,'all fields changed')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    chk('reset restores example data',"Supplier C" in await pg.inner_text('#verdict') and await pg.input_value('#o_qty')=='200')
    # slider label
    await pg.evaluate("(()=>{const e=document.getElementById('r_maxLossProb');e.value=15;e.dispatchEvent(new Event('input'))})()");await pg.wait_for_timeout(300)
    chk('risk slider label shows 15%',(await pg.inner_text('#mlpv'))=='15%')
    v=await pg.inner_text('#verdict');chk('15% risk appetite switches pick away from C',"Supplier C" not in v.split('\n')[1],v[:80])
    # border toggle
    await pg.check('#l_borderClosed');await pg.wait_for_timeout(300)
    v=await pg.inner_text('#verdict');chk('border closed -> Supplier A by sea',"Supplier A" in v and 'Ship by sea' in v,v[:100])
    await pg.uncheck('#l_borderClosed');await pg.wait_for_timeout(300)
    # route select
    for m in ['land','sea']:
      await pg.select_option('#l_choice',m);await pg.wait_for_timeout(300)
      routes=await pg.eval_on_selector_all('#rank tbody tr td:nth-child(6)','e=>e.map(x=>x.textContent)')
      chk(f'forcing {m} applies to every supplier',set(routes)=={m},routes)
    await pg.select_option('#l_choice','auto');await pg.click('#reset');await pg.wait_for_timeout(300)
    # supplier edit
    await setv(pg,'#sup input[data-i="2"][data-k="price"]',1700)
    chk('raising Supplier C price changes the recommendation',"Supplier C" not in (await pg.inner_text('#verdict')).split('\n')[1])
    await setv(pg,'#sup input[data-i="0"][data-k="name"]','Bukhara <b>Cotton</b>')
    chk('supplier names are shown as text, not HTML',await pg.locator('#rank b b').count()==0 and 'Bukhara <b>Cotton</b>' in await pg.inner_text('#rank'))
    # add / remove
    await pg.click('#add');await pg.wait_for_timeout(300)
    chk('add supplier adds a row',await pg.locator('#sup tbody tr').count()==5 and await pg.locator('#rank tbody tr').count()==5)
    await pg.click('[data-del="4"]');await pg.wait_for_timeout(300)
    chk('remove supplier removes a row',await pg.locator('#sup tbody tr').count()==4)
    for _ in range(3): await pg.click('[data-del="0"]');await pg.wait_for_timeout(200)
    await pg.click('[data-del="0"]');await pg.wait_for_timeout(200)
    chk('cannot remove the last supplier',await pg.locator('#sup tbody tr').count()==1 and 'Keep at least one' in await pg.inner_text('#toast'))
    await clean(pg,'one supplier')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # logistics inputs
    await setv(pg,'#logi input[data-m="sea"][data-k="cost"]',300)
    chk('logistics input updates model',(await state(pg))['logistics']['sea']['cost']==300)
    chk('logistics card shows new sea freight',' $60,' in await pg.inner_text('#lr_sea') or '$60,' in await pg.inner_text('#lr_sea'),await pg.inner_text('#lr_sea'))
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # copy
    await pg.click('#copy');await pg.wait_for_timeout(400)
    clip=await pg.evaluate('navigator.clipboard.readText()')
    chk('copy summary puts the recommendation on the clipboard',clip.startswith('Saraaf supplier decision') and 'Recommended: Supplier C' in clip,clip[:80])
    # csv
    async with pg.expect_download() as dl: await pg.click('#csv')
    d=await dl.value;path=await d.path();csv=open(path).read().strip().split('\n')
    chk('CSV download has header + 4 suppliers',len(csv)==5 and csv[0].startswith('Rank,Supplier') and 'Recommended' in csv[1],csv[:2])
    # persistence
    await setv(pg,'#o_qty',180);await pg.reload();await pg.wait_for_timeout(600)
    chk('inputs persist after reload',await pg.input_value('#o_qty')=='180')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # no eligible supplier
    await setv(pg,'#f_cash',0);await setv(pg,'#f_creditLimit',0)
    chk('no-feasible state explains why',"No supplier passes" in await pg.inner_text('#verdict'))
    await clean(pg,'no feasible')
    # 100% collateral
    await setv(pg,'#f_cash',100000);await setv(pg,'#f_creditLimit',400000);await setv(pg,'#f_collateralPct',100)
    chk('100% collateral shows "Not possible"','Not possible' in await pg.inner_text('#rank'))
    await clean(pg,'100% collateral')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # empty / zero
    await setv(pg,'#o_qty','');await clean(pg,'empty quantity')
    await setv(pg,'#o_sellPrice',0);await clean(pg,'zero price')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # corrupt + old storage
    await pg.evaluate("localStorage.setItem('saraaf-tool-v1','{not json')");await pg.reload();await pg.wait_for_timeout(600)
    chk('corrupt saved data falls back to defaults',"Supplier C" in await pg.inner_text('#verdict'))
    await pg.evaluate("localStorage.setItem('saraaf-tool-v1',JSON.stringify({order:{qty:220},suppliers:[{name:'Only one',price:1500}]}))");await pg.reload();await pg.wait_for_timeout(600)
    chk('partial saved data merges with defaults',await pg.input_value('#o_qty')=='220' and await pg.input_value('#f_cash')=='200000' and await pg.locator('#sup tbody tr').count()==1)
    await clean(pg,'partial saved data')
    await pg.click('#reset');await pg.wait_for_timeout(300)
    # no localStorage at all
    pg2=await ctx.new_page();await pg2.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})")
    e2=[];pg2.on('pageerror',lambda e:e2.append(str(e)))
    await pg2.goto(URL);await pg2.wait_for_timeout(600)
    chk('works with storage blocked',not e2 and "Supplier C" in await pg2.inner_text('#verdict'),e2)
    # mobile + dark
    for w in [360,390,768]:
      m=await ctx.new_page();await m.set_viewport_size({'width':w,'height':800});await m.goto(URL);await m.wait_for_timeout(500)
      sw=await m.evaluate('document.documentElement.scrollWidth');chk(f'no horizontal overflow at {w}px',sw<=w,sw)
    dk=await b.new_page(color_scheme='dark',viewport={'width':1280,'height':900});await dk.goto(URL);await dk.wait_for_timeout(600)
    await dk.screenshot(path='e2e-dark.png',full_page=False)
    chk('dark mode background is dark',(await dk.evaluate("getComputedStyle(document.body).backgroundColor"))!='rgb(232, 233, 237)')
    chk('no JavaScript errors during the whole run',not errs,errs)
    ok=sum(1 for _,c in R if c)==len(R)
    print(f"\n{sum(1 for _,c in R if c)}/{len(R)} checks passed")
    await b.close()
asyncio.run(main())
