<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  getSuperAgentMission,
  tickSuperAgentMission,
  superAgentNodeOp,
  deleteSuperAgentMission,
} from '../../api'
import { missionLabels, missionTags, useCompactTable } from './presentation.js'
import NodeRecord from './NodeRecord.vue'

const route = useRoute()
const router = useRouter()
const missionId = computed(() => String(route.params.id || ''))
const loading = ref(true)
const ticking = ref(false)
const state = ref(null)
const cmdInput = ref({})
const changeDialog = ref(false)
const changeForm = ref({ nodeId: '', prompt: '', acceptance: '' })
const changing = ref(false)
const record = ref(null)
const canManage = ref(false)
const compact = useCompactTable()
const failed = ref(false)

const STATUS_LABEL = {
  queued: '排队',
  pending: '排队',
  scheduled: '到点等待',
  waiting_window: '等时间窗',
  running: '执行中',
  working: '执行中',
  done: '完成',
  awaiting: '等审批',
  failed: '失败',
  skipped_manual: '人工跳过',
  skipped_stuck: '卡点跳过',
  held: '已停止',
  cancelled: '已取消',
}
const STATUS_TAG = {
  done: 'success',
  running: 'primary',
  working: 'primary',
  awaiting: 'warning',
  failed: 'danger',
  skipped_manual: 'info',
  skipped_stuck: 'info',
  waiting_window: 'info',
  held: 'warning',
}

const doneCount = computed(() =>
  state.value
    ? state.value.nodes.filter((n) => ['done', 'skipped_manual', 'skipped_stuck'].includes(n.status))
        .length
    : 0,
)
const recentEvents = computed(() => [...(state.value?.events || [])].reverse())
function nodeName(id) {
  return state.value.nodes.find((n) => n.id === id)?.name || id
}
function isApproval(att) {
  return att.kind === 'approval' || att.kind === 'gate'
}

