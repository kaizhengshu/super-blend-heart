import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createCatalog } from '../workflow/catalog.mjs'
import { createDesigner } from '../workflow/designer.mjs'

test('公司模板仅维护人可发布，旧版本不可覆盖新版',t=>{
  const {catalog,dirs,tpl}=example(t)
  const input={templateId:tpl.id,baseDigest:catalog.get('team',tpl.id).digest,template:{...tpl,name:'接口验收'}}
  assert.throws(()=>catalog.publishTeam(input),/维护人/)
  const admin=createCatalog({...dirs,canPublish:true})
  assert.equal(admin.publishTeam(input).version,'2')
  assert.equal(catalog.get('team',tpl.id).name,'接口验收')
  assert.throws(()=>admin.publishTeam(input),/版本已变化/)
})

function example(t) {
  const root = mkdtempSync(join(tmpdir(), 'bh-wf-catalog-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dirs = {
    team: join(root, 'company'),
    personal: join(root, 'personal'),
    state: join(root, 'state'),
  }
  for (const dir of Object.values(dirs)) mkdirSync(dir)
  const tpl = {
    id: 'same',
    name: '接口交付',
    version: '1',
    steps: [
      {
        nodes: [
          {
            id: 'dev',
            kind: 'prompt',
            name: '开发',
            prompt: '按公司规范工作',
            expected: '实现报告',
            acceptance: '回归全部通过',
          },
        ],
      },
    ],
  }
  const write = (tpl, source = 'team', file = 'template.json') =>
    writeFileSync(join(dirs[source], file), JSON.stringify(tpl))
  write(tpl)
  return { catalog: createCatalog(dirs), write, tpl, dirs }
}

test('01 · 同名模板按来源选择，歧义、过期和不存在的模板不允许替换', (t) => {
  const { catalog, write, tpl } = example(t)
  write({ ...tpl, name: '我的接口交付', version: '9' }, 'personal')
  const { templates } = catalog.list()
  assert.equal(templates.length, 2)
  const team = templates.find((x) => x.source === 'team')
  const mine = templates.find((x) => x.source === 'personal')
  assert.notEqual(team.digest, mine.digest)
  assert.equal(catalog.get('team', 'same', team.digest).name, '接口交付')
  assert.equal(catalog.get('personal', 'same').name, '我的接口交付')
  assert.throws(() => catalog.get(undefined, 'same'), /来源/)
  assert.throws(() => catalog.get('team', 'bad'), /找不到/)
  write({ ...tpl, description: '修改后' })
  assert.throws(() => catalog.get('team', 'same', team.digest), /变化/)
  write(tpl, 'team', 'duplicate.json')
  assert.throws(() => catalog.get('team', 'same'), /重复/)
  assert.ok(catalog.list().issues.length > 0)
})

test('18 · 起草、保存和并发更新只落到个人定义，严禁夹带运行状态', (t) => {
  const { catalog } = example(t)
  const original = catalog.get('team', 'same')
  const draft = structuredClone(original)
  draft.steps[0].nodes[0].execution = { sessionId: 'stale' }
  const saved = catalog.save(draft)
  assert.equal(saved.source, 'personal')
  assert.notEqual(saved.id, original.id)
  assert.ok(!saved.steps[0].nodes[0].execution)
  const updated = catalog.save({ ...saved, name: '改名' }, saved.digest)
  assert.equal(updated.name, '改名')
  assert.equal(catalog.get('personal', saved.id).digest, updated.digest)
  assert.deepEqual(catalog.get('team', 'same'), original)
  assert.throws(() => catalog.save(saved, saved.digest), /变化/)
  assert.throws(() => catalog.save(original, original.digest), /公司模板/)
  assert.throws(
    () =>
      catalog.save({
        ...draft,
        steps: [{ nodes: [{ ...draft.steps[0].nodes[0], kind: 'script', scriptPath: 'bad' }] }],
      }),
    /脚本/,
  )
})

test('21 · 公共节点发布只更新引用模板，已发起的快照和独立副本不随之改变', (t) => {
  const { dirs, tpl, write } = example(t)
  const nodesDir = join(dirs.team, 'nodes')
  mkdirSync(nodesDir)
  const node = { ...tpl.steps[0].nodes[0], id: 'coding', version: '1' }
  writeFileSync(join(nodesDir, 'coding.json'), JSON.stringify(node))
  const catalog = createCatalog({ ...dirs, nodesDir, canPublish: true })
  write({ ...tpl, steps: [{ nodes: [{ id: 'impl', ref: 'coding', window: '20:00-08:00' }] }] })
  const locked = catalog.get('team', 'same')
  const personal = catalog.save(locked)
  const edited = structuredClone(personal)
  edited.steps[0].nodes[0].prompt = '自己的规范'
  const fork = catalog.save(edited)
  assert.equal(fork.steps[0].nodes[0].ref, undefined)
  const input = { id: 'coding', patch: { prompt: '新版开发规范' } }
  const report = catalog.check(input)
  assert.equal(report.affected.length, 2)
  assert.ok(report.passed)
  assert.throws(
    () => catalog.publish({ ...input, patch: { prompt: '别的内容' }, token: report.token }),
    /变化/,
  )
  assert.throws(
    () => createCatalog({ ...dirs, nodesDir }).publish({ ...input, token: report.token }),
    /发布权限/,
  )
  assert.equal(catalog.check({ ...input, patch: { acceptance: '' } }).passed, false)
  catalog.publish({ ...input, token: report.token })
  assert.equal(locked.steps[0].nodes[0].version, '1')
  const upgraded = catalog.get('personal', personal.id)
  assert.equal(upgraded.steps[0].nodes[0].prompt, '新版开发规范')
  assert.equal(upgraded.steps[0].nodes[0].window, '20:00-08:00')
  assert.equal(catalog.get('team', 'same').steps[0].nodes[0].version, '2')
  assert.equal(catalog.get('personal', fork.id).steps[0].nodes[0].prompt, '自己的规范')
  assert.throws(() => catalog.save(personal, personal.digest), /变化/)
  const rollback = catalog.check({ id: 'coding', restore: '1' })
  catalog.publish({ id: 'coding', restore: '1', token: rollback.token })
  assert.equal(catalog.get('team', 'same').steps[0].nodes[0].prompt, '按公司规范工作')
  assert.equal(upgraded.steps[0].nodes[0].version, '2')
})

const identity = ({ source, id, name, version, digest }) => ({ source, id, name, version, digest })

test('18/21 · 发布后另一窗口先保存，历史展开版本仍可追溯且只能另存', (t) => {
  const { dirs, tpl } = example(t)
  const nodesDir = join(dirs.team, 'nodes')
  mkdirSync(nodesDir)
  const shared = { ...tpl.steps[0].nodes[0], id: 'coding', version: '1' }
  writeFileSync(join(nodesDir, 'coding.json'), JSON.stringify(shared))
  const settings = { ...dirs, nodesDir, canPublish: true }
  const own = { name: '本地审查', steps: [{ nodes: [{ id: 'review', ref: 'coding' }] }] }
  const baseline = createCatalog(settings).save(own)
  const catalog = createCatalog(settings)
  const release = (prompt) => {
    const change = { id: 'coding', patch: { prompt } }
    catalog.publish({ ...change, token: catalog.check(change).token })
  }
  release('核实需求')
  const intermediate = catalog.get('personal', baseline.id)
  release('核实需求与验收')
  const current = catalog.get('personal', baseline.id)
  const latest = catalog.save({ ...current, name: '另一窗口已更新' }, current.digest)
  const reopened = createCatalog(settings)
  for (const revision of [baseline, intermediate, current]) {
    assert.throws(() => reopened.save(revision, revision.digest), /变化/)
    const copy = reopened.save({ ...own, origin: identity(revision) })
    assert.deepEqual(copy.origin, identity(revision))
    assert.equal(copy.steps[0].nodes[0].version, '3')
  }
  assert.deepEqual(reopened.get('personal', baseline.id), latest)
  assert.throws(
    () => reopened.save({ ...own, origin: { ...identity(intermediate), name: '未核实的版本' } }),
    /来源|变化/,
  )
})

test('18 · 公司和个人副本绑定实际版本，后续改名和原模板升级不改来源', (t) => {
  const { catalog, write, tpl } = example(t)
  const company = catalog.get('team', 'same')
  const origin = identity(company)
  const fromPage = { name: '个人变体', steps: company.steps, origin }
  const mine = catalog.save(fromPage)
  assert.deepEqual(mine.origin, origin)
  assert.deepEqual(catalog.get('personal', mine.id), mine)
  assert.deepEqual(catalog.save(company).origin, origin)
  const second = catalog.save({ ...mine, name: '调整另一份' })
  assert.deepEqual(second.origin, identity(mine))
  assert.throws(() => catalog.save({ ...fromPage, origin: { ...origin, name: '冒名' } }), /来源|变化/)
  assert.throws(
    () => catalog.save({ ...fromPage, origin: { ...origin, digest: '0'.repeat(64) } }),
    /来源|变化/,
  )
  write({ ...tpl, name: '后续方案', version: '2' })
  assert.throws(() => catalog.save(fromPage), /来源|变化/)
  const updated = catalog.save({ ...mine, name: '旧来源仍可修改' }, mine.digest)
  assert.deepEqual(updated.origin, origin)
  assert.deepEqual(catalog.get('personal', updated.id), updated)
  assert.deepEqual(catalog.get('personal', second.id), second)
  assert.deepEqual(catalog.save({ name: '旧草稿', steps: mine.steps }).origin, undefined)
})

test('20 · 技能试跑保留公司来源与个人修订依据，模型无法伪造目标或用旧提案覆盖新版本', async (t) => {
  const { catalog } = example(t)
  const company = catalog.get('team', 'same')
  const adapter = {
    propose: ({ template }) => ({
      provider: '可控执行器',
      template: { ...template, name: '助手草稿', origin: { id: 'untrusted' } },
    }),
  }
  const designer = createDesigner(catalog, adapter)
  const plan = designer.trial(company)
  const { template: mine } = designer.save(plan)
  assert.deepEqual(mine.origin, identity(company))
  const proposal = await designer.propose({ template: mine, instruction: '换一个名称' })
  assert.deepEqual(proposal.template.origin, identity(mine))
  assert.throws(
    () => designer.save({ ...proposal, template: { ...proposal.template, origin: undefined } }),
    /来源已变化/,
  )
  assert.equal(catalog.list().templates.length, 2)
  const copy = catalog.save({ name: '另一模板', steps: mine.steps })
  const apply = (base) =>
    designer.save({
      ...proposal,
      template: { ...proposal.template, id: base.id },
      baseDigest: base.digest,
    })
  assert.throws(() => apply(copy), /基线|变|提案/)
  const changed = apply(mine).template
  assert.deepEqual(changed.origin, identity(company))
  assert.throws(() => apply(changed), /基线|变|提案/)
  assert.equal(catalog.get('personal', copy.id).name, '另一模板')
})

test('21 · 分阶段 Matt 候选可验证、发布、撤回，版本记录来源可核验', (t) => {
  const { dirs, tpl, write } = example(t)
  const nodesDir = join(dirs.team, 'nodes')
  mkdirSync(nodesDir)
  const node = { ...tpl.steps[0].nodes[0], kind: 'pack', packId: 'mattpocock', id: 'api', version: '1' }
  writeFileSync(join(nodesDir, 'api.json'), JSON.stringify(node))
  write({ ...tpl, steps: [{ nodes: [{ id: 'backend', ref: 'api', designGate: true }] }] })
  const catalog = createCatalog({ ...dirs, nodesDir, canPublish: true })
  const patch = { id: 'api', patch: { prompt: '设计、实现、单测' } }
  const checked = catalog.check(patch)
  assert.equal(checked.passed, true)
  const published = catalog.publish({ ...patch, token: checked.token })
  assert.equal(published.candidate.version, '2')
  const rollback = { id: 'api', restore: '1' }
  const receipt = catalog.check(rollback)
  assert.throws(
    () => catalog.publish({ id: 'api', patch: { prompt: node.prompt }, token: receipt.token }),
    /变化/,
  )
  catalog.publish({ ...rollback, token: receipt.token })
  const [reopened] = createCatalog({ ...dirs, nodesDir }).list().publicNodes
  assert.deepEqual(reopened.versions, ['2', '1'])
  assert.deepEqual(
    reopened.releases.map((r) => r.version),
    ['3', '2', '1'],
  )
  assert.equal(reopened.releases[0].restore, '1')
  assert.equal(reopened.releases[1].restore, undefined)
  assert.equal(reopened.releases[2].releasedAt, undefined)
  assert.ok(Number.isFinite(Date.parse(reopened.releases[0].releasedAt)))
  assert.equal(catalog.get('team', 'same').steps[0].nodes[0].prompt, node.prompt)
})

test('18 · 并发编辑保留原版，另存个人副本可追溯到打开时版本', (t) => {
  const { catalog, tpl } = example(t)
  const v1 = catalog.save(tpl)
  const v2 = catalog.save({ ...v1, name: '另一窗口的修改' }, v1.digest)
  const candidate = { name: '保留我的修改', steps: v1.steps, origin: identity(v1) }
  assert.throws(() => catalog.save({ ...v1, ...candidate }, v1.digest), /变化/)
  const own = catalog.save(candidate)
  assert.deepEqual(own.origin, identity(v1))
  assert.deepEqual(catalog.get('personal', v2.id), v2)
  assert.throws(
    () => catalog.save({ ...candidate, origin: { ...identity(v1), version: '0' } }),
    /来源|变化/,
  )
})

test('20 · 未支持的高级能力或重复返回点不允许被提案校验静默删除', async (t) => {
  const { catalog, tpl } = example(t)
  const node = tpl.steps[0].nodes[0]
  const ask = (template) =>
    createDesigner(catalog, { propose: async () => ({ template }) }).propose({
      template: null,
      instruction: '起草',
    })
  await assert.rejects(ask({ ...tpl, edges: [{ from: 'dev', to: 'dev' }] }), /不支持/)
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [node], join: 'first' }] }), /不支持/)
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [{ ...node, when: 'unavailable' }] }] }), /不支持/)
  await assert.rejects(
    ask({
      ...tpl,
      steps: [
        { nodes: [node] },
        { nodes: [{ ...node, id: 'check', loop: { target: 'dev', limit: 2, targets: ['dev'] } }] },
      ],
    }),
    /不支持/,
  )
  await assert.rejects(
    ask({ ...tpl, steps: [{ nodes: [{ ...node, kind: 'human', window: '20:00-08:00' }] }] }),
    /人工/,
  )
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [{ ...node, aiApproval: true }] }] }), /确认/)
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [{ ...node, checklist: ['已核实'] }] }] }), /清单/)
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [{ ...node, scriptId: 'delivery' }] }] }), /脚本/)
  await assert.rejects(ask({ ...tpl, steps: [{ nodes: [{ ...node, packId: 'mattpocock' }] }] }), /Pack/)
  assert.equal(catalog.list().templates.length, 1)
})

