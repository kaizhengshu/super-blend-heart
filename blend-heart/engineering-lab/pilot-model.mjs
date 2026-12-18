// Deterministic OpenAI-compatible backend for the isolated BH company pilot.
// It simulates model responses only. OpenCode, BH, and gate evidence stay real.
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export const modelId = 'bh-pilot-fixture'
const fixed = { key: 'design.technical', kind: 'topic', phase: 'design', relativePath: 'technical-handoff.md' }
const bundle = { key: 'design.bundle', kind: 'manifest', phase: 'design', relativePath: 'handoff/design-list.json', scope: 'handoff/share' }
const files = ['01-api-contract.md', '02-quality-plan.md', '03-release-plan.md'].map(name => bundle.scope + '/' + name)
const bundleCounts = {'flash-stock':3,'coupon-quote':1,'multi-warehouse':2}
const bundleFiles = caseId => files.slice(0,bundleCounts[caseId]||0)

const cases = {
  'flash-stock': {
    title: '闪购库存与订单联动',
    decision: '订单受理以库存预留结果为准，不把缓存库存读数当作可写余额。',
    contract: '预留、确认、释放用同一业务标识关联；库存不足时拒绝超量扣减。',
    cases: '验证并发抢购、重复提交、预留过期和取消后的库存恢复。',
    recovery: '出现库存与订单状态不一致时暂停新增预留，对账在途单，再按预留记录补偿。',
  },
  'coupon-quote': {
    title: '商城优惠券结算报价',
    decision: '在服务端校验商品券、订单券和运费券的兼容组合，以分计算优惠及分摊，不信任客户端价格。',
    contract: '返回报价、分摊明细及不可叠加原因；报价、库存确认和履约引用同一订单，合计与应收一致。',
    cases: '验证已知与未知券、过期、可叠加与不兼容组合，以及重试未重复扣减。',
    recovery: '报价异常时撤回试点规则并保留旧规则版本，复算异常报价，避免改写历史订单。',
  },
  'multi-warehouse': {
    title: '多仓分配与订单拆包',
    decision: '每条订单行按可售库存分配给仓库；部分包裹发货不代表整单已发货。',
    contract: '订单行、分配仓和包裹有可核对的绑定。仓库无货显式阻断，重试不得重复发货。',
    cases: '验证多仓拆包、部分发货、仓库缺货与重复回执；实际发运的包裹数量与订单行一致。',
    recovery: '冻结受影响的分配或包裹，按已发货回执核对后补发剩余订单行，不重复发已发包裹。',
  },
  'return-refund': {
    title: '退货退款与售后对账',
    decision: '区分申请、核准、退款成功和退款失败；请求受理不代表账已退。',
    contract: '退款单绑定原订单及本次金额；累计成功和占用额度不得超出可退金额。',
    cases: '验证部分退款、多次申请、重复回调、支付状态未决及退款失败恢复。',
    recovery: '保护未决退款不重复发起，按原退款号查询模拟结算，再恢复受理。',
  },
  'merchant-settlement': {
    title: '商家结算口径与账单',
    decision: '锁定结算周期、币种和规则版本；迟到修正通过后续调整，不回写已发布账单。',
    contract: '保留原订单、退款、手续费与调整明细来源；结算跑次不可替代财务签字。',
    cases: '验证周期边界、冲销、重复入账、金额舍入和账单汇总与明细一致。',
    recovery: '停止发放未确认账单，保留原总账与已发放流水；纠正后重新对账。',
  },
  'cross-border': {
    title: '跨境资料门禁与多段履约',
    decision: '可核对的商品和申报资料齐全才能创建模拟运单，缺件不出库。',
    contract: '分开记录承运受理和订单履约。运单与回执要关联，重复回执不得重复发货。',
    cases: '验证资料缺件拦截、承运与履约分段、重复回执和状态追溯；不触达真实海关。',
    recovery: '暂停试点出库，保留已受理和未履约的状态，核对运单后按阶段处理。',
  },
}

const has = (o, x) => Object.hasOwn(o, x)
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const within = (anchor, path) => {
  const r = relative(anchor, path)
  return !!r && r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)
}
const refuse = code => { throw new Error(code) }
const textOf = m => typeof m?.content === 'string' ? m.content :
  Array.isArray(m?.content) ? m.content.filter(p => p?.type === 'text').map(p => p.text || '').join('\n') : ''
