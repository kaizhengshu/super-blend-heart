import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {portal} from './portal.mjs'

const checksum=char=>char.repeat(64)
const pending={version:'旅行 v2',runId:'wf-'+'1'.repeat(32),attempt:2,commit:checksum('a')}
const active={...pending,build:checksum('b'),environment:'lab-staging',confirmed:false}
const traceId='11111111-2222-4333-8444-555555555555'
const scenario={id:'travel',label:'行李折扣',case:{id:'TRAVEL-BAG-CAP-40',sku:'bag-23kg',quantity:2,expectedDiscountCents:4000},products:[['bag-23kg',24000]]}
const result={id:scenario.case.id,version:pending.version,build:active.build,runId:pending.runId,candidateAttempt:2,traceId,expectedDiscountCents:4000,
 lookup:{status:200},quote:{status:200,body:{discountCents:3500}},pass:false}

class Element {
 constructor(){this.value='';this.textContent='';this.checked=false;this.disabled=false;this.hidden=false;this.events={};this.dataset={};this.children=[]}
 replaceChildren(...children){this.children=children;this.textContent='';this.value=children[0]?.value||''}
 append(...children){this.children.push(...children)}
 add(child){this.append(child)}
 get childElementCount(){return this.children.length}
 get options(){return this.children}
 addEventListener(name,cb){this.events[name]=cb}
 setAttribute(){}
 reportValidity(){return true}
 focus(){}
 select(){}
}
class Option {constructor(text,value){this.textContent=text;this.value=value}}
function browser(role,replies,search=''){
 const html=portal(role), elements=new Map()
 for(const [,id] of html.matchAll(/\sid="([^"]+)"/g))elements.set(id,new Element())
 const $=id=>elements.get(id)
 if(role==='qa'){
   const named=new Map(['id','quantity','expectedDiscountCents'].map(key=>[key,new Element()]))
   $('create').elements={namedItem:key=>key==='sku'?$('sku'):named.get(key)}
 }
 if(role==='log')$('search').elements={namedItem:key=>key==='traceId'?$('trace-id'):$('build')}
 const calls=[], copied=[]
 vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{
   document:{body:{dataset:{role}},getElementById:$,createElement:()=>new Element()},
   Option,URLSearchParams,location:{search},
   navigator:{clipboard:{writeText:async value=>{copied.push(value)}}},
   FormData:class {
     constructor(form){this.values=Object.entries(form.values||{})}
     [Symbol.iterator](){return this.values.values()}
     get(key){return this.values.find(item=>item[0]===key)?.[1]}
   },
   fetch:async(path,options)=>{
     const item=replies.shift()
     calls.push({path,method:options.method||'GET',body:options.body&&JSON.parse(options.body)})
     if(!item)throw Error('Unexpected request '+path)
     return {ok:!item.status||item.status<400,status:item.status||200,json:async()=>item.body}
   }
 })
 return {$,calls,copied,async submit(form,button,values){
   const currentTarget=$(form)
   currentTarget.values=values
   currentTarget.events.submit({currentTarget,submitter:button?$(button):new Element(),preventDefault(){}})
   await flush()
 }}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const visible=el=>[el.textContent,...el.children.flatMap(visible)].join(' ')

test('release separates deploy and human confirmation; uses the active build from matching run and attempt',async()=>{
 const ui=browser('release',[{body:{pending,versions:[pending],active:{...active,attempt:1}}},
   {body:active},{body:{...active,confirmed:true,confirmedAt:'2026-12-18T16:00:01.123Z'}}])
 await flush()
 assert.equal(ui.$('confirm-submit').disabled,true)
 assert.equal(ui.$('deploy-submit').disabled,false)
 assert.match(ui.$('overview-state').textContent,/待部署/)
 await ui.submit('deploy','deploy-submit',{version:pending.version})
 assert.match(ui.$('overview-state').textContent,/等待人工确认/)
 assert.equal(ui.$('deploy-submit').disabled,true)
 assert.equal(ui.$('build').value,active.build)
 ui.$('reviewed').checked=true
 ui.$('reviewed').events.input()
 assert.equal(ui.$('confirm-submit').disabled,false)
 await ui.submit('confirm','confirm-submit',{build:active.build})
 assert.match(ui.$('overview-state').textContent,/已确认/)
 assert.match(visible(ui.$('overview-facts')),/确认时间（北京时间） 2026-12-19 00:00:01\.123/)
 assert.equal(ui.$('confirm-submit').disabled,true)
 assert.deepEqual(ui.calls.map(call=>call.path),['api/versions','api/deploy','api/confirm'])
})

test('release retains actual API error evidence and blocks stale controls until a refresh',async()=>{
 const ui=browser('release',[{body:{pending,versions:[pending]}},{status:409,body:{error:'另有待测版本'}}])
 await flush()
 await ui.submit('deploy','deploy-submit',{version:pending.version})
 assert.match(ui.$('overview-state').textContent,/未核实/)
 assert.equal(ui.$('deploy-submit').disabled,true)
 assert.match(ui.$('result').textContent,/另有待测版本/)
})