test('20 · 助手等待期间源模板已变更，不返回可套用的旧提案', async (t) => {
  const { catalog } = example(t)
  const mine = catalog.save(catalog.get('team', 'same'))
  const mutate = async ({ template }) => {
    catalog.save({ ...mine, name: '更晚保存的模板' }, mine.digest)
    return { template: { ...template, name: '基于旧版起草' } }
  }
  const ask = createDesigner(catalog, { propose: mutate })
  await assert.rejects(
    ask.propose({ template: mine, instruction: '调整流程' }),
    (e) => e.status === 409 && e.code === 'stale',
  )
  assert.equal(catalog.get('personal', mine.id).name, '更晚保存的模板')
  assert.equal(catalog.list().templates.length, 2)
})

test('21 · 节点新增资料或仅覆盖指令也能转为独立副本，不丢失公共执行内容', (t) => {
  const { dirs, tpl, write } = example(t)
  const nodesDir = join(dirs.team, 'nodes')
  mkdirSync(nodesDir)
  const node = { ...tpl.steps[0].nodes[0], id: 'coding', version: '1' }
  writeFileSync(join(nodesDir, 'coding.json'), JSON.stringify(node))
  write({ ...tpl, steps: [{ nodes: [{ id: 'dev', ref: 'coding' }] }] })
  const catalog = createCatalog({ ...dirs, nodesDir, canPublish: true })
  const fork = (patch) =>
    catalog.save({ name: '局部变更', steps: [{ nodes: [{ id: 'dev', ref: 'coding', ...patch }] }] })
      .steps[0].nodes[0]
  const attachment = { role: 'instruction', name: '标准.md', digest: '1'.repeat(64), size: 123 }
  const own = fork({ materials: [attachment] })
  assert.equal(own.ref, undefined)
  assert.equal(own.prompt, node.prompt)
  assert.deepEqual(own.materials, [attachment])
  assert.equal(fork({ prompt: '其他内容' }).expected, node.expected)
  assert.equal(fork({ materials: [] }).ref, 'coding')
  assert.equal(fork({ requires: ['git'] }).ref, 'coding')
  assert.throws(
    () => catalog.check({ id: 'coding', patch: { prompt: 'x', scriptPath: '不可发布' } }),
    /不支持/,
  )
  const unchanged = { id: 'coding', patch: { prompt: node.prompt + ' ' } }
  const checked = catalog.check(unchanged)
  assert.equal(checked.passed, false)
  assert.throws(() => catalog.publish({ ...unchanged, token: checked.token }), /验证/)
})