// The lab accepts product-generated input sections, not file lists written
// into the PRD. B must also have its receipt independently compared with
// BH's frozen boundInputs by the pilot driver.
function immediate(task, label) {
  const marker='\n\n'+label+'\n'
  const first = task.indexOf(marker)
  if (first===-1) return undefined
  const systemsMarker='\n\n本次系统（来自项目登记）\n'
  const expectedMarker='\n\n预期交付　'
  const systems=task.indexOf(systemsMarker)
  const end=task.indexOf(expectedMarker)
  if (first!==task.lastIndexOf(marker)||systems===-1||systems!==task.lastIndexOf(systemsMarker)||
      end!==task.lastIndexOf(expectedMarker)||first<systems||end<first)
    refuse('ambiguous-product-section')
  return task.slice(first+marker.length).split('\n')[0]
}
function parseSection(task, label, missing) {
  const row = immediate(task, label)
  if (row === undefined) return missing
  const value = JSON.parse(row)
  if (!Array.isArray(value)) refuse('malformed-task-section')
  return value
}
function readTask(task) {
  const instructions = task.split('\n任务说明\n')[1]?.split('\n\n')[0] || ''
  const marker = instructions.match(/(?:^|\s)BH_PILOT_(A_DESIGN|B_RECEIVE)(?=\s|$)/)?.[1]
  const caseId = instructions.match(/(?:^|\s)BH_PILOT_CASE=([a-z0-9-]+)(?=\s|$)/)?.[1] || 'flash-stock'
  if (!has(cases, caseId)) refuse('unknown-pilot-case')
  return { marker, caseId, expectsBundle: /(?:^|\s)BH_PILOT_EXPECT_BUNDLE(?=\s|$)/.test(instructions) }
}
function matchSlot(slot, expected) {
  return Object.entries(expected).every(([key, value]) => slot?.[key] === value)
}
function identity(caseId) { return '场景编号：' + caseId }
function writePlan(caseId, task, withBundle) {
  const c = cases[caseId]
  const requirement = task.split('\n本次需求\n')[1]?.split('\n\n补充执行要求\n')[0]?.trim()
  if (!requirement) refuse('missing-requirement')
  const requirementDigest = sha(requirement)
  const header = title => '# ' + title + '\n\n' + identity(caseId) + '\n\n'
  const references = parseSection(task, '本次系统（来自项目登记）', []).map(system => system?.id).filter(id =>
    typeof id === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(id))
  const output = new Map([
    [fixed.relativePath, header(c.title + ' · 技术交接') +
      '## 需求依据\n\n- 本次需求摘要 SHA-256：`' + requirementDigest + '`\n' +
      '- 实例登记系统：' + (references.join('、') || '由流程所选系统和后续执行门禁核实') + '。\n\n' +
      '## 约束与接口\n\n- ' + c.decision + '\n- ' + c.contract + '\n\n' +
      '## 状态、失败与重试\n\n- 区分受理、处理中、拒绝和已确认；只有实际执行成功与验收依据齐备才进入下一关。\n' +
      '- 失败返回可追踪原因，重复请求只允许重用相同业务标识；未确认的有副作用操作不可盲目重试。\n\n' +
      '## 验收与回滚\n\n- ' + c.cases + '\n- ' + c.recovery + '\n' +
      '- 这是隔离试点设计。未由这份文档实际执行测试或部署。\n'],
    ['review-draft.md', header(c.title + ' · 详细设计评审稿') +
      '## 产品决策（待确认）\n\n- ' + c.decision + '\n\n' +
      '## 研发影响\n\n- ' + c.contract + '\n\n' +
      '## 测试范围\n\n- ' + c.cases + '\n\n' +
      '## 上线与回退\n\n- ' + c.recovery + '\n\n' +
      '## 待拍板（不是批准）\n\n- 请确认范围、边界用例、验收负责人和回滚责任人。\n' +
      '- 不在此草稿代替业务、安全或财务签字。此稿留在题目中，不属于给后续节点的协议附件。\n'],
  ])
  if (withBundle) {
    const selected=bundleFiles(caseId)
    const docs=[
      header('接口契约') + '## 约束\n\n- ' + c.contract + '\n- 上下游用同一业务标识；超时、拒绝与未决必须区分。\n',
      header('测试与质量门禁') + '## 验证计划\n\n- ' + c.cases + '\n- CR、CI、覆盖率、HTTP E2E 与健康证据绑定各自的实际版本。\n',
      header('隔离部署与回滚') + '## 放行条件\n\n- ' + c.recovery + '\n- 只允许模拟测试环境，发布审批和测试产物不得指向生产。\n',
    ]
    for(const [index,path] of selected.entries()) output.set(path,docs[index])
    // Write the control list last. It contains file names only, never
    // recipients, absolute paths or self-asserted digests.
    output.set(bundle.relativePath, JSON.stringify({ files:selected }, null, 2) + '\n')
  }
  return output
}

