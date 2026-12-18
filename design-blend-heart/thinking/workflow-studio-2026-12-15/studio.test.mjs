// Run with Node, Chrome and a local Playwright installation. No real session calls.
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const require=createRequire(import.meta.url)
const {chromium}=require(process.argv[2]?resolve(process.argv[2]):'playwright')
const browser=await chromium.launch({channel:'chrome'})
const scenarios=[
  async function guardrails({p,c,check}){
    await c('choose','pick:standard','sample','preview');
    await p.locator('dialog summary').click();
    await p.selectOption('#missingEnv',{index:1});
    await c('start');
    await check("stage(current(),'req').preflight&&!hasSession(stage(current(),'req'))");
    await c('cfg:recover:req');
    await check("stage(current(),'req').st==='active'");
    await c('nav:home','ex:loop','ex:red','ex:repair','ex:red','ex:repair','ex:red','ex:stop','ex:halt');
    await check("status(current())==='stopped'");
    await c('nav:home','ex:parallel','ex:session:ui');
    await p.fill('#say','hello');
    await p.selectOption('#network',{index:2});
    await c('msg:send');
    await p.waitForTimeout(650);
    await p.locator('[data-do^="msg:query"]').click();
    await p.waitForTimeout(600);
    await check("document.querySelector('dialog').innerText.includes('已送达')");
    await c('close','nav:home');
    for(let width of [390,768,1024,1366]){await p.setViewportSize({width,height:800});
    await check('document.body.scrollWidth<=innerWidth');}
  },
  async function editing({p,c,check}){
    await c('choose','pick:standard','sample','preview','cfg:edit:plan:req');
    await p.fill('#taskText','check change');
    await c('cfg:apply:plan:req','start');
    await check("current().t.nodes[0].prompt==='check change'&&standard.nodes[0].prompt!=='check change'&&current().t.nodes[0].ref===false");
    await c('cfg:block:req','cfg:recover:req','oc:req:');
    await p.fill('#say','hi');
    await p.selectOption('#network',{index:1});
    await c('msg:send');
    await p.waitForTimeout(600);
    await p.locator('[data-do^="msg:retry"]').click();
    await p.waitForTimeout(700);
    await check("document.querySelector('dialog').innerText.includes('已送达')");
    await c('close','step','node:req','cfg:edit:run:req');
    await p.fill('#taskText','new version');
    await p.fill('#changeWhy','requirements');
    await c('cfg:apply:run:req');
    await check("stage(current(),'req').st==='active'&&stage(current(),'plan').st==='pending'");
    await c('nav:home','fork:standard');
    await p.fill('[data-field="prompt"]','my instruction');
    await check('!selectNode().ref');
    await c('save','ex:both','ex:finish:test','ex:finish:ui','cfg:block:api','cfg:recover:api','ex:finish:api','ex:join','ex:select:api','cfg:edit:run:api');
    await p.fill('#taskText','new contract');
    await p.fill('#changeWhy','new');
    await c('cfg:apply:run:api');
    await check("stage(current(),'ui').evidence&&stage(current(),'test').evidence&&stage(current(),'join').st==='pending'&&stage(current(),'api').st==='active'");
  },
  async function dayNight({p,c,check}){
    await c('daydemo');
    await c('decide:s5','agree');
    await check('current().night && due(current())===1200');
    await c('unlock','oc:s6:','close','tab:team','oc:s6:1');
    await check("document.querySelector('dialog').textContent.includes('agent1')");
    await c('close','step','step','step','step');
    await check('current().night && due(current())===1980');
    await c('unlock','step','decide:s10','agree');
    await check("status(current())==='done'");
    await c('nav:home','daydemo','time','jump:1200');
    await check("status(current())==='review'");
    await c('decide:s5','agree');
    await check("devNode(current()).st==='active'");
    await c('nav:home','daydemo','time','jump:1920','decide:s5','agree');
    await check('current().night && due(current())===2640');
    await p.setViewportSize({width:390,height:844});
    await check('document.body.scrollWidth<=390');
    await p.setViewportSize({width:1366,height:840});
    await c('nav:home','fork:shift','window');
    await p.fill('#fromT','21:30');
    await p.fill('#toT','06:30');
    await c('applyWindow','save','sample','preview','start');
    await check('due(current())===1290');
    await c('unlock','step');
    await check("current().night");
    await c('nav:home','pick:standard'.replace('pick:standard','choose'),'pick:standard','sample','preview','start','step','step','decide:plan','agree','step','fault','again:qa');
    await p.fill('#reason','retry');
    await c('doReason:retry','step','step','tab:out');
  },
  async function patterns({p,c,check}){
    await c('ex:parallel');
    await c('ex:break:api','ex:finish:test','ex:finish:ui');
    await check("stage(current(),'join').st==='pending'");
    await c('ex:retry:api','ex:finish:api','ex:join','ex:release','ex:loop','ex:red','ex:repair','ex:red','ex:repair','ex:red');
    await c('ex:more');
    await p.fill('#whyMore','ok');
    await c('ex:confirm','ex:repair','ex:green','ex:release','ex:view:results','proof:check','close','ex:start','ex:green','ex:release','ex:view:results');
    await check("status(current())==='done'");
    await c('ex:both');
    await p.setViewportSize({width:390,height:844});
    await check('document.body.scrollWidth<=390');
    await c('ex:auto');
    await p.waitForFunction(()=>status(current())==='done',null,{timeout:20000});
  }
]
try{
  for(const scenario of scenarios){
    const p=await browser.newPage({viewport:{width:1440,height:940}})
    const errors=[]
    p.on('pageerror',error=>errors.push(error))
    p.setDefaultTimeout(4500)
    await p.goto(new URL('studio-v3.html',import.meta.url).href)
    const c=async(...ids)=>{
      for(const id of ids)await p.locator('[data-do="'+id+'"]:visible').first().click()
    }
    const check=async s=>{if(!await p.evaluate(s))throw Error(s)}
    await scenario({p,c,check})
    if(errors.length)throw errors[0]
    await p.close()
    console.log('PASS',scenario.name)
  }
}finally{await browser.close()}