test('隔离试跑按已登记 Pack 阶段演练 3 份题目文档及摘要单份交接，不把样本写回模板', t=>{
  const {catalog}=example(t)
  const ready=createDesigner(catalog,{catalog:()=>({packs:[{id:'matt',stages:['design','implement','test']}]})})
  const docs=['规则.md','接口.md','测试.md']
  for(const names of [docs,['研发摘要.md']]){
    const artifactOutputs=names.map((relativePath,index)=>({key:'coupon.doc'+index,phase:'design',kind:'topic',relativePath}))
    const inputRefs=artifactOutputs.map(({key})=>({type:'artifact',nodeId:'a',key}))
    const draft={name:'商城交接',steps:[
      {nodes:[{id:'a',kind:'pack',name:'设计',packId:'matt',prompt:'写文档',artifactOutputs}]},
      {nodes:[{id:'b',kind:'prompt',name:'开发',prompt:'读文件',inputRefs,artifactOutputs:[{key:'dev.receipt',kind:'report',relativePath:'签收报告.md'}]}]},
    ]}
    const result=ready.trial(draft)
    assert.ok(result.checks.every(check=>check.ok))
    assert.equal(result.template.steps[0].nodes[0].packProfile,undefined)
    assert.deepEqual(result.template.steps[1].nodes[0].inputRefs,inputRefs)
    assert.doesNotMatch(JSON.stringify(result.template),/observedTopicFiles/)
    assert.throws(()=>createDesigner(catalog,{catalog:()=>({packs:[{id:'matt',stages:[]}]})}).trial(draft),/单阶段/)
  }
})