async function canonicalDirectory(path) {
  if (!isAbsolute(path || '') || path === sep || path !== resolve(path) ||
      await realpath(path) !== path || !(await lstat(path)).isDirectory()) refuse('noncanonical-directory')
  return path
}
async function boundTopic(system, root, topic) {
  const blocks = [...system.matchAll(/^\[bh-topic-output\]\s*\n([\s\S]*?)^\[\/bh-topic-output\]\s*$/gm)]
  if (blocks.length !== 1) refuse('missing-unique-bh-topic-block')
  const paths = [...blocks[0][1].matchAll(/^topic_output: ([^\r\n]+)$/gm)].map(x => x[1])
  if (paths.length !== 1 || !within(root, paths[0]) || (topic && topic !== paths[0])) refuse('topic-outside-pilot')
  return canonicalDirectory(paths[0])
}
async function safeTarget(topic, name) {
  // All names are from the fixed contract above, not model/task-controlled.
  const target = join(topic, name)
  if (!within(topic, target)) refuse('target-outside-topic')
  let parent = topic
  for (const dir of relative(topic, dirname(target)).split(sep).filter(Boolean)) {
    parent = join(parent, dir)
    try { await mkdir(parent, { mode: 0o700 }) }
    catch (err) { if (err.code !== 'EEXIST') throw err }
    await canonicalDirectory(parent)
  }
  return target
}
async function alreadySafe(target, text) {
  const existing = await lstat(target).catch(e => {
    if (e.code !== 'ENOENT') throw e
    return null
  })
  if (!existing) return false
  if (!existing.isFile() || existing.nlink !== 1) refuse('existing-output-not-regular')
  const fd = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await fd.stat()
    const bytes = Buffer.from(text)
    if (stat.nlink !== 1 || stat.size !== bytes.length || !(await fd.readFile()).equals(bytes))
      refuse('existing-output-differs')
    return true
  } finally { await fd.close() }
}
async function writeAuthorized(topic, plan) {
  // Preflight all existing destinations before creating a document. The only
  // permitted writes are exclusive file creation inside this isolated topic.
  const ready = []
  for (const [name, text] of plan) {
    const path = await safeTarget(topic, name)
    ready.push({ name, path, text, existing: await alreadySafe(path, text) })
  }
  for (const { path, text, existing } of ready) {
    if (existing) continue
    await canonicalDirectory(dirname(path))
    const fd = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    try { await fd.writeFile(text, 'utf8') }
    finally { await fd.close() }
  }
  return ready.map(({name,text,existing}) => ({ name, digest: sha(text), existing }))
}

