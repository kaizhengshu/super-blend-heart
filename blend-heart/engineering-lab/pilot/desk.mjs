import {createServer} from 'node:http'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {once} from 'node:events'
import {readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'

const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const idOf=x=>/^wf-[a-f0-9]{32}$/.test(x)
const same=(left,right)=>{const a=Buffer.from(left||''),b=Buffer.from(right);return a.length===b.length&&timingSafeEqual(a,b)}
const safeRead=async path=>readFile(path,'utf8').then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return null;throw e})
const evidenceStyle=`.build-details{margin-top:5px}.build-details summary{width:fit-content;max-width:100%;color:#15584c;padding:4px 0}.build-details summary:focus-visible{outline:3px solid #db7d19;outline-offset:3px;border-radius:4px}.build-details summary code{white-space:nowrap}.build-details .build-full{background:#f3f6f8;padding:7px 10px;border-radius:8px}.build-full code{display:block;overflow-wrap:anywhere}.badge.unknown{background:#fff0d4;color:#714511}.unknown-next{font-weight:650}.unknown-next a{white-space:nowrap}main>article p{margin:6px 0}.qa-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:12px 0}.qa-stats div{background:#f3f6f8;padding:7px 10px;border-radius:8px}.qa-stats dt{font-size:.82rem;color:#4e656b}.qa-stats dd{margin:0;font-weight:650}.badge.failed{background:#f9ece7;color:#862318}summary{cursor:pointer;padding:6px 0}article>details{margin-top:10px}article>details pre{max-height:24rem;overflow:auto}@media(max-width:500px){main{margin:22px auto;padding:0 14px}h1{font-size:27px}article{padding:13px 15px}}`
function qaCard(record) {
  const {round,attempt,pass,summary,build}=record
  const source=record.candidateApp?.p06Supervision
  const counts=[source?.peakWorkers,...['reachability','split','supervisor'].map(role=>source?.counters?.[role])]
  const showWorkers=typeof build==='string'&&source?.candidateBuild===build&&source?.parent?.runId===record.runId&&source?.parent?.attempt===attempt&&
    source?.parent?.nodeId==='qa'&&source?.verdict==='candidate_ready'&&source.approvalGranted===false&&
    source.externalGatesChanged===false&&counts.every(number=>Number.isSafeInteger(number)&&number>=1)
  const labels=['最高同时运行','仓可达性检查','拆仓承诺检查','独立复核']
  const stats=showWorkers?`<h3>跨仓并行检查</h3><dl class="qa-stats">${labels.map((label,i)=>`<div><dt>${label}</dt><dd>${counts[i]} ${i?'次':'个'}</dd></div>`).join('')}</dl>
    ${Array.isArray(source.events)&&source.events.some(e=>e.type==='targeted_rework'&&e.role==='split')?'<p>首次拆仓承诺未通过复核，只重跑该分支。</p>':''}
    <p class="muted">并行检查只生成验收证据，不能替代发布批准。</p>`:''
  return `<article><h2>端到端验收</h2><span class="badge${pass===true?'':' failed'}">第 ${escape(round)} 轮 · ${pass===true?'通过':pass===false?'失败':'待核对'}</span>
    ${summary?`<p>${escape(summary)}</p>`:''}${stats}
    <details><summary>查看原始测试与日志</summary><pre>${escape(JSON.stringify(record,null,2))}</pre></details></article>`
}
function candidateVersion(candidate) {
  const digest=typeof candidate.build==='string'?candidate.build:''
  const short=digest.length>12?digest.slice(0,12)+'…':digest
  return `<details class="build-details"><summary>第 ${escape(candidate.round)} 轮 · 制品 <code>${escape(short||'未登记')}</code></summary>
    <p class="build-full">完整制品摘要<code>${escape(digest||'未登记')}</code></p></details>`
}
const style=`*{box-sizing:border-box}body{margin:0;background:#f3f6f8;color:#132b32;font:16px/1.55 system-ui,sans-serif}main{margin:35px auto;padding:0 20px;max-width:940px}h1{font-size:34px;margin-bottom:3px}.muted,small{color:#4e656b}nav{margin:18px 0;display:flex;gap:16px;flex-wrap:wrap}a{color:#146456}article{background:white;border:1px solid #d0dfdf;border-radius:14px;margin:14px 0;padding:16px 22px}h2{font-size:20px;margin:0 0 8px}.badge{display:inline-block;padding:2px 9px;background:#daf1e9;border-radius:8px;color:#034437}button{border:0;border-radius:7px;background:#0b6956;color:white;padding:9px 14px;cursor:pointer;font:inherit}button:focus-visible,a:focus-visible{outline:3px solid #db7d19;outline-offset:3px}code{overflow-wrap:anywhere}form{margin-top:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:.88rem}.err{color:#862318}.empty{padding:24px;border:1px dashed #778d8d;border-radius:14px}`
export async function startPilotDesk({backend,out,control,storefront}){
  const access=randomBytes(24).toString('hex')
  let host
  const server=createServer(async(req,res)=>{
    const html=(code,title,content)=>{
      res.writeHead(code,{'content-type':'text/html;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
        'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
      res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>${style+evidenceStyle}</style><main>${content}</main></html>`)
    }
    const redirect=(to,headers={})=>{res.writeHead(303,{location:to,'cache-control':'no-store',...headers});res.end()}
    const deny=()=>html(403,'无法访问','<h1>无法访问</h1><p>请从本次隔离演练的本地入口打开。</p>')
    try{
      if(req.headers.host!==host)return deny()
      const u=new URL(req.url,'http://'+host)
      if(req.method==='GET'&&u.pathname==='/open'&&same(u.searchParams.get('key'),access)){
        return redirect('/',{'set-cookie':'bh_pilot_operator='+access+'; HttpOnly; SameSite=Strict; Path=/'})
      }
      if(!same(req.headers.cookie?.match(/(?:^|;\s*)bh_pilot_operator=([0-9a-f]{48})(?:;|$)/)?.[1],access))return deny()
      const menu=`<nav><a href="${backend.url}/flows/templates">回融核模板</a><a href="/">版本与测试证据</a>${storefront?`<a href="${storefront}">打开 C 端商城</a>`:''}</nav>`
      if(req.method==='POST'&&['/deploy','/product','/settlement'].includes(u.pathname)){
        if(req.headers.origin!=='http://'+host)return deny()
        const chunks=[];let size=0
        for await(const b of req){size+=b.length;if(size>2048)return deny();chunks.push(b)}
        const form=new URLSearchParams(Buffer.concat(chunks).toString()), runId=form.get('runId')
        if(!idOf(runId))return deny()
        const {run}=await backend.api('/runs/'+runId)
        if(!run.template.name.startsWith('公司研发试点 · '))return deny()
        if(u.pathname==='/settlement'){
          const r=await control.simulateSettlement({runId,type:form.get('type'),orderId:form.get('orderId'),mode:form.get('mode')})
          const status=String(r.order?.status||r.code)
          return redirect('/settlement?runId='+runId+'&status='+encodeURIComponent(status))
        }
        if(u.pathname==='/settlement'){
        const runId=u.searchParams.get('runId')
        if(!idOf(runId))return deny()
        const {stock}=await control.simulateSettlement({runId,stock:true})
        const status=u.searchParams.get('status')
        const lab={paid:'已模拟到账，库存已结算','compensation-pending':'模拟补偿待处理，未把业务标成支付完成',RULE_CHANGED:'测试扣减规则已切换'}[status]
        return html(200,'隔离付款与库存',`<h1>隔离付款与库存</h1><p class="muted">没有真实扣款、退款或通知。此页只操作当前测试候选专属库存。</p>${menu}
          <p>现有 ${escape(stock.onHand)} · 预占 ${escape(stock.reserved)} · 可售 ${escape(stock.available)}</p>
          ${lab?`<p role="status">${escape(lab)}</p>`:''}
          <article><h2>选择当前测试规则</h2><form method="post" action="/settlement"><input type="hidden" name="runId" value="${runId}"><input type="hidden" name="type" value="rule">
          <label>扣减时点 <select name="mode"><option value="reserve-on-order">拍下预占</option><option value="deduct-on-payment">付款才扣</option></select></label> <button>切换测试规则</button></form></article>
          <article><h2>模拟收到付款</h2><form method="post" action="/settlement"><input type="hidden" name="runId" value="${runId}"><input type="hidden" name="type" value="payment">
          <label>测试订单号 <input name="orderId" required autocomplete="off"></label> <button>发送合成事件</button></form></article>`)
      }
      if(u.pathname==='/product'){
          await control.manageProduct({runId,sku:form.get('sku'),revision:Number(form.get('revision')),unitPriceCents:Number(form.get('unitPriceCents'))})
          return redirect('/product?runId='+runId+'&changed=1')
        }
        if(run.nodes.stageSign?.review!=='human'||run.nodes.stageSign.status!=='review')return deny()
        const request={runId,round:Number(form.get('round')),build:form.get('build')}
        // Another tab can retain an old submit button after a restart.
        // An unresolved original request is read-only even from that form.
        const previous=await control.lookupDeployment?.(request).catch(()=>null)
        if(previous?.status==='pending'&&previous.completion==='unknown')return redirect('/')
        try{await control.deploy(request)}catch(error){
          // A failure to receive the POST response does not imply that the
          // external side effect failed. Query before showing retry.
          if(!control.lookupDeployment)throw error
          const known=await control.lookupDeployment(request).catch(()=>null)
          if(known?.status==='accepted')return redirect('/?deployment=recovered')
          if(known?.status==='pending')return redirect('/')
          throw error
        }
        return redirect('/')
      }
      if(req.method!=='GET')return deny()
      if(u.pathname==='/settlement'){
        const runId=u.searchParams.get('runId')
        if(!idOf(runId))return deny()
        const {stock}=await control.simulateSettlement({runId,stock:true})
        const status=u.searchParams.get('status')
        const lab={paid:'已模拟到账，库存已结算','compensation-pending':'模拟补偿待处理，未把业务标成支付完成',RULE_CHANGED:'测试扣减规则已切换'}[status]
        return html(200,'隔离付款与库存',`<h1>隔离付款与库存</h1><p class="muted">没有真实扣款、退款或通知。此页只操作当前测试候选专属库存。</p>${menu}
          <p>现有 ${escape(stock.onHand)} · 预占 ${escape(stock.reserved)} · 可售 ${escape(stock.available)}</p>
          ${lab?`<p role="status">${escape(lab)}</p>`:''}
          <article><h2>选择当前测试规则</h2><form method="post" action="/settlement"><input type="hidden" name="runId" value="${runId}"><input type="hidden" name="type" value="rule">
          <label>扣减时点 <select name="mode"><option value="reserve-on-order">拍下预占</option><option value="deduct-on-payment">付款才扣</option></select></label> <button>切换测试规则</button></form></article>
          <article><h2>模拟收到付款</h2><form method="post" action="/settlement"><input type="hidden" name="runId" value="${runId}"><input type="hidden" name="type" value="payment">
          <label>测试订单号 <input name="orderId" required autocomplete="off"></label> <button>发送合成事件</button></form></article>`)
      }
      if(u.pathname==='/product'){
        const runId=u.searchParams.get('runId')
        if(!idOf(runId))return deny()
        const rows=await Promise.all(['keyboard','mug'].map(async sku=>{
          const product=await control.manageProduct({runId,sku})
          return `<article><h2>${escape(product.name)} · ${sku}</h2><p>当前版本 ${escape(product.revision)} · 可用库存 ${escape(product.available)}</p>
            <form method="post" action="/product"><input type="hidden" name="runId" value="${runId}"><input type="hidden" name="sku" value="${sku}"><input type="hidden" name="revision" value="${escape(product.revision)}">
            <label>演练价（分） <input name="unitPriceCents" required type="number" min="1" max="999999" value="${escape(product.unitPriceCents)}"></label> <button>保存新价格</button></form></article>`
        }))
        return html(200,'商品基础管理',`<h1>商品基础管理</h1><p class="muted">仅改变本轮测试实例。旧订单保留原价，旧详情重提时需重新确认。</p>${menu}${u.searchParams.get('changed')==='1'?'<p role="status">价格已更新</p>':''}${rows.join('')}`)
      }
      if(u.pathname==='/evidence'){
        const runId=u.searchParams.get('runId')
        if(!idOf(runId))return deny()
        const names=(await readdir(join(out,runId)).catch(e=>{if(e.code==='ENOENT')return [];throw e}))
          .filter(f=>/^(?:(?:qa|quality|stage)-[1-9]\d*|release)\.json$/.test(f))
          .sort((a,b)=>Number(b.startsWith('qa-'))-Number(a.startsWith('qa-'))||b.localeCompare(a,'en',{numeric:true}))
        const rows=await Promise.all(names.map(async file=>{
          const record=await safeRead(join(out,runId,file))
          if(!record)return ''
          if(file.startsWith('qa-'))return qaCard(record)
          const label=file.startsWith('quality-')?'质量门禁 · 第 '+record.round+' 轮 · '+record.testsPassed+' 项':
            file.startsWith('stage-')?'部署回执 · 第 '+record.round+' 轮':'模拟上线及健康记录'
          return `<details><summary>${escape(label)}</summary><pre>${escape(JSON.stringify(record,null,2))}</pre></details>`
        }))
        return html(200,'执行证据',`<h1>执行证据</h1>${menu}${rows.join('')||'<p>尚未生成证据。</p>'}`)
      }
      if(u.pathname!=='/')return html(404,'未找到','<h1>页面不存在</h1>')
      const {runs}=await backend.api('/runs')
      const pilot=runs.filter(r=>r.template.name.startsWith('公司研发试点 · ')&&idOf(r.id))
      const cards=await Promise.all(pilot.map(async r=>{
        const dir=join(out,r.id),candidate=await safeRead(join(dir,'candidate.json'))
        const lookup=candidate&&await control.lookupDeployment?.({runId:r.id,round:candidate.round,build:candidate.build}).catch(()=>null)
        const staged=candidate&&!control.lookupDeployment&&await safeRead(join(dir,'stage-'+candidate.round+'.json'))
        const live=r.nodes.stageSign?.review==='human'&&r.nodes.stageSign.status==='review'
        const ready=lookup?.status==='accepted'||Boolean(candidate&&staged?.build===candidate.build)
        const pending=lookup?.status==='pending'
        const unknown=pending&&lookup.completion==='unknown'
        const preview=ready&&control.preview(r.id,candidate.round,candidate.build)
        return `<article><h2>${escape(r.inputs.title||r.template.name)}</h2><span class="badge${unknown?' unknown':''}">${unknown?'结果待核实':r.status==='done'?'已归档 · 模拟上线通过':live&&ready?'本轮已部署 · 等融核确认':live&&pending?'部署处理中，等待回执':live?'等操作员部署':ready?'测试制品已部署':r.status==='running'?'流程运行中':'流程状态：'+escape(r.status)}</span>
        ${candidate?candidateVersion(candidate):''}
        ${unknown?'<p class="unknown-next">已登记原部署请求，但未收到回执。先 <a href="/">刷新核对原请求</a> 或查看本轮证据；不要重新部署。</p>':''}
        ${live&&candidate&&!pending&&(!ready||lookup?.mounted===false)?`<form method="post" action="/deploy"><input type="hidden" name="runId" value="${r.id}"><input type="hidden" name="round" value="${candidate.round}"><input type="hidden" name="build" value="${escape(candidate.build)}"><button>${ready?'恢复本轮测试环境':'部署并确认可测'}</button></form>`:''}
        ${live&&ready?'<p class="muted">现在回融核批准「人工部署测试环境并确认制品」。</p>':''}
        <p>${preview?`<a href="${preview}">打开本轮商品页</a> · <a href="${preview}/lab">进阶业务验收</a> · <a href="/product?runId=${r.id}">管理商品</a> · <a href="/settlement?runId=${r.id}">模拟付款</a> · `: ''}<a href="${backend.url}/flows/instances/${r.id}">打开融核实例</a> · <a href="/evidence?runId=${r.id}">看本轮测试/日志</a></p></article>`
      }))
      return html(200,'试点版本与测试证据',`<h1>版本与测试证据</h1>${u.searchParams.get('deployment')==='recovered'?'<p role="status">已查到原部署回执，没有重复部署。</p>':''}<p class="muted">仅本地模拟。冻结候选、人工部署和融核验收分别留痕，不连接公司或生产。</p>${menu}${cards.join('')||'<div class="empty">尚无演练实例。回融核选择需求，走完评审和候选构建后再到这里部署。</div>'}`)
    }catch(e){return html(409,'尚未完成',`<h1>当前不能继续</h1><p class="err">${escape(e.message)}</p><a href="/">返回版本台刷新</a>`)}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  host='127.0.0.1:'+server.address().port
  return {url:'http://'+host+'/open?key='+access,close:()=>new Promise(r=>server.close(r))}
}
