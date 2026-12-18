<script setup>
import {handoffLabel} from '../shared/handoffSettings.js'
import {ElMessage} from 'element-plus'
import {request} from '../client.js'
import { computed,ref } from 'vue'
import { Clock, Link, Close, Connection, Document, CircleCheck, Setting } from '@element-plus/icons-vue'
import NodeIcon from '../shared/NodeIcon.vue'
import NodeSettingPanel from './NodeSettingPanel.vue'
import Materials from '../shared/Materials.vue'
import FlowDialog from '../shared/FlowDialog.vue'
import LoopSettings from './LoopSettings.vue'
import LineField from './LineField.vue'
import HandoffSettings from './HandoffSettings.vue'
import {phases} from '../present.js'
import { detached, clone, contentKeys, kinds } from './editing.js'
const n = defineModel({ type: Object, required: true })
const props = defineProps({ catalog: Object, steps: Array, index: Number, pair: Boolean, standalone:Boolean })
defineEmits(['close'])
const saving=ref(false)
async function keep(){
 if(saving.value)return
 saving.value=true
 try{
  const {node}=await request('/nodes/personal',{node:n.value})
  ;(props.catalog.personalNodes??=[]).push(node)
  ElMessage.success('已保存到我的节点，下次添加时可直接选用')
 }catch(e){ElMessage.error(e.message)}finally{saving.value=false}
}
function changeDocumentRule(rule){
  if(rule)n.value.documentRule=rule
  else delete n.value.documentRule
  if(rule!=='sections')delete n.value.sections
  if(!rule||rule==='noDifferences')delete n.value.repairLimit
}
function changeKind(event){
  const node=n.value, kind=event.target.value
  event.target.value=node.kind
  if(kind===node.kind)return
  const remove=['ref','version','scriptId','packId','designGate','checklist','manualTakeover','aiApproval','manual']
  if(kind==='human'||kind==='script'&&node.inputRefs?.some(ref=>ref.type!=='artifact'))remove.push('inputRefs')
  if(kind!=='pack')remove.push('sharedFiles')
  if(kind==='human'||(node.kind==='pack'&&kind!=='pack'))remove.push('artifactOutputs')
  if(kind!=='pack'&&node.artifactOutputs?.some(slot=>slot.kind==='topic'||slot.kind==='manifest'))remove.push('artifactOutputs')
  if(kind==='human'||(kind==='script'&&node.documentRule!=='markdown'))remove.push('documentRule','sections')
  if(kind!=='prompt')remove.push('minCases','repairLimit')
  if(kind==='human')remove.push('systemId','window','writes','agreements','requires','peerReview')
  if(['human','script'].includes(kind))remove.push('skillPaths','environmentPrompt','autonomous')
  const labels={documentRule:'交付格式',manualTakeover:'人工接管',repairLimit:'返工上限',sharedFiles:'旧版交接文件',artifactOutputs:'标准交接产物',minCases:'程序验收',ref:'公共引用',scriptId:'脚本',packId:'Pack',designGate:'设计确认',checklist:'核对清单',aiApproval:'代批',manual:'人工确认',systemId:'系统',window:'时段',writes:'写入权限',agreements:'交接字段',requires:'环境条件',peerReview:'复核',skillPaths:'技能',environmentPrompt:'环境提示',autonomous:'自主执行'}
  const lost=remove.filter(k=>node[k]&&labels[k]).map(k=>labels[k])
  if(lost.length&&!window.confirm('切换到'+kinds[kind]+'将移除'+lost.join('、')+'。继续吗？'))return
  for(const key of remove)delete node[key]
  if(node.name===kinds[node.kind])node.name=kinds[kind]
  node.kind=kind
}
const packChange=ref(null)
function setPack(id, clearsDesign){
  n.value.packId=id
  if(clearsDesign)approval('designGate',false)
}
function changePack(event){
  const node=n.value, next=event.target.value
  event.target.value=node.packId||''
  if(next===node.packId)return
  const target=props.catalog?.packs?.find(pack=>pack.id===next)
  if(!target)return
  const clearsDesign=!target.stages?.includes('design')
  const lost=clearsDesign?[
    node.designGate&&'详细设计后暂停确认',
    !node.manual&&node.checklist?.length&&'核对清单',
    !node.manual&&node.aiApproval&&'允许 AI 代批',
  ].filter(Boolean):[]
  if(lost.length){packChange.value={id:next, name:target.name||next, lost};return}
  setPack(next,clearsDesign)
}
function confirmPack(){
  const change=packChange.value
  packChange.value=null
  if(change)setPack(change.id,true)
}
const refId=r=>JSON.stringify([r.nodeId,r.type,r.key])
const inputMode=computed(()=>!n.value.inputRefs?.length?'':n.value.inputRefs.some(ref=>ref.type==='artifact')?'artifact':'legacy')
const canSelect=option=>!inputMode.value||(option.ref?.type==='artifact'?'artifact':'legacy')===inputMode.value
const inputChoices=computed(()=>{
  const choices=new Map()
  for(const step of (props.steps||[]).slice(0,props.index)){
    for(const from of step.nodes){
      if(from.kind==='human'||from.repairOnly)continue
      function add(type,key,label,kind,display=key){
        const ref={nodeId:from.id,type,key,...(kind&&{kind})}
        choices.set(refId(ref),{ref,label:[from.name,display,label].filter(Boolean).join(' · ')})
      }
      for(const item of from.artifactOutputs||[])if(item.key)
        add('artifact',item.key,item.phase?(props.catalog?.packs?.find(p=>p.id===from.packId)?.details?.[item.phase]?.label||phases[item.phase]||item.phase):'',item.kind,handoffLabel(item))
      if(from.artifactOutputs?.length||n.value.kind==='script')continue
      add('report',from.expected||'工作记录.md','旧版正文')
      const folders=new Map()
      for(const k of from.sharedFiles||[]){
        add('file',k,'文件')
        const parts=k.split('/')
        for(let i=1;i<parts.length;i++){
          const path=parts.slice(0,i).join('/')+'/'
          if(!folders.has(path))folders.set(path,[])
          folders.get(path).push({nodeId:from.id,type:'file',key:k})
        }
      }
      for(const [path,files] of folders)choices.set(JSON.stringify([from.id,'folder',path]),{
        files,label:from.name+' · 目录 · '+path+'（'+files.length+' 个已声明文件）'
      })
      for(const k of from.agreements||[])add('field',k,'字段')
    }
  }
  for(const ref of n.value.inputRefs||[])if(!choices.has(refId(ref)))
    choices.set(refId(ref),{ref,label:'来源失效 · '+ref.key})
  return choices
})
function updateRefs(ids){
  if(ids.length){
    const refs=ids.flatMap(id=>{
      const choice=inputChoices.value.get(id)
      return choice?(choice.files||[choice.ref]):[]
    })
    n.value.inputRefs=[...new Map(refs.map(ref=>[refId(ref),ref])).values()]
  }
  else delete n.value.inputRefs
}
const human = computed(() => n.value.kind === 'human')
const model = computed(() => ['prompt', 'pack'].includes(n.value.kind))
const packProfile=computed(()=>n.value.kind==='pack'?(props.catalog?.packs?.find(p=>p.id===n.value.packId)||n.value.packProfile):null)
const stages=computed(()=>packProfile.value?.stages||[])
const parallel = computed(() => props.steps[props.index]?.nodes?.length > 1)
const base = computed(() => props.catalog.publicNodes?.find((b) => b.id === n.value.ref))
const stale = computed(
  () => n.value.ref && (!base.value || String(n.value.version) !== String(base.value.version)),
)
const local = computed(() => detached(n.value, base.value))
function restore() {
  if (!base.value || stale.value) return
  for (const key of [...contentKeys, 'materials', 'packId', 'scriptId']) {
    const value = base.value[key]
    if (value === undefined) delete n.value[key]
    else n.value[key] = clone(value)
  }
  if (!stages.value.length) approval('designGate', false)
}
function setWindow(part, value) {
  const time = n.value.window.split('-')
  time[part] = value
  n.value.window = time.join('-')
}
function check(id, enabled) {
  n.value.requires = enabled
    ? [...(n.value.requires || []), id]
    : n.value.requires.filter((x) => x !== id)
}
function approval(key, enabled) {
  if (enabled) n.value[key] = true
  else delete n.value[key]
  if (!n.value.manual && !n.value.designGate && !human.value) {
    delete n.value.aiApproval
    delete n.value.checklist
  }
}
const inputsSummary = computed(() => [
  n.value.inputRefs?.length && n.value.inputRefs.length + ' 项接收',
  n.value.materials?.length && n.value.materials.length + ' 份资料',
].filter(Boolean).join(' · ') || '未配置')
const outputSummary = computed(() => n.value.artifactOutputs?.length
  ? n.value.artifactOutputs.length + ' 项协议'
  : n.value.sharedFiles?.length ? n.value.sharedFiles.length + ' 份旧版文件'
  : n.value.agreements?.length ? n.value.agreements.length + ' 项并行字段' : '未声明交接')