export function receiptFrom(task, caseId, expectsBundle = false) {
  if (!has(cases, caseId)) refuse('unknown-pilot-case')
  const reference = parseSection(task, '上游交接与返工依据', [])
  const upstream = reference.filter(item => item?.role === 'upstream')
  const entries = []
  const expected = bundleFiles(caseId)
  const seen = new Set()
  let manifestDigest, manifestCount = 0, fixedCount = 0, source
  for (const dep of upstream) {
    for (const file of dep.artifacts || []) {
      const { artifactKey, relativePath, digest: proof, content, sourceAttempt, sourcePhase, manifestPath, manifestDigest: control } = file
      if (relativePath==='review-draft.md'||file.name==='review-draft.md'||relativePath===bundle.relativePath)
        refuse('control-or-human-draft-leaked')
      if (artifactKey !== fixed.key && artifactKey !== bundle.key) continue
      if (file.origin!=='topic'||typeof content!=='string'||!digest(proof)||sha(content)!==proof||
          !content.includes(identity(caseId)+'\n')||sourcePhase!=='design'||dep.phase!==sourcePhase||
          !Number.isSafeInteger(sourceAttempt)||sourceAttempt<1||dep.attempt!==sourceAttempt||
          typeof dep.nodeId!=='string'||!dep.nodeId||!digest(file.sourceBindingKey)) refuse('invalid-source-evidence')
      const thisSource = JSON.stringify([dep.nodeId, sourceAttempt, file.sourceBindingKey])
      if (source && source!==thisSource) refuse('mixed-source-lineage')
      source = thisSource
      if (seen.has(relativePath)) refuse('duplicate-received-file')
      seen.add(relativePath)
      if (artifactKey === fixed.key) {
        if (relativePath!==fixed.relativePath || manifestPath) refuse('wrong-technical-document')
        fixedCount++
      } else {
        if (!expected.includes(relativePath)||manifestPath!==bundle.relativePath||!digest(control)||
            (manifestDigest&&manifestDigest!==control)) refuse('wrong-manifest-document')
        manifestDigest=control
        manifestCount++
      }
      const evidenceSection = artifactKey===fixed.key ? content.split('## 约束与接口\n')[1] : content
      const verifiedPoint = evidenceSection?.match(/^- ([^\n]+)$/m)?.[1]?.trim()
      if (!verifiedPoint) refuse('missing-business-constraint')
      entries.push({ artifactKey, relativePath, digest:proof, nodeId:dep.nodeId, sourceAttempt, sourcePhase, verifiedPoint })
    }
  }
  if (fixedCount!==1 || (expectsBundle||manifestCount>0)&&(!expected.length||manifestCount!==expected.length))
    refuse('missing-required-artifact')
  entries.sort((a,b)=>a.relativePath.localeCompare(b.relativePath,'en'))
  return { schema:'bh-pilot-receipt/v1', caseId, entries }
}
function receiptBody(receipt) {
  const items = receipt.entries.map(file => '- `'+file.artifactKey+'` → '+file.relativePath+'（设计第 '+file.sourceAttempt+' 次）：'+file.verifiedPoint)
  const fence = String.fromCharCode(96).repeat(3)
  return ['# 技术交接签收回执', identity(receipt.caseId), ...items, '',
    '本回执只证明收到并核对协议文档，不替代业务或发布验收。', '',
    fence+'json', JSON.stringify(receipt, null, 2), fence].join('\n')
}
function legacyEnvelope(text, task) {
  const match = /^BH_RESULT (\{[^\n]+\})$/m.exec(task)
  if (!match) return text
  const base=JSON.parse(match[1]), question=text.startsWith('等待确认：')
  if (!digest(base.bindingKey) || Object.keys(base.fields||{}).length) refuse('unsupported-legacy-fixture')
  return text+'\n\nBH_RESULT '+JSON.stringify({
    bindingKey:base.bindingKey,outcome:question?'question':'pass',completed:!question,
    summary:text.slice(0,600),fields:{},...(question&&{openQuestion:text}),
  })
}
function json(res, code, value) {
  res.writeHead(code, {'content-type':'application/json'}).end(JSON.stringify(value))
}
function complete(res, body, text) {
  const base = {id:'chatcmpl-'+randomUUID(),created:Math.floor(Date.now()/1000),model:modelId}
  const usage={prompt_tokens:1,completion_tokens:1,total_tokens:2}
  if (!body.stream) return json(res,200,{...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content:text},finish_reason:'stop'}],usage})
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'})
  const chunk = (payload) => res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',...payload})+'\n\n')
  chunk({choices:[{index:0,delta:{role:'assistant',content:''},finish_reason:null}]})
  chunk({choices:[{index:0,delta:{content:text},finish_reason:null}]})
  chunk({choices:[{index:0,delta:{},finish_reason:'stop'}]})
  if (body.stream_options?.include_usage) chunk({choices:[],usage})
  res.end('data: [DONE]\n\n')
}

