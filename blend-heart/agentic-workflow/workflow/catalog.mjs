import { existsSync, readdirSync,renameSync,mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ensure, id, readJson, saveJson, digest } from './data.mjs'
import { templateFrom, templateIdentity,definition } from './definition.mjs'
import { openLibrary, releaseTools } from './library.mjs'

export function createCatalog({ team, personal, nodesDir, canPublish, validateSave }) {
  // Public releases change the expanded digest without incrementing the
  // personal version. Keep the verified identities shown to open editors.
  // Only a personal save persists them, never a catalog read or a release.
  const observed = new Map()
  function expose({ template }) {
    if (template.source === 'personal') {
      const versions = observed.get(template.id) || new Map()
      versions.set(template.digest, templateIdentity(template))
      observed.set(template.id, versions)
    }
    return template
  }
  function identities(item) {
    if (!item) return []
    const current = templateIdentity(item.template)
    if (current.source !== 'personal') return [current]
    return [current, ...(observed.get(current.id)?.values() || []), ...item.revisions]
  }
  function index() {
    const library = openLibrary(nodesDir),
      items = new Map(),
      issues = library.issues
    for (const [source, dir] of Object.entries({ team, personal })) {
      if (!existsSync(dir)) continue
      const files = readdirSync(dir, { withFileTypes: true }).filter(
        (f) => f.isFile() && f.name.endsWith('.json'),
      )
      for (const f of files) {
        try {
          const file = join(dir, f.name),
            raw = readJson(file)
          const template = templateFrom(raw, source, library.resolve)
          const key = source + ':' + template.id
          if (items.has(key)) {
            items.set(key, null)
            issues.push('模板标识重复，已停用 ' + key)
          } else
            items.set(key, {
              file,
              template,
              revisions: Array.isArray(raw.revisions) ? raw.revisions : [],
            })
        } catch (e) {
          issues.push(f.name + ' · ' + e.message)
        }
      }
    }
    return { items, issues, publicNodes: library.publicNodes }
  }
  function find(source, templateId, expected) {
    ensure(['team', 'personal'].includes(source), '请选择模板来源')
    const key = source + ':' + id(templateId, '模板标识')
    const item = index().items.get(key)
    ensure(item !== null, '模板标识重复，请先整理模板库', 409, 'duplicate')
    ensure(item, '找不到指定模板，请刷新后重新选择', 404, 'missing_template')
    if (expected !== undefined)
      ensure(item.template.digest === expected, '模板或节点版本已变化，请重新核对', 409, 'stale')
    return item
  }
  const mine = join(personal,'..','nodes')
  function savedNodes(){
    if(!existsSync(mine))return []
    return readdirSync(mine,{withFileTypes:true}).filter(e=>e.isFile()&&/^local-[a-f0-9-]+\.json$/.test(e.name)).flatMap(e=>{
      try{
        const node=definition(readJson(join(mine,e.name)))
        return node.id+'.json'===e.name?[{...node,digest:digest(node)}]:[]
      }catch{return []}
    })
  }
  function trash(dir,file){
    const archive=join(dir,'.trash')
    mkdirSync(archive,{recursive:true})
    renameSync(file,join(archive,randomUUID()+'.json'))
    return {ok:true}
  }
  function list() {
    const { items, issues, publicNodes } = index()
    return { personalNodes:savedNodes(), templates: [...items.values()].filter(Boolean).map(expose), issues, publicNodes }
  }
  function sourceOf(draft) {
    if (
      !draft?.source ||
      !draft?.id ||
      !draft.digest ||
      (draft.source === 'personal' && draft.id === 'draft')
    )
      return undefined
    return templateIdentity(find(draft.source, draft.id, draft.digest).template)
  }
  function verifyOrigin(value) {
    if (!value) return
    const origin = templateIdentity(value)
    const item = find(origin.source, origin.id)
    // An older edit may be saved separately after another tab updated the
    // original. Only known revisions may be used as historical sources.
    const versions = identities(item)
    ensure(
      versions.some((v) => digest(v) === digest(origin)),
      '模板来源或版本已变化，请重新核对',
      409,
      'stale',
    )
  }
  function prepare(draft, templateId = 'draft', version = '1', base) {
    const library = openLibrary(nodesDir)
    ensure(
      Array.isArray(draft?.steps) &&
        draft.steps.every(
          (s) => Array.isArray(s?.nodes) && s.nodes.every((n) => n && typeof n === 'object'),
        ),
      '模板步骤格式错误',
    )
    const steps = draft.steps.map((s) => ({ nodes: s.nodes.map(library.detachEdited) }))
    const origin = base ? base.template.origin : sourceOf(draft) || draft.origin
    const saved = templateFrom(
      { ...draft, id: templateId, version, steps, origin },
      'personal',
      library.resolve,
    )
    validateSave?.(saved)
    return saved
  }
  return {
    list,
    remove({source,templateId,digest:expected}){
      ensure(source==='personal'&&expected,'只能删除已核对的个人模板')
      const row=find(source,templateId,expected)
      return trash(personal,row.file)
    },
    saveNode({node,nodeId,digest:expected}){
      ensure(node&&!node.loop&&!node.repairOnly,'循环或专用修复需保留整段，请另存流程模板')
      const {ref,version,loop,repairOnly,...value}=node
      const list=savedNodes()
      if(nodeId)ensure(list.some(n=>n.id===nodeId&&n.digest===expected),'个人节点已变化，请刷新',409)
      const saved=definition({...value,id:nodeId||'local-'+randomUUID()})
      ensure(!list.some(n=>n.id!==saved.id&&n.name===saved.name),'已有同名个人节点，请修改名称后再保存')
      validateSave?.({steps:[{nodes:[saved]}]})
      saveJson(join(mine,saved.id+'.json'),saved)
      return {node:{...saved,digest:digest(saved)}}
    },
    removeNode({nodeId,digest:expected}){
      const node=savedNodes().find(n=>n.id===nodeId&&n.digest===expected)
      ensure(node,'个人节点已变化，请刷新',409)
      return trash(mine,join(mine,node.id+'.json'))
    },
    prepare,
    sourceOf,
    ...releaseTools({ dir: nodesDir, list, canPublish }),
    publishTeam({template,templateId,baseDigest}){
      ensure(canPublish===true,'仅维护人可发布公司模板',403)
      ensure(typeof baseDigest==='string'&&baseDigest,'缺少原模板版本',409)
      const base=find('team',templateId,baseDigest)
      const current=base.template.version
      const version=/\d+$/.test(current)?current.replace(/\d+$/,n=>String(BigInt(n)+1n)):current+'.1'
      const saved=prepare(template,templateId,version,base)
      const library=openLibrary(nodesDir)
      const steps=saved.steps.map(s=>({nodes:s.nodes.map(library.detachEdited)}))
      const raw={id:templateId,name:saved.name,description:saved.description,version,steps}
      if(saved.category)raw.category=saved.category
      const next=templateFrom(raw,'team',library.resolve)
      saveJson(base.file,raw)
      return next
    },
    save(draft, baseDigest) {
      ensure(draft && typeof draft === 'object', '模板不能为空')
      if (baseDigest != null) ensure(draft.source === 'personal', '公司模板只能另存为个人副本')
      const base = baseDigest == null ? null : find('personal', draft.id, baseDigest)
      const templateId = base?.template.id || 'mine-' + randomUUID()
      const version = String((Number.parseInt(base?.template.version, 10) || 0) + 1)
      const library = openLibrary(nodesDir)
      const saved = prepare(draft, templateId, version, base)
      if (!base) verifyOrigin(saved.origin)
      const encoded = saved.steps.map((s) => ({ nodes: s.nodes.map(library.detachEdited) }))
      const previous = [templateIdentity(saved), ...identities(base)]
      const revisions = [
        ...new Map(previous.filter((v) => v?.digest).map((v) => [v.digest, v])).values(),
      ]
      saveJson(base?.file || join(personal, templateId + '.json'), {
        ...saved,
        steps: encoded,
        revisions,
      })
      observed.delete(templateId)
      return saved
    },
    get: (source, templateId, expected) => expose(find(source, templateId, expected)),
  }
}