const reviewSummary = computed(() => [
  (n.value.documentRule || n.value.minCases) && '程序验收',
  n.value.peerReview && 'AI 复核',
  n.value.designGate && '设计确认',
  n.value.manual && '完成确认',
  n.value.loop && '循环',
].filter(Boolean).join(' · ') || '基础验收')
const runSummary = computed(() => {
  const {window,systemId,writes,environmentPrompt,requires} = n.value
  if(window)return window
  return systemId || writes || environmentPrompt || requires?.length ? '已配置' : '默认条件'
})
const unavailable = computed(() =>
  (n.value.requires || []).filter((id) => !props.catalog.checks?.some((x) => x.id === id)),
)
function syncTool(id) {
  const tool = props.catalog.scripts?.find(t => t.id === id)
  if (!tool) return
  const node = n.value
  if (node.ref) return
  if (node.name === kinds.script || props.catalog.scripts.some(t => t.name === node.name)) node.name = tool.name
  if (!node.expected || props.catalog.scripts.some(t => t.output === node.expected)) node.expected = tool.output || ''
}
</script>
<template>
  <section class="wf-stack node-settings" aria-label="节点设置">
    <div class="wf-row heading">
      <NodeIcon :node="n" />
      <h2 class="wf-flex">节点设置</h2>
      <button v-if="!standalone&&!n.loop&&!n.repairOnly&&!n.inputRefs?.length" type="button" class="wf-btn small" :disabled="saving" @click="keep">存为我的节点</button>
      <button
        type="button"
        class="wf-btn link icon"
        title="关闭节点设置"
        aria-label="关闭节点设置"
        @click="$emit('close')"
      >
        <Close />
      </button>
    </div>
    <slot />
    <NodeSettingPanel title="执行方式" :icon="Setting" :summary="stages.length ? stages.length + ' 个阶段' : ''">
      <label class="wf-field">节点类型
        <select class="wf-input" aria-label="节点类型" :value="n.kind" @change="changeKind">
          <option v-for="(label,id) in kinds" :key="id" :value="id" :disabled="id==='human' && !!(n.loop||n.repairOnly)">{{label}}</option>
        </select>
      </label>
      <div v-if="n.ref" class="wf-note" :class="local || stale ? 'warn' : 'info'">
        <template v-if="stale">公共节点版本已变化，请刷新模板后重新核对。</template>
        <template v-else-if="local"
          >执行内容已修改，将独立维护。<button type="button" class="wf-btn small link" @click="restore">
            恢复公共引用
          </button></template
        >
        <template v-else
          ><Link class="wf-icon" /> {{ base.name }} · v{{ n.version
          }}<small>修改执行内容即解除引用，改时段仍跟随发布。</small></template
        >
      </div>
      <label class="wf-field"
        >节点名称
        <input class="wf-input" aria-label="节点名称" maxlength="100" v-model="n.name" />
      </label>
      <template v-if="n.kind === 'pack'">
        <label class="wf-field"
          >研发 Pack
          <select
            class="wf-input"
            aria-label="研发 Pack"
            :value="n.packId"
            @change="changePack"
          >
            <option value="" disabled>选择已登记的 Pack</option>
            <option v-if="n.packId && !catalog.packs?.some((x) => x.id === n.packId)" :value="n.packId">
              {{ n.packId }}（不可用）
            </option>
            <option v-for="pack in catalog.packs" :key="pack.id" :value="pack.id">
              {{ pack.name || pack.id }}
            </option>
          </select>
        </label>
        <div class="wf-note wf-stack" v-if="stages.length">
          <span>{{ stages.includes('implement') ? '详细设计 → 实现 → 单元测试' : '详细设计 → 测试' }}</span>
          <small>同一研发题和会话，按阶段保留结果。</small>
        </div>
      </template>
      <label v-else-if="n.kind === 'script'" class="wf-field"
        >内置工具
        <select class="wf-input" v-model="n.scriptId" @change="syncTool($event.target.value)" aria-label="内置工具">
          <option value="" disabled>选择内置工具</option>
          <option
            v-if="n.scriptId && !catalog.scripts?.some((x) => x.id === n.scriptId)"
            :value="n.scriptId"
          >
            {{ n.scriptId }}（不可用）
          </option>
          <option v-for="script in catalog.scripts" :key="script.id" :value="script.id">
            {{ script.name || script.id }}
          </option>
        </select>
      </label>
      <label class="wf-field"
        >{{ human ? '确认事项' : model ? '节点指令' : '执行说明（可选）' }}
        <textarea
          :aria-label="human ? '确认事项' : model ? '节点指令' : '执行说明'"
          class="wf-input"
          v-model="n.prompt"
          maxlength="16000"
          :rows="human ? 3 : 4"
          :placeholder="
            human ? '需要核对什么、参考哪些材料' : model ? '写明任务、约束和输出要求' : '记录脚本的用途'
          "
        ></textarea>
      </label>
      <label v-if="model" class="wf-check"
        ><input type="checkbox" v-model="n.autonomous" />自主执行，不主动提问</label
      >
      <small v-if="model && n.autonomous">遇到没有约定的业务决策时暂停本分支，并发送本地待办。</small>
      <label v-if="model && catalog.nodeSkills" class="wf-field">本节点追加技能
        <el-select multiple filterable :model-value="n.skillPaths || []" @update:model-value="n.skillPaths=$event" placeholder="搜索本机技能，可多选">
          <el-option v-for="skill in catalog.nodeSkills" :key="skill.id" :label="skill.name" :value="skill.id" :title="skill.id"/>
        </el-select>
        <small>只给此节点的执行会话追加已安装技能。不改 Pack，不增加权限，也不自动传给下游。</small>
      </label>
    </NodeSettingPanel>
    <NodeSettingPanel title="输入与资料" v-if="!human" :icon="Connection" :summary="inputsSummary">
      <label v-if="!standalone && ['prompt','pack','script'].includes(n.kind) && inputChoices.size" class="wf-field">
        接收上游产物
        <el-select multiple filterable :model-value="(n.inputRefs||[]).map(refId)" @update:model-value="updateRefs" placeholder="选择标准交接产物或旧版输入">
          <el-option v-for="[id,option] in inputChoices" :key="id" :value="id" :label="option.label" :disabled="!canSelect(option)"/>
        </el-select>
        <small>在模板中选一次，运行时自动接收对应版本。仅供人审的材料不会自动成为下游输入。旧版来源仍按原规则交接；要更换模式，请先清空已选输入。</small>
      </label>
      <small v-else-if="!standalone">{{index===0 ? '首个步骤没有上游输入。' : '当前没有可选的上游产物。'}}</small>
      <details class="wf-fold" :open="Boolean(n.materials?.length)">
        <summary>预设资料{{ n.materials?.length ? ' · ' + n.materials.length : '' }}</summary>
        <Materials v-model="n.materials" :allow-requirement="false" />
      </details>
    </NodeSettingPanel>
    <NodeSettingPanel title="产出与交接" v-if="!human" :icon="Document" :summary="outputSummary">
      <label class="wf-field"
        >回执正文名称
        <input
          class="wf-input"
          v-model="n.expected"
          maxlength="4000"
          aria-label="预期产物"
          placeholder="如 接口说明.md"
        />
        <small>回执用于记录结果和供人验收，不会自动按机器交接传给下游。</small>
      </label>
      <HandoffSettings v-if="!human&&!n.repairOnly" v-model="n" :stages="stages" :phase-labels="packProfile?.details" :steps="steps" />
      <details v-if="n.kind==='pack' && (!n.artifactOutputs?.length || n.sharedFiles?.length)" class="wf-fold" :open="Boolean(n.sharedFiles?.length)">
        <summary>旧版交接文件 · {{ n.sharedFiles?.length || 0 }}</summary>
        <LineField v-model="n.sharedFiles" label="必交文本文件" hint="每行一个题内相对路径，例如 设计/接口.md" />
        <small>仅用于兼容旧模板。新流程请用「机器交接」声明并显式订阅。</small>
      </details>
      <details
        v-if="!human && (parallel || n.agreements?.length)"
        class="wf-fold"
        :open="Boolean(n.agreements?.length)"
      >
        <summary>并行交接约定</summary>
        <LineField v-model="n.agreements" label="交接字段" hint="如 unit" />
        <small>汇合时比较同名字段，发现不一致就暂停并请人决定。</small>
      </details>
    </NodeSettingPanel>
    <NodeSettingPanel title="验收与确认" :icon="CircleCheck" :summary="human ? (n.aiApproval ? '允许 AI 代批' : '人工确认') : reviewSummary">
      <div class="wf-stack" v-if="human">
        <LineField v-model="n.checklist" label="核对清单" hint="如检查接口影响范围" />
        <label class="wf-field"
          >确认依据（可选）
          <textarea
            class="wf-input"
            v-model="n.acceptance"
            rows="2"
            maxlength="4000"
            aria-label="确认依据"
            placeholder="哪些条件达成后可以确认"
          ></textarea>
        </label>
        <label class="wf-check"><input type="checkbox" v-model="n.aiApproval" />允许 AI 代批</label>
        <small v-if="n.aiApproval">授权后默认 AI 代批，发起人可改回人工。</small>
      </div>
      <template v-else>
        <label class="wf-field"
          >验收条件
          <textarea
            class="wf-input"
            v-model="n.acceptance"
            rows="2"
            maxlength="4000"
            aria-label="验收条件"
            placeholder="用什么依据判定通过"
          ></textarea>
        </label>
        <div v-if="stages.length" class="wf-stack stage-gate">
          <label class="wf-check">
            <input
              type="checkbox"
              :checked="n.designGate"
              @change="approval('designGate', $event.target.checked)"
              :disabled="!catalog.capabilities?.designGate && !n.designGate"
            />详细设计后暂停确认
          </label>
          <small v-if="!catalog.capabilities?.designGate">当前执行器不支持分阶段确认。</small>
        </div>
        <details
          class="wf-fold"
          :open="Boolean(n.documentRule || n.minCases || n.manual || n.designGate || n.peerReview || n.aiApproval)"
        >
          <summary>复核与确认</summary>
          <div class="wf-stack">
            <label v-if="!n.minCases" class="wf-field">程序验收 · 交付格式
              <select class="wf-input" :value="n.documentRule || ''" @change="changeDocumentRule($event.target.value)">
                <option value="">不检查格式</option>
                <option v-if="n.kind!=='script'" value="sections">Markdown 必备章节</option>
                <option value="markdown">Markdown 标题与清单</option>
                <option v-if="n.kind!=='script'" value="json">有效 JSON</option>
                <option v-if="n.kind!=='script'" value="noDifferences">JSON 差异清单为空（differences）</option>
              </select>
            </label>
            <label v-if="n.documentRule==='sections'" class="wf-field">必备章节
              <textarea class="wf-input" rows="3" placeholder="每行一个标题，不含 # 号" :value="(n.sections||[]).join('\n')" @change="n.sections=$event.target.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)"></textarea>
            </label>
            <template v-if="n.kind==='prompt' && !n.documentRule">
              <label class="wf-check"><input type="checkbox" :checked="n.minCases != null" @change="$event.target.checked ? n.minCases = 10 : (delete n.minCases, delete n.repairLimit)" />程序验收 · 核对用例数量</label>
              <label v-if="n.minCases != null" class="wf-field">最少不同用例数
                <input class="wf-input" type="number" min="1" max="10000" v-model.number="n.minCases" />
                <small>检查 JSON 数组中的唯一 id。通过后才进入 AI 复核与人工确认。</small>
              </label>
            </template>
            <template v-if="n.kind==='prompt' && (n.minCases || n.documentRule && n.documentRule!=='noDifferences')">
              <label class="wf-field">程序验收未过时自动返工
                <select class="wf-input" :value="n.repairLimit || 0" @change="n.repairLimit = Number($event.target.value)">
                  <option value="0">不自动返工</option>
                  <option v-for="i in 5" :key="i" :value="i">最多 {{ i }} 次</option>
                </select>
                <small>每轮单独计算。全流程最多追加派工 20 次，包含技术重跑和循环。</small>
              </label>
            </template>
            <label class="wf-check"><input type="checkbox" v-model="n.peerReview" />由另一位 AI 复核</label>
            <label class="wf-check"
              ><input
                type="checkbox"
                :checked="n.manual"
                @change="approval('manual', $event.target.checked)"
              />执行后需要确认</label
            >
            <template v-if="n.manual || n.designGate">
              <small v-if="n.designGate && n.manual"
                >详细设计和执行结束时各确认一次，共用以下清单和代批设置。</small
              >
              <small v-else-if="n.designGate">以下设置用于详细设计确认。</small>
              <LineField v-model="n.checklist" label="核对清单" hint="每行一项" />
              <label class="wf-check"><input type="checkbox" v-model="n.aiApproval" />允许 AI 代批</label>
              <small v-if="n.aiApproval">授权后默认 AI 代批，发起人可改回人工。</small>
            </template>
          </div>
        </details>
        <label v-if="n.aiApproval || n.peerReview || n.loop?.judge==='ai'" class="wf-check">
          <input type="checkbox" v-model="n.manualTakeover" />AI 无法判断时允许人工接管
        </label>
        <details v-if="!standalone && !human && !parallel && !n.repairOnly" class="wf-fold" :open="Boolean(n.loop)">
          <summary>验收循环{{ n.loop ? ' · 最多 ' + n.loop.limit + ' 轮' : '' }}</summary>
          <LoopSettings v-model="n" :steps="steps" :index="index" :pair="pair" />
        </details>
      </template>
    </NodeSettingPanel>
    <NodeSettingPanel title="运行条件" v-if="!human" :icon="Clock" :summary="runSummary">
      <details class="wf-fold" :open="Boolean(n.environmentPrompt || n.window || n.systemId || n.writes || n.requires?.length)">
        <summary>启动条件{{ n.window ? ' · ' + n.window : '' }}</summary>
        <div class="wf-stack">
          <label class="wf-check"
            ><input
              type="checkbox"
              :checked="!!n.window"
              @change="n.window = $event.target.checked ? '20:00-08:00' : ''"
            /><Clock class="wf-icon" />限定启动时段</label
          >
          <div v-if="n.window">
            <div class="window">
              <input
                class="wf-input"
                aria-label="开始时间"
                type="time"
                :value="n.window.split('-')[0]"
                @input="setWindow(0, $event.target.value)"
              />
              <span>至</span>
              <input
                class="wf-input"
                aria-label="结束时间"
                type="time"
                :value="n.window.split('-')[1]"
                @input="setWindow(1, $event.target.value)"
              />
            </div>
            <small
              >北京时间{{
                n.window.split('-')[1] < n.window.split('-')[0] ? ' · 跨至次日' : ''
              }}，启动后不会被强制停止。</small
            >
          </div>
          <label class="wf-field"
            >业务系统
            <select class="wf-input" v-model="n.systemId" aria-label="业务系统">
              <option :value="undefined">{{ n.writes ? '发起时选择' : '不指定' }}</option>
              <option
                v-if="n.systemId && !catalog.systems?.some((x) => x.id === n.systemId)"
                :value="n.systemId"
              >
                {{ n.systemId }}（不可用）
              </option>
              <option v-for="item in catalog.systems" :key="item.id" :value="item.id">
                {{ item.name || item.id }}{{ item.name && item.name !== item.id ? ' · ' + item.id : '' }}
              </option>
            </select>
          </label>
          <label class="wf-check"
            ><input type="checkbox" v-model="n.writes" />写入业务系统，同一工作区排队执行</label
          >
          <small v-if="n.writes && !n.systemId">发起时为此节点指定写入系统。</small>
          <label v-if="model && catalog.nodeSkills" class="wf-field">环境检查提示词
            <textarea class="wf-input" rows="3" maxlength="4000" v-model="n.environmentPrompt" placeholder="例如，先确认本机 JDK 为 17，且测试服务可访问。"/>
            <small>模型先核实并说明依据，无法确认时要求暂停。下方勾选项由 BH 强制检查。</small>
          </label>
          <div v-if="catalog.checks?.length || unavailable.length" class="wf-stack">
            <h4>必备环境</h4>
            <label class="wf-check" v-for="item in catalog.checks" :key="item.id">
              <input
                type="checkbox"
                :checked="n.requires?.includes(item.id)"
                @change="check(item.id, $event.target.checked)"
              />{{ item.name || item.id }}
            </label>
            <label class="wf-check" v-for="id in unavailable" :key="id">
              <input type="checkbox" checked @change="check(id, false)" />{{ id }}（当前不可用）
            </label>
          </div>
        </div>
      </details>
    </NodeSettingPanel>
    <FlowDialog v-if="packChange" title="切换研发 Pack" @keydown.esc.stop @close="packChange=null">
      <p>「{{packChange.name}}」不支持详细设计阶段，切换会清除：{{packChange.lost.join('、')}}。</p>
      <p>此操作只修改草稿，不会保存模板或执行节点。</p>
      <template #footer>
        <button type="button" class="wf-btn" autofocus @click="packChange=null">取消</button>
        <button type="button" class="wf-btn primary" @click="confirmPack">确认切换</button>
      </template>
    </FlowDialog>
  </section>
</template>
<style scoped>
.node-settings > .heading {
  position: sticky;
  top: -15px;
  background: var(--bh-surface);
  padding: 8px 0;
  z-index: 2;
  flex-wrap: nowrap;
  border-bottom: 1px solid var(--bh-line);
}
.node-settings > .heading h2 {font-size:15px;white-space:nowrap}
.node-settings.wf-stack {gap:10px}
.stage-gate.wf-stack {gap:4px}

.node-settings .wf-note small {
  display: block;
  margin-top: 3px;
}
.node-settings .wf-note.wf-stack {
  gap: 6px;
}
.window {
  display: grid;
  align-items: center;
  gap: 7px;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
}
.window input {
  padding: 7px 4px;
}
</style>