export async function createPilotModel({allowedRoot,topicRoot,log=record=>console.log(JSON.stringify(record))}) {
  const root = await canonicalDirectory(allowedRoot)
  const topic = topicRoot ? await canonicalDirectory(topicRoot) : null
  if (topic&&!within(root,topic)) refuse('topic-outside-pilot')
  return createServer(async(req,res) => {
    if (req.method==='GET'&&req.url==='/healthz') return json(res,200,{ok:true,model:modelId,mode:'deterministic-pilot'})
    if (req.method==='GET'&&req.url==='/v1/models') return json(res,200,{object:'list',data:[{id:modelId,object:'model',created:0,owned_by:'bh-local-pilot'}]})
    if (req.method!=='POST'||req.url!=='/v1/chat/completions') return json(res,404,{error:{message:'not found'}})
    try {
      const chunks = []
      let size=0
      for await (const chunk of req) {
        size+=chunk.length
        if (size>2*1024*1024) return json(res,413,{error:{message:'fixture request too large'}})
        chunks.push(chunk)
      }
      const body=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (body.model!==modelId||!Array.isArray(body.messages)) return json(res,422,{error:{message:'unknown pilot model or invalid messages'}})
      const task=textOf(body.messages.findLast(m=>m.role==='user'))
      const system=body.messages.filter(m=>m.role==='system').map(textOf).join('\n')
      if (task.trim()==='请只回复 OK，用于连接检测。') return complete(res,body,'OK')
      const {marker,caseId,expectsBundle}=readTask(task)
      let answer
      try {
        if (marker==='A_DESIGN') {
          const phase=task.match(/^当前阶段[ \t\u3000]+([^\n]+)/m)?.[1] || ''
          if (phase.startsWith('详细设计')) {
            const declarations=parseSection(task, '【节点间交接协议】以下是当前阶段的正式交付，不以提示词中的临时产物代替。题目文件只写入授权产出目录中的精确相对路径；报告则由本轮回复正文生成；不要在后续阶段覆盖本阶段已确认的交付。',[])
            const grouping=declarations.find(slot=>slot.key===bundle.key)
            const count=bundleFiles(caseId).length, limit=grouping?.maxFiles??12
            if (!declarations.some(slot=>matchSlot(slot,fixed)) ||
                grouping&&(!count||!matchSlot(grouping,bundle)||!Number.isSafeInteger(limit)||limit<count||limit>12))
              refuse('pilot-contract-does-not-match')
            const proofs=await writeAuthorized(await boundTopic(system,root,topic),writePlan(caseId,task,Boolean(grouping)))
            log({kind:'design-fixture',caseId,files:proofs,mode:'scoped laboratory file injection, not a model tool write'})
            answer='# 设计阶段工作记录\n\n- '+identity(caseId)+'。\n- 已生成技术交接与供人查看的评审草稿。\n- 文档由实验室替身在受控题目录写入，不代表设计已获批准。'
          } else if (phase.startsWith('按已确认')||phase.startsWith('补齐并执行')) {
            answer='# '+(phase.startsWith('按已确认')?'实施阶段':'验证阶段')+'交接记录\n\n- 不重写已提交的设计文档。\n- 这是模型替身记录；实际实现、测试和发布证据由对应平台产生。'
          } else refuse('unexpected-pilot-phase')
        } else if (marker==='B_RECEIVE') {
          const receipt=receiptFrom(task,caseId,expectsBundle)
          log({kind:'consumer-receipt',...receipt})
          answer=receiptBody(receipt)
        } else refuse('unknown-task-marker')
      } catch (err) {
        // Log only controlled reason codes, never full prompts or system paths.
        const reason=/^[a-z-]{3,80}$/.test(err.message)?err.message:'pilot-evidence-invalid'
        log({kind:'fixture-waiting',caseId,marker,reason})
        answer='等待确认：试点文档交接未满足约定（'+reason+'）。'
      }
      return complete(res,body,legacyEnvelope(answer,task))
    } catch { return json(res,422,{error:{message:'invalid local pilot model request'}}) }
  })
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.BH_PILOT_MODEL_PORT || 43978)
  if (!Number.isInteger(port)||port<1||port>65535) refuse('invalid-pilot-port')
  const server = await createPilotModel({allowedRoot:process.env.BH_PILOT_ALLOWED_ROOT,topicRoot:process.env.BH_PILOT_TOPIC_ROOT})
  server.listen(port,'127.0.0.1',()=>console.log(JSON.stringify({kind:'ready',address:'http://127.0.0.1:'+port+'/v1',model:modelId,mode:'deterministic pilot; no commercial provider'})))
}
