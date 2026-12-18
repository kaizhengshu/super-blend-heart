const views = {
  release: {
    title: '测试环境发布台',
    lead: '选定代码版本，部署到测试环境，再单独确认。此页面不会发布到生产环境。',
    actions: `
      <section><div class="section-head"><h2>1. 部署候选版本</h2><button type="button" class="secondary" id="load">刷新版本</button></div>
        <form id="deploy">
          <label for="version">候选版本</label>
          <select id="version" name="version" required disabled><option value="">请先读取候选版本</option></select>
          <button type="submit" id="deploy-submit" disabled>部署到测试环境</button>
        </form>
      </section>
      <section><h2>2. 确认测试发布</h2>
        <p>先核对回执中的版本和环境，再确认对应构建。确认后用例平台才能访问测试环境；不会部署到生产环境。</p>
        <form id="confirm">
          <label for="build">测试构建编号</label>
          <input id="build" name="build" required maxlength="64" pattern="[a-f0-9]{64}" autocomplete="off" placeholder="填写部署回执中的 SHA-256">
          <label class="checkbox"><input type="checkbox" id="reviewed" required>我已核对该构建的版本和测试环境</label>
          <button type="submit" id="confirm-submit" disabled>确认此构建</button>
        </form>
      </section>`,
  },
  qa: {
    title: '用例验证平台',
    lead: '在已确认的测试构建上执行用例，按构建和 Trace ID 查证每次结果。',
    actions: `
      <section><div class="section-head"><h2>登记验收用例</h2><button type="button" class="secondary" id="load">刷新用例</button></div>
        <div class="case-guide" id="scenario-guide" hidden><b id="scenario-title"></b><p id="scenario-next"></p><dl class="facts" id="scenario-facts"></dl><button type="button" class="secondary" id="prefill-case" disabled>填入本场景参数</button></div>
        <form id="create">
          <div class="pair">
            <label>用例编号<input name="id" required maxlength="40" pattern="[A-Z0-9\\-]{1,40}" autocomplete="off" placeholder="例如 TRAVEL-BAG-CAP-40"></label>
            <label>商品 SKU<select name="sku" id="sku" required disabled><option value="">等待读取测试商品</option></select></label>
            <label>购买数量<input name="quantity" type="number" min="1" max="20" step="1" required inputmode="numeric" value="1"></label>
            <label>预期折扣（分）<input name="expectedDiscountCents" type="number" min="0" step="1" required inputmode="numeric" value="0"></label>
          </div>
          <button type="submit" id="create-submit" disabled>保存用例</button>
        </form>
      </section>
      <section><h2>执行已有用例</h2>
        <p>填写已登记的编号，运行并查看实际返回值。</p>
        <form id="run"><label for="case-id">用例编号</label>
          <input id="case-id" name="id" list="case-ids" required maxlength="40" pattern="[A-Z0-9\\-]{1,40}" autocomplete="off"><datalist id="case-ids"></datalist>
          <button type="submit" id="run-submit" disabled>运行用例</button>
        </form>
      </section>`,
  },
  log: {
    title: '测试服务日志',
    lead: '同时按请求追踪编号和测试构建定位日志，只显示与这两个标识都匹配的记录。',
    actions: `
      <section><h2>查询条件</h2>
        <form id="paste"><label for="query-copy">从用例结果粘贴查询参数（可选）</label>
          <input id="query-copy" name="query" maxlength="200" autocomplete="off" placeholder="traceId=…&amp;build=…">
          <button type="submit" class="secondary">填入查询条件</button>
        </form>
        <form id="search">
          <label for="trace-id">请求追踪编号</label>
          <input name="traceId" id="trace-id" required maxlength="36" pattern="[a-f0-9\\-]{36}" autocomplete="off" placeholder="如测试回执中的 traceId">
          <label for="build">测试构建编号</label>
          <input name="build" id="build" required maxlength="64" pattern="[a-f0-9]{64}" autocomplete="off" placeholder="如发布回执中的 build">
          <button type="submit">查询日志</button>
        </form>
      </section>`,
  },
}