test('QA renders server scenario and actual failure versus expectation, with an exact copyable log pair',async()=>{
 const ui=browser('qa',[{body:{cases:[],reports:[],release:{...active,confirmed:true},pending,readyForTesting:true,scenario}},
   {body:scenario.case},{body:result}])
 await flush()
 assert.match(visible(ui.$('scenario-facts')),/TRAVEL-BAG-CAP-40/)
 assert.deepEqual(ui.$('sku').options.map(option=>option.value),['','bag-23kg'])
 assert.match(visible(ui.$('scenario-facts')),/4000/)
 assert.equal(ui.$('prefill-case').disabled,false)
 ui.$('prefill-case').events.click()
 assert.equal(ui.$('create').elements.namedItem('id').value,scenario.case.id)
 assert.equal(ui.$('create').elements.namedItem('quantity').value,2)
 assert.equal(ui.calls.length,1,'prefill does not save or test')
 await ui.submit('create','create-submit',Object.fromEntries(Object.entries(scenario.case).map(([k,v])=>[k,String(v)])))
 await ui.submit('run','run-submit',{id:scenario.case.id})
 assert.equal(ui.calls.at(-1).body.expectedBuild,active.build)
 const card=ui.$('review-result')
 assert.match(visible(card),/断言未通过/)
 assert.match(visible(card),/实际折扣（分） 3500/)
 assert.match(visible(card),/预期折扣（分） 4000/)
 assert.match(ui.$('result').textContent,/"pass": false/)
 const pair=card.children.find(child=>child.className==='copy').children[0]
 await pair.events.click()
 assert.equal(ui.copied[0],new URLSearchParams({traceId,build:active.build}).toString())
})

test('log paste does not run automatically, then queries the exact two values and preserves JSON',async()=>{
 const at='2026-12-18T20:42:42.742Z'
 const ui=browser('log',[{body:{traceId,build:active.build,events:[{at,kind:'http',event:'quote',status:200}]}}])
 await ui.submit('paste',null,{query:new URLSearchParams({traceId,build:active.build}).toString()})
 assert.equal(ui.calls.length,0)
 assert.equal(ui.$('trace-id').value,traceId)
 assert.equal(ui.$('build').value,active.build)
 await ui.submit('search',null,{traceId,build:active.build})
 assert.equal(ui.calls[0].path,'api/logs?'+new URLSearchParams({traceId,build:active.build}))
 assert.match(visible(ui.$('review-result')),/quote/)
 assert.match(visible(ui.$('review-result')),/2026-12-19 · 北京时间/)
 assert.match(visible(ui.$('review-result')),/04:42:42\.742/)
 assert.doesNotMatch(visible(ui.$('review-result')),/T20:42/)
 assert.ok(ui.$('result').textContent.includes(at), 'raw receipt keeps the wire timestamp')
 assert.match(ui.$('result').textContent,/"status": 200/)
})

test('events spanning midnight display both local dates and leave invalid timestamps marked unknown',async()=>{
 const events=[
  {at:'2026-12-18T15:59:59.123Z',event:'before',kind:'sql'},
  {at:'2026-12-18T16:00:00.123Z',event:'after',kind:'business'},
  {at:'2026-02-30T16:00:00.123Z',event:'bad-utc',kind:'sql'}
 ]
 const ui=browser('log',[{body:{traceId,build:active.build,events}}])
 await ui.submit('search',null,{traceId,build:active.build})
 const view=visible(ui.$('review-result'))
 assert.match(view,/2026-12-18 23:59:59\.123/)
 assert.match(view,/2026-12-19 00:00:00\.123/)
 assert.match(view,/时间待核实/)
 assert.ok(ui.$('result').textContent.includes(events[2].at))
})

test('log result that mismatches the query is not presented as an authoritative event',async()=>{
 const ui=browser('log',[{body:{traceId,build:checksum('c'),events:[{event:'wrong-build'}]}}])
 await ui.submit('search',null,{traceId,build:active.build})
 assert.match(ui.$('status').textContent,/不匹配/)
 assert.equal(ui.$('review-result').hidden,true)
 assert.match(ui.$('result').textContent,/wrong-build/)
})

test('QA preserves old results but disables Run while a new candidate awaits deployment',async()=>{
 const old={...active,attempt:1,version:'旅行 v1',confirmed:true}
 const ui=browser('qa',[{body:{cases:[scenario.case],reports:[{...result,version:old.version,candidateAttempt:old.attempt}],release:old,pending,readyForTesting:false,scenario}}])
 await flush()
 assert.equal(ui.$('run-submit').disabled,true)
 assert.match(ui.$('overview-state').textContent,/新候选尚未放行/)
 assert.match(visible(ui.$('review-result')),/已记录结果/)
 await ui.submit('run','run-submit',{id:scenario.case.id})
 assert.equal(ui.calls.length,1,'no request for outdated deployment')
})