async function load() {
  loading.value = true
  failed.value = false
  canManage.value = false
  try {
    const r = await getSuperAgentMission(missionId.value)
    state.value = r.state || null
    canManage.value = r.canManage === true
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

async function tick() {
  if (!canManage.value || ticking.value) return
  ticking.value = true
  try {
    const r = await tickSuperAgentMission(missionId.value)
    if (!r.ok) {
      ElMessage.error(r.error || '推进失败')
      return
    }
    ElMessage.success('已推进 · ' + (missionLabels[r.status] || r.status))
    await load()
  } catch (e) {
    ElMessage.error(e.message || '推进失败')
  } finally {
    ticking.value = false
  }
}

async function sendCommand(nodeId, text) {
  if (!canManage.value) return
  const t = (text || '').trim()
  if (!t) return
  try {
    const r = await superAgentNodeOp(missionId.value, nodeId, 'command', { text: t, by: 'web' })
    if (!r.ok) {
      ElMessage.warning((r.error && (r.error.message || r.error)) || '命令未执行')
      return
    }
    if (r.result && r.result.reply) ElMessage.success(r.result.reply)
    else if (r.result && r.result.queued)
      ElMessage.success('已并入【人工指令】（队列 ' + r.result.queued + ' 条）')
    else ElMessage.success('已执行')
    cmdInput.value[nodeId] = ''
    load()
  } catch (e) {
    ElMessage.error(e.message || '命令发送失败')
  }
}

async function recover(nodeId, action) {
  if (!canManage.value) return
  try {
    const r = await superAgentNodeOp(missionId.value, nodeId, 'recover', {
      action,
      reason: '页面恢复操作',
    })
    if (!r.ok) {
      ElMessage.warning((r.error && (r.error.message || r.error)) || '恢复未执行')
      return
    }
    ElMessage.success('已处理该节点')
    load()
  } catch (e) {
    ElMessage.error(e.message || '恢复失败')
  }
}

async function approve(nodeId, decision) {
  if (!canManage.value) return
  try {
    await superAgentNodeOp(missionId.value, nodeId, decision === '通过' ? 'approve' : 'reject', {
      decision,
      note: '页面审批',
    })
    ElMessage.success('已' + decision)
    load()
  } catch (e) {
    ElMessage.error(e.message || '审批失败')
  }
}

function openChange(row) {
  if (!canManage.value) return
  changeForm.value = {
    nodeId: row.id,
    prompt: row.prompt || '',
    acceptance: [row.acceptance].flat().filter(Boolean).join('，'),
  }
  changeDialog.value = true
}
async function submitChange() {
  if (!canManage.value || changing.value) return
  changing.value = true
  try {
    const patch = {
      prompt: changeForm.value.prompt,
      acceptance: changeForm.value.acceptance
        .split(/[，,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    }
    const r = await superAgentNodeOp(missionId.value, changeForm.value.nodeId, 'change', {
      patch,
      reason: '页面变更',
    })
    if (!r.ok) {
      ElMessage.warning((r.error && (r.error.message || r.error)) || '变更未执行')
      return
    }
    ElMessage.success(r.result && r.result.needsRewind ? '已变更，回退重跑后对新产物生效' : '已记录变更')
    changeDialog.value = false
    load()
  } catch (e) {
    ElMessage.error(e.message || '变更失败')
  } finally {
    changing.value = false
  }
}

async function removeMission() {
  if (!canManage.value) return
  try {
    await ElMessageBox.confirm(
      `删除「${state.value.id}」及其旧版实例记录？关联任务将尝试停用，任务记录保留。`,
      '删除旧版实例',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    await deleteSuperAgentMission(missionId.value)
    ElMessage.success('已删除')
    router.push('/flows/instances?tab=legacy')
  } catch (e) {
    ElMessage.error(e.message || '删除失败')
  }
}

onMounted(load)
</script>

<template>
  <div class="wf wf-page legacy-detail" v-loading="loading">
    <div class="wf-note bad" role="alert" v-if="failed">
      旧版实例暂时无法读取，请确认记录仍在并重试。
    </div>
    <template v-if="state">
      <div class="wf-head">
        <div>
          <h1>旧版实例 · {{ state.id }}</h1>
          <p>
            <template v-if="!canManage">只读 · </template>
            进度 {{ doneCount }}/{{ state.nodes.length }} · 时钟 {{ state.clockMin }} 分钟 · Token
            {{ state.tokens }}k
          </p>
        </div>
        <div class="wf-row">
          <el-tag :type="missionTags[state.status] || 'warning'">{{
            missionLabels[state.status] || state.status
          }}</el-tag>
          <el-button v-if="canManage" plain :loading="ticking" @click="tick">手动推进</el-button>
          <el-button plain :disabled="loading" @click="load">刷新</el-button>
          <el-button plain @click="router.push('/flows/instances?tab=legacy')">返回列表</el-button>
          <el-button v-if="canManage" type="danger" plain @click="removeMission">删除</el-button>
        </div>
      </div>

      <div
        class="wf-note warn wf-row between"
        v-for="att in state.attentions || []"
        :key="att.nodeId + att.kind"
      >
        <div>
          <b
            >{{ nodeName(att.nodeId) }} ·
            {{ att.question || (isApproval(att) ? '等待确认' : '等待处理') }}</b
          >
          <p v-if="att.impact">{{ att.impact }}</p>
        </div>
        <div class="wf-row" v-if="canManage">
          <template v-if="isApproval(att)">
            <el-button size="small" type="primary" @click="approve(att.nodeId, '通过')">通过</el-button>
            <el-button size="small" type="danger" plain @click="approve(att.nodeId, '驳回')"
              >驳回</el-button
            >
          </template>
          <template v-else>
            <el-button size="small" @click="recover(att.nodeId, 'nudge')">催办</el-button>
            <el-button size="small" @click="recover(att.nodeId, 'skip')">跳过</el-button>
          </template>
        </div>
      </div>

      <el-card shadow="never" header="节点记录">
        <el-table :data="state.nodes" size="small">
          <el-table-column
            :label="canManage ? '节点与管理' : '节点'"
            :min-width="canManage && !compact ? 276 : 150"
          >
            <template #default="{ row }">
              <b>{{ row.name }}</b>
              <div class="muted" style="font-size: 11px; font-family: monospace">
                {{ row.id }} · {{ row.pack || row.kind }}
              </div>
              <template v-if="compact">
                <div class="wf-row">
                  <el-tag :type="STATUS_TAG[row.status] || 'info'" size="small">{{
                    STATUS_LABEL[row.status] || row.status
                  }}</el-tag>
                  <small>{{ row.progress || 0 }}% · 第 {{ row.attempt }} 次</small>
                </div>
                <small>{{ row.window }}</small>
              </template>
              <div v-if="canManage" class="node-actions">
                <div class="wf-row">
                  <el-input
                    v-model="cmdInput[row.id]"
                    size="small"
                    placeholder="补充指令或输入操作"
                    :aria-label="row.name + '的指令'"
                    @keyup.enter="sendCommand(row.id, cmdInput[row.id])"
                  />
                  <el-button size="small" type="primary" @click="sendCommand(row.id, cmdInput[row.id])"
                    >发送</el-button
                  >
                  <el-button size="small" @click="sendCommand(row.id, '状态')">状态</el-button>
                </div>
                <div class="wf-row">
                  <el-button size="small" @click="recover(row.id, 'retry')">重试</el-button>
                  <el-button size="small" @click="recover(row.id, 'skip')">跳过</el-button>
                  <el-button size="small" @click="recover(row.id, 'rewind')">回退</el-button>
                  <el-button size="small" type="warning" plain @click="openChange(row)">变更</el-button>
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column v-if="!compact" label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="STATUS_TAG[row.status] || 'info'" size="small">{{
                STATUS_LABEL[row.status] || row.status
              }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="!compact" label="进度" width="130">
            <template #default="{ row }">
              <el-progress :percentage="row.progress || 0" :stroke-width="8" :show-text="false" />
            </template>
          </el-table-column>
          <el-table-column v-if="!compact" label="尝试次数" width="80">
            <template #default="{ row }">{{ row.attempt }}</template>
          </el-table-column>
          <el-table-column
            v-if="!compact"
            prop="window"
            label="时间窗"
            min-width="140"
            show-overflow-tooltip
          />
          <el-table-column label="查看" :width="compact ? 76 : 136" fixed="right">
            <template #default="{ row }">
              <div class="wf-row">
                <el-button size="small" plain @click="record = { node: row, session: false }"
                  >详情</el-button
                >
                <el-button size="small" plain @click="record = { node: row, session: true }"
                  >会话</el-button
                >
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-card>

      <el-row :gutter="12">
        <el-col :xs="24" :sm="12" :lg="10">
          <el-card shadow="never" header="最近事件">
            <el-timeline v-if="recentEvents.length" class="events">
              <el-timeline-item
                v-for="e in recentEvents"
                :key="e.i"
                :timestamp="'第 ' + e.clock + ' 分钟' + (e.nodeId ? ' · ' + nodeName(e.nodeId) : '')"
                size="small"
              >
                {{ e.msg }}
              </el-timeline-item>
            </el-timeline>
            <small v-else>暂无事件</small>
          </el-card>
        </el-col>
        <el-col :xs="24" :sm="12" :lg="6">
          <el-card shadow="never" header="节点间共享信息">
            <small v-if="!Object.keys(state.memory || {}).length">暂无共享信息</small>
            <template v-for="(v, k) in state.memory || {}" :key="k">
              <div style="font-size: 12px; padding: 4px 0">
                <el-tag size="small" type="info">{{ k }}</el-tag>
                <span> {{ v ?? '—' }}</span>
              </div>
            </template>
          </el-card>
        </el-col>
        <el-col :xs="24" :sm="24" :lg="8">
          <el-card shadow="never" header="产物与证据">
            <template v-for="f in (state.outputs && state.outputs.files) || []" :key="f.nodeId + f.path">
              <div style="font-size: 12px; padding: 2px 0">
                <strong>{{ nodeName(f.nodeId) }}</strong>
                <p>
                  <code>{{ f.path }}</code>
                </p>
              </div>
            </template>
            <template v-for="(u, i) in (state.outputs && state.outputs.external) || []" :key="'u' + i">
              <div style="font-size: 12px; padding: 2px 0">
                <router-link :to="u"
                  >执行历史 · {{ nodeName(Object.keys(state.jobIds || {})[i]) || i + 1 }}</router-link
                >
              </div>
            </template>
            <p v-if="state.final?.summary">{{ state.final.summary }}</p>
            <small v-if="!state.outputs?.files?.length && !state.outputs?.external?.length"
              >暂无产物记录</small
            >
          </el-card>
        </el-col>
      </el-row>

      <el-dialog v-if="canManage" v-model="changeDialog" title="修改节点" width="min(560px, 94%)">
        <p>变更会写入记录。修改执行内容后，需要回退重跑才会更新产物。</p>
        <el-form label-width="90px">
          <el-form-item label="节点"
            ><el-tag>{{ changeForm.nodeId }}</el-tag></el-form-item
          >
          <el-form-item label="执行说明"
            ><el-input v-model="changeForm.prompt" type="textarea" :rows="3"
          /></el-form-item>
          <el-form-item label="验收口径"
            ><el-input v-model="changeForm.acceptance" type="textarea" :rows="3" placeholder="逗号分隔"
          /></el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="changeDialog = false">取消</el-button>
          <el-button type="primary" :loading="changing" @click="submitChange">保存变更</el-button>
        </template>
      </el-dialog>

      <NodeRecord
        v-if="record"
        :state="state"
        :node="record.node"
        :session="record.session"
        @close="record = null"
      />
    </template>
    <div class="wf-row" v-else-if="!loading">
      <el-button plain @click="load">重新读取</el-button>
      <el-button plain @click="router.push('/flows/instances?tab=legacy')">返回列表</el-button>
    </div>
  </div>
</template>
<style scoped>
.legacy-detail .el-row {
  row-gap: 12px;
}
.legacy-detail .el-card {
  min-width: 0;
}
.legacy-detail .events {
  padding: 4px 8px 0;
  max-height: 420px;
  overflow: auto;
}
.legacy-detail .wf-row .el-button {
  margin-left: 0;
}
.legacy-detail .node-actions .wf-row {
  gap: 6px;
  margin-top: 5px;
}
.legacy-detail .node-actions .el-input {
  flex: 1 1 95px;
  min-width: 0;
}
</style>