const style = `
:root{color-scheme:light;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;color:#142338;background:#f4f7fb;font-size:15px}
*{box-sizing:border-box}
body{margin:0}
header,main{width:min(100% - 32px,1100px);margin-inline:auto}
header{padding:36px 0 25px}
.eyebrow{color:#1d5c82;font-weight:700;letter-spacing:.035em;font-size:.8rem}
h1,h2,p{margin:0}
h1{font-size:clamp(1.8rem,4vw,2.8rem);line-height:1.2;margin:8px 0}
p{line-height:1.55;color:#43566b}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:18px;padding-bottom:35px;align-items:start}
.overview{grid-column:1/-1;border-top:3px solid #4683b1}
.overview[data-tone=pass]{border-top-color:#24804f}
.overview[data-tone=fail]{border-top-color:#ae3a43}
.overview[data-tone=wait]{border-top-color:#a86a17}
.overview .next{font-weight:600}
.facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 16px;margin:14px 0 0}
.facts div{min-width:0;padding:7px 9px;border:1px solid #dce5ef;border-radius:8px}
.facts dt{font-size:.8rem;color:#43566b}
.facts dd{margin:3px 0 0;overflow-wrap:anywhere;font-size:.88rem;font-weight:600}
.review-result{margin:14px 0}
.review-result[hidden]{display:none}
.review-result h3{margin:0;font-size:1.05rem}
.review-result[data-tone=pass] h3{color:#16623a}
.review-result[data-tone=fail] h3{color:#9d1826}
.review-result .facts{grid-template-columns:repeat(2,minmax(0,1fr))}
.review-result .fact-code{font: .82rem/1.4 ui-monospace,monospace}
.review-result .copy{display:flex;gap:8px;flex-wrap:wrap;margin:11px 0 6px}
.review-result .log-events{display:grid;padding-left:20px;gap:6px;font-size:.9rem;overflow-wrap:anywhere}
.review-result .log-events time{font-variant-numeric:tabular-nums;color:#40566e;margin-right:.5em}
.audit{border-top:1px solid #d7e2ee;padding-top:11px;margin-top:12px}
.audit summary{font-weight:650;cursor:pointer}
.actions{display:grid;gap:14px;min-width:0}
section{background:#fff;border:1px solid #d7e2ee;border-radius:14px;padding:18px;min-width:0}
h2{font-size:1.1rem;line-height:1.3}
section p{margin-top:8px;font-size:.87rem}
.section-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
form{display:grid;gap:8px;margin:16px 0 0}
label{font-size:.9rem;font-weight:600}
input,select,button{font:inherit}
input:not([type=checkbox]),select{padding:9px 10px;border:1px solid #98aabd;border-radius:8px;color:inherit;background:#fff;width:100%;min-width:0}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
.pair label{display:grid;gap:5px}
.case-guide{margin-top:12px;padding:11px;border:1px solid #d7e2ee;border-radius:9px;background:#f4f8fc}.case-guide .facts{grid-template-columns:repeat(2,minmax(0,1fr))}
.checkbox{display:flex;align-items:center;gap:8px;font-size:.86rem}
button{justify-self:start;background:#14517c;color:white;border:1px solid transparent;border-radius:8px;padding:9px 12px;font-weight:650;cursor:pointer}
form button{margin-top:6px}
button.secondary{font-size:.85rem;background:#edf4fb;color:#14517c;border-color:#b7cddd}
button[disabled]{opacity:.65;cursor:not-allowed}
:where(button,input,select):focus-visible{outline:3px solid #366fc9;outline-offset:3px}
.status{min-height:1.5em}
.status[data-error=true]{color:#a2232b;font-weight:650}
pre{margin:12px 0 0;min-height:6em;max-height:65vh;overflow:auto;background:#12263a;color:#eff5ff;border-radius:9px;padding:14px;font: .85rem/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:740px){main{grid-template-columns:1fr}header{padding-top:24px}.facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:420px){button{min-height:44px}.facts,.review-result .facts{grid-template-columns:1fr}}
@media(max-width:340px){.pair{grid-template-columns:1fr}}
`

// Platform evidence stays in UTC. Only the operator-facing presentation uses
// the portal's fixed UTC+08:00 business clock. Never infer a zone for bad data.
function beijingPortalTime(at){
  if(typeof at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(at))return null
  const original=new Date(at)
  if(!Number.isFinite(original.valueOf())||original.toISOString()!==at.replace(/(:\d{2})Z$/, '$1.000Z'))return null
  const [day,clock]=new Date(original.valueOf()+28800000).toISOString().slice(0,-1).split('T')
  return {day,clock,full:day+' '+clock}
}

const client = String.raw`
${beijingPortalTime.toString()}
const role=document.body.dataset.role
const $=id=>document.getElementById(id)
const result=$('result'), status=$('status'), details=$('review-result')
const traceValid=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)
const buildValid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
function showText(tag,value,classes){
  const el=document.createElement(tag)
  if(classes)el.className=classes
  el.textContent=value
  return el
}
function usable(value){return (typeof value==='string'&&value.trim()!=='')||(typeof value==='number'&&Number.isFinite(value))}
function fillFacts(container,entries){
  container.replaceChildren()
  for(const [label,value,code] of entries){
    if(!usable(value))continue
    const row=document.createElement('div')
    row.append(showText('dt',label),showText('dd',String(value),code?'fact-code':''))
    container.append(row)
  }
  container.hidden=!container.childElementCount
}
function overview(title,next,entries=[],tone='wait'){
  $('overview').dataset.tone=tone
  $('overview-state').textContent=title
  $('overview-next').textContent=next
  fillFacts($('overview-facts'),entries)
}
function publishedFacts(record){
  return [['版本',record?.version],['流程实例',record?.runId,true],['流程尝试',record?.attempt],
    ['制品 SHA-256',record?.build,true],['源版本摘要',record?.commit,true],['测试环境',record?.environment],
    ['确认时间（北京时间）',beijingPortalTime(record?.confirmedAt)?.full]]
}
function hideDetails(){details.hidden=true;details.replaceChildren()}
function detailsCard(title,tone='wait'){
  details.replaceChildren(showText('h3',title))
  details.hidden=false
  details.dataset.tone=tone
  return details
}
function displayFacts(container,entries){
  const factList=document.createElement('dl')
  factList.className='facts'
  fillFacts(factList,entries)
  container.append(factList)
}
function copyTools(container,traceId,build){
  if(!traceValid(traceId)||!buildValid(build))return
  const row=document.createElement('div')
  row.className='copy'
  const output=showText('p','复制后可在日志页面的查询参数框粘贴。')
  output.setAttribute('role','status')
  const pair=new URLSearchParams({traceId,build}).toString()
  for(const [label,value] of [['复制日志查询参数',pair],['复制 Trace ID',traceId],['复制构建编号',build]]){
    const button=showText('button',label,'secondary')
    button.type='button'
    button.addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText(value);output.textContent='已'+label+'。'}
      catch{
        const field=document.createElement('textarea')
        field.readOnly=true
        field.value=value
        field.setAttribute('aria-label','请手动复制')
        output.replaceChildren(showText('span','浏览器不允许自动复制，已选中内容，请手动复制。'),field)
        field.focus()
        field.select()
      }
    })
    row.append(button)
  }
  container.append(row,output)
}
let busy=false
let syncActions=()=>{}
function describe(message,error=false){
  status.textContent=message
  status.dataset.error=String(error)
}
function receipt(label,data,error=false){
  describe(label,error)
  result.textContent=JSON.stringify(data,null,2)??''
}
function requestError(server,statusCode){
  const detail=typeof server==='string'?server:server?.message??server?.error?.message??server?.error
  return typeof detail==='string'&&detail.trim()?detail:'接口返回 HTTP '+statusCode
}
async function call(path,body){
  const options={headers:{Accept:'application/json'},credentials:'same-origin',cache:'no-store'}
  if(body!==undefined){
    options.method='POST'
    options.headers['Content-Type']='application/json'
    options.body=JSON.stringify(body)
  }
  const response=await fetch(path.replace(/^\//,''),options)
  let data
  try{data=await response.json()}catch{throw Error('接口没有返回有效 JSON（HTTP '+response.status+'）')}
  if(!response.ok||data?.ok===false||data?.error)throw Object.assign(Error(requestError(data,response.status)),{data})
  return data
}
async function work(button,action,onFailure){
  if(busy)return
  busy=true
  const disabled=button?.disabled
  if(button)button.disabled=true
  syncActions()
  describe('正在等待接口回执…')
  try{await action()}catch(error){
    describe(error instanceof Error?error.message:'请求失败',true)
    result.textContent=error?.data===undefined?'本次操作没有取得有效回执。':JSON.stringify(error.data,null,2)
    onFailure?.(error)
  }finally{
    busy=false
    if(button)button.disabled=disabled
    syncActions()
  }
}
function onSubmit(id,action,onFailure){
  $(id).addEventListener('submit',event=>{
    event.preventDefault()
    if(event.submitter?.disabled||!event.currentTarget.reportValidity())return
    const values=Object.fromEntries(new FormData(event.currentTarget))
    work(event.submitter??event.currentTarget.querySelector('button'),()=>action(values),onFailure)
  })
}
function list(data,key){
  const array=Array.isArray(data)?data:data?.[key]??data?.items??data?.data?.[key]??data?.data
  return Array.isArray(array)?array:[]
}
function text(value){return typeof value==='string'?value.trim():''}
if(role==='release'){
  const version=$('version'), deploySubmit=$('deploy-submit'), confirmSubmit=$('confirm-submit'), buildInput=$('build'), reviewed=$('reviewed')
  let pending=null,active=null,validVersion=false,releaseKnown=false,scenario=null
  const sameRelease=()=>!!pending&&!!active&&pending.version===active.version&&
    usable(pending.runId)&&pending.runId===active.runId&&Number.isInteger(pending.attempt)&&pending.attempt===active.attempt&&
    buildValid(pending.commit)&&pending.commit===active.commit&&buildValid(active.build)
  syncActions=()=>{
    version.disabled=busy||!releaseKnown||!validVersion||sameRelease()
    deploySubmit.disabled=version.disabled||version.value!==pending?.version
    confirmSubmit.disabled=busy||!releaseKnown||!sameRelease()||active?.confirmed!==false||buildInput.value!==active.build||!reviewed.checked
  }
  function renderRelease(){
    if(!releaseKnown){
      overview('发布状态未核实','先刷新版本，取得当前待测版本和构建回执。')
    }else if(!pending){
      overview('等待流程登记候选','候选版本出现后，先部署，再确认测试构建。',active?[['上次构建',active.build,true]]:[])
    }else if(!sameRelease()){
      const facts=publishedFacts(pending)
      if(usable(scenario?.label))facts.unshift(['演练场景',scenario.label])
      if(active?.build)facts.push(['上次构建（不属于本轮）',active.build,true])
      overview('本轮候选待部署','核对候选版本和流程尝试后，点击「部署到测试环境」。',facts)
    }else if(active.confirmed===true){
      overview('本轮测试构建已确认','接下来到用例验证平台运行用例。确认只针对本次测试环境部署。',publishedFacts(active),'pass')
    }else if(active.confirmed===false){
      overview('已部署，等待人工确认','核对版本、尝试和构建编号，勾选后点击「确认此构建」。',publishedFacts(active))
    }else{
      overview('已读取构建，确认状态未知','请刷新版本，核对构建回执。',publishedFacts(active))
    }
    syncActions()
  }
  function setActive(data){
    const old=active
    active=data??null
    if(!sameRelease()||old?.build!==active.build||old?.attempt!==active.attempt||old?.runId!==active.runId||active.confirmed===true){
      buildInput.value=sameRelease()?active.build:''
      reviewed.checked=false
    }
    renderRelease()
  }
  function releaseFailed(){
    // A transport/server error may be ambiguous. Do not keep an old
    // receipt's buttons enabled until the authoritative state is re-read.
    releaseKnown=false
    reviewed.checked=false
    renderRelease()
  }
  function versions(){
    return work($('load'),async()=>{
      const data=await call('/api/versions')
      if(!Array.isArray(data?.versions))throw Error('版本回执不完整，请刷新重试')
      pending=data.pending??null
      scenario=data.scenario??null
      const candidates=list(data,'versions').filter(item=>item?.version===pending?.version&&item?.commit===pending?.commit)
      validVersion=!!candidates.length
      version.replaceChildren(new Option(validVersion?'请选择当前待测版本':'当前没有可部署的候选',''))
      for(const item of candidates)version.add(new Option(item.version,item.version))
      if(validVersion)version.value=pending.version
      releaseKnown=true
      setActive(data.active)
      receipt(validVersion?'已核对本轮候选与部署状态。':'当前没有可部署的待测版本。',data)
    },releaseFailed)
  }
  $('load').addEventListener('click',versions)
  for(const el of [version,buildInput,reviewed])el.addEventListener('input',syncActions)
  version.addEventListener('change',syncActions)
  onSubmit('deploy',async values=>{
    if(!releaseKnown||!validVersion||sameRelease()||values.version!==pending?.version)throw Error('候选状态已变化，请刷新版本')
    const data=await call('/api/deploy',{version:values.version})
    setActive(data)
    receipt(sameRelease()?'已收到本轮构建回执。':'部署回执与当前候选不匹配，请刷新核对。',data,!sameRelease())
  },releaseFailed)
  onSubmit('confirm',async values=>{
    const build=text(values.build)
    if(!releaseKnown||!sameRelease()||active.confirmed!==false||build!==active.build||!reviewed.checked)
      throw Error('请核对当前构建，并勾选人工确认')
    const data=await call('/api/confirm',{build})
    setActive(data)
    const confirmed=sameRelease()&&data.confirmed===true
    receipt(confirmed?'已记录人工确认，可执行用例。':'确认回执未证明本轮构建已确认。',data,!confirmed)
  },releaseFailed)
  versions()
}
if(role==='qa'){
  const caseIds=$('case-ids'),runSubmit=$('run-submit'),createSubmit=$('create-submit'), sku=$('sku')
  let release=null,pending=null,known=false,ready=false,reference=null,products=new Map()
  const form=$('create'),prefill=$('prefill-case')
  const readyNow=()=>known&&ready&&release?.confirmed===true&&buildValid(release.build)&&
    pending?.runId===release.runId&&pending?.commit===release.commit&&pending?.attempt===release.attempt

  syncActions=()=>{
    runSubmit.disabled=busy||!readyNow()
    sku.disabled=busy||!known||!products.size
    createSubmit.disabled=sku.disabled
    prefill.disabled=sku.disabled||!products.has(reference?.sku)
  }
  function scenarioGuide(scenario){
    const guide=$('scenario-guide')
    reference=scenario?.case||null
    guide.hidden=!scenario
    if(!scenario)return
    $('scenario-title').textContent=scenario.label||'本轮用例登记参考'
    $('scenario-next').textContent=scenario.case?
      '可把本场景参数填入表单，核对后再点击保存。不会自动创建或执行用例。':
      '当前演练未指定登记参考，请根据需求选择商品并填写用例。'
    const c=scenario.case
    fillFacts($('scenario-facts'),[['参考编号',c?.id],['商品 SKU',c?.sku],
      ['购买数量',c?.quantity],['预期折扣（分）',c?.expectedDiscountCents]])
  }
  prefill.addEventListener('click',()=>{
    if(prefill.disabled||!reference)return
    form.elements.namedItem('id').value=reference.id
    sku.value=reference.sku
    form.elements.namedItem('quantity').value=reference.quantity
    form.elements.namedItem('expectedDiscountCents').value=reference.expectedDiscountCents
    form.elements.namedItem('id').focus()
  })
  function setProducts(scenario){
    const selected=sku.value
    products=new Map((Array.isArray(scenario?.products)?scenario.products:[]).filter(item=>
      Array.isArray(item)&&text(item[0])&&Number.isSafeInteger(item[1])&&item[1]>=0))
    sku.replaceChildren(new Option(products.size?'请选择':'未提供可选测试商品',''))
    for(const [id,cents] of products)sku.add(new Option(id+' · 单价 '+cents+' 分',id))
    if(products.has(selected))sku.value=selected
  }
  function qaStatus(){
    if(!known){
      overview('测试构建状态未核实','刷新用例，核对当前测试环境。')
    }else if(readyNow()){
      overview('已读取确认的测试构建','选择已登记的用例并运行。若发布台刚切换候选，请先刷新；以实际用例回执绑定的构建为准。',publishedFacts(release),'pass')
    }else if(pending&&release&&(pending.attempt!==release.attempt||pending.commit!==release.commit||pending.runId!==release.runId)){
      overview('新候选尚未放行','当前候选未部署或未确认。旧构建只可查看，不可运行用例。',
        [['当前候选',pending.version],['候选尝试',pending.attempt],['上一构建',release.version],['上一构建尝试',release.attempt]])
    }else{
      overview(release?'测试构建尚未确认':'尚无测试构建','先到发布台部署并确认，然后回这里刷新用例。',publishedFacts(release))
    }
    syncActions()
  }
  function addCase(id){if(id&&!Array.from(caseIds.options).some(option=>option.value===id))caseIds.append(new Option(id,id))}
  function showQa(data,historical=false){
    const tone=data?.pass===true?'pass':data?.pass===false?'fail':'wait'
    const title=tone==='pass'?'断言通过':tone==='fail'?'断言未通过':'无断言结论'
    const card=detailsCard(historical?'已记录结果 · '+title:title,tone)
    if(historical)card.append(showText('p','来自已保存记录；此次刷新没有重新执行用例。'))
    displayFacts(card,[['用例编号',data?.id],['实际折扣（分）',data?.quote?.body?.discountCents],
      ['预期折扣（分）',data?.expectedDiscountCents],['商品查询 HTTP',data?.lookup?.status],
      ['报价 HTTP',data?.quote?.status],['版本',data?.version],['流程实例',data?.runId,true],
      ['流程尝试',data?.candidateAttempt],['构建 SHA-256',data?.build,true],['Trace ID',data?.traceId,true]])
    const reason=data?.quote?.body?.error??data?.lookup?.body?.error
    if(typeof reason==='string'&&reason.trim())card.append(showText('p',reason))
    copyTools(card,data?.traceId,data?.build)
  }
  function cases(){
    return work($('load'),async()=>{
      const data=await call('/api/cases')
      if(!Array.isArray(data?.cases))throw Error('用例回执不完整，请刷新重试')
      const items=list(data,'cases')
      caseIds.replaceChildren()
      for(const item of items)addCase(text(typeof item==='string'?item:item?.id))
      release=data.release??null
      pending=data.pending??null
      ready=data.readyForTesting===true
      scenarioGuide(data.scenario)
      setProducts(data.scenario)
      known=true
      qaStatus()
      const latest=list(data,'reports').at(-1)
      if(latest)showQa(latest,true)
      else hideDetails()
      receipt('已读取 '+items.length+' 个用例与实际测试构建。',data)
    },()=>{known=false;qaStatus()})
  }
  $('load').addEventListener('click',cases)
  onSubmit('create',async values=>{
    const id=text(values.id),sku=text(values.sku)
    const quantity=Number(values.quantity), expectedDiscountCents=Number(values.expectedDiscountCents)
    if(!/^[A-Z0-9-]{1,40}$/.test(id)||!products.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>20||!Number.isSafeInteger(expectedDiscountCents)||expectedDiscountCents<0)
      throw Error('请填写用例编号、商品 SKU 及有效的整数数量和折扣')
    const data=await call('/api/cases',{id,sku,quantity,expectedDiscountCents})
    const saved=text(data?.id)
    if(saved){addCase(saved);$('case-id').value=saved;hideDetails()}
    receipt(saved?'已登记 '+saved+'。等待手动运行。':'登记回执中未看到用例编号。',data,!saved)
  })
  onSubmit('run',async values=>{
    const id=text(values.id)
    if(!id)throw Error('请填写用例编号')
    if(!readyNow())throw Error('先核对已确认的本轮测试构建')
    hideDetails()
    const data=await call('/api/run',{id,expectedBuild:release.build})
    if(data?.id!==id||!buildValid(data?.build)||!traceValid(data?.traceId))
      throw Object.assign(Error('用例回执缺少本次用例、构建或 Trace 的有效绑定。'),{data})
    showQa(data)
    const mismatch=data.build!==release.build||data.runId!==release.runId||data.candidateAttempt!==release.attempt
    if(mismatch){
      known=false
      overview('执行回执与上次读取的构建或尝试不同','以本次结果绑定的构建为准。下一次运行前请刷新并核对测试构建。',
        [['上次读取的构建',release.build,true],['上次流程尝试',release.attempt],['实际响应构建',data.build,true],['实际流程尝试',data.candidateAttempt]])
    }
    receipt(data?.pass===true?'用例断言通过。':data?.pass===false?'用例执行完毕，断言未通过。':'已收到执行回执，未提供断言结论。',data,data?.pass===false)
  },()=>{known=false;qaStatus()})
  cases()
}
if(role==='log'){
  const search=$('search')
  const queryFields=keys=>Object.fromEntries(keys.map(key=>[key,search.elements.namedItem(key)]))
  const fields=queryFields(['traceId','build'])
  function fillQuery(source){
    const traceId=source.get('traceId'),build=source.get('build')
    if(!traceValid(traceId)||!buildValid(build))return false
    fields.traceId.value=traceId
    fields.build.value=build
    return true
  }
  fillQuery(new URLSearchParams(location.search))
  overview('等待日志查询','从用例验收结果复制查询参数，或分别填写 Trace ID 与构建 SHA-256。')
  $('paste').addEventListener('submit',event=>{
    event.preventDefault()
    if(busy)return
    const payload=text(new FormData(event.currentTarget).get('query'))
    if(!fillQuery(new URLSearchParams(payload))){
      describe('粘贴的参数必须包含有效的 Trace ID 与构建 SHA-256。',true)
      return
    }
    hideDetails()
    overview('已填入查询条件','点击「查询日志」后才会向日志服务发出请求。',
      [['Trace ID',fields.traceId.value,true],['构建 SHA-256',fields.build.value,true]])
    describe('已填入查询条件，尚未查询。')
    fields.traceId.focus()
  })
  onSubmit('search',async values=>{
    const traceId=text(values.traceId),build=text(values.build)
    if(!traceValid(traceId)||!buildValid(build))throw Error('请同时填写有效的请求追踪编号和构建 SHA-256')
    hideDetails()
    const data=await call('/api/logs?'+new URLSearchParams({traceId,build}))
    if(data?.traceId!==traceId||data?.build!==build||!Array.isArray(data?.events))
      throw Object.assign(Error('日志回执与本次查询不匹配。'),{data})
    const events=data.events
    overview(events.length?'找到 '+events.length+' 条匹配日志':'没有匹配日志',
      events.length?'可核对下方事件与原始 JSON 回执。':'这组构建与 Trace 没有匹配记录；请核对用例结果中的编号。',
      [['Trace ID',traceId,true],['构建 SHA-256',build,true]],events.length?'pass':'wait')
    if(events.length){
      const card=detailsCard('事件记录 · '+events.length)
      const times=events.map(item=>beijingPortalTime(item?.at))
      const date=times[0]?.day
      const sameDay=Boolean(date&&times.every(time=>time?.day===date))
      card.append(showText('p',sameDay?date+' · 北京时间 (UTC+8)':'北京时间 (UTC+8)'))
      const rows=document.createElement('ol')
      rows.className='log-events'
      for(const [index,item] of events.entries()){
        const row=document.createElement('li')
        const timestamp=times[index]
        if(timestamp){
          const clock=showText('time',sameDay?timestamp.clock:timestamp.full)
          clock.dateTime=item.at
          clock.title=item.at
          clock.setAttribute('aria-label',timestamp.full+' 北京时间')
          row.append(clock)
        }else row.append(showText('span','时间待核实 · '))
        const kind=item?.kind==='sql'?'SQL':item?.kind==='business'?'业务':item?.kind
        row.append(showText('span',[item?.event,kind,item?.status].filter(usable).join(' · ')||'详见原始回执'))
        rows.append(row)
      }
      card.append(rows)
    }
    receipt(events.length?'日志查询成功。':'查询成功，无匹配日志。',data)
  },()=>overview('没有有效日志回执','检查查询编号并重试；下方保留接口错误回执。'))
}
`

export function portal(role){
  if(!Object.hasOwn(views,role))throw new TypeError('Unknown engineering lab portal')
  const view=views[role]
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${view.title} · 融核研发演练</title><style>${style}</style></head>
<body data-role="${role}">
<header><div class="eyebrow">融核研发演练 · 隔离测试环境</div><h1>${view.title}</h1><p>${view.lead}</p></header>
<main>
<section class="overview" id="overview" aria-labelledby="overview-state"><h2 id="overview-state">正在核对状态</h2>
<p class="next" id="overview-next" role="status" aria-live="polite">等待页面读取实际状态。</p><dl class="facts" id="overview-facts" hidden></dl></section>
<div class="actions">${view.actions}</div>
<section aria-labelledby="receipt-title"><h2 id="receipt-title">操作结果</h2><p class="status" id="status" role="status" aria-live="polite">尚未发起操作。</p>
<div id="review-result" class="review-result" hidden></div>
<details class="audit" open><summary>原始 JSON 回执</summary><pre id="result" aria-label="回执内容" tabindex="0">等待接口返回。</pre></details>
</section>
</main><script>${client}</script></body></html>`
}
