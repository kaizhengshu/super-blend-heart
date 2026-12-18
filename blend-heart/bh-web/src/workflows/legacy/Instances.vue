<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { listSuperAgentMissions, tickSuperAgentMission, deleteSuperAgentMission } from '../../api'
import LoadNotice from '../shared/LoadNotice.vue'
import { isTerminal, missionLabels, missionTags, useCompactTable } from './presentation.js'

const router = useRouter()
const loading = ref(true)
const missions = ref([])
const ticking = ref('')
const cleaning = ref(false)

const canManage = ref(false)
const compact = useCompactTable()
const error = ref(null)
const terminalCount = computed(() => missions.value.filter(isTerminal).length)

async function load() {
  loading.value = true
  error.value = null
  canManage.value = false
  try {
    const r = await listSuperAgentMissions()
    missions.value = r.missions || []
    canManage.value = r.canManage === true
  } catch (e) {
    error.value = e
  } finally {
    loading.value = false
  }
}

async function tick(row) {
  if (!canManage.value || ticking.value) return
  ticking.value = row.id
  try {
    const r = await tickSuperAgentMission(row.id)
    if (!r.ok) {
      ElMessage.error(r.error || '推进失败')
      return
    }
    ElMessage.success('已推进 · ' + (missionLabels[r.status] || r.status))
    await load()
  } catch (e) {
    ElMessage.error(e.message || '推进失败')
  } finally {
    ticking.value = ''
  }
}

async function remove(row) {
  if (!canManage.value) return
  try {
    await ElMessageBox.confirm(
      `删除「${row.title}」及其旧版实例记录？关联任务将尝试停用，任务记录保留。`,
      '删除旧版实例',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    const r = await deleteSuperAgentMission(row.id)
    if (!r.ok) {
      ElMessage.error('删除失败')
      return
    }
    ElMessage.success('已删除旧版实例')
    load()
  } catch (e) {
    ElMessage.error(e.message || '删除失败')
  }
}

async function cleanTerminal() {
  if (!canManage.value || cleaning.value) return
  if (!terminalCount.value) {
    ElMessage.info('没有可清理的已结束实例')
    return
  }
  try {
    await ElMessageBox.confirm(
      `删除 ${terminalCount.value} 个已完成、失败或已取消的旧版实例及其记录？`,
      '批量清理',
      { type: 'warning' },
    )
  } catch {
    return
  }
  cleaning.value = true
  let n = 0
  for (const m of missions.value) {
    if (!isTerminal(m)) continue
    try {
      if ((await deleteSuperAgentMission(m.id)).ok) n++
    } catch {
      /* 继续 */
    }
  }
  cleaning.value = false
  if (n === terminalCount.value) ElMessage.success(`已清理 ${n} 个旧版实例`)
  else ElMessage.warning(`已清理 ${n} 个，另有 ${terminalCount.value - n} 个未清理，请刷新核对。`)
  load()
}

onMounted(load)
</script>

<template>
  <div class="wf-stack">
    <div class="wf-head">
      <div>
        <h2>旧版实例</h2>
        <p v-if="!loading && !error">
          {{
            canManage
              ? '可管理旧版实例，新的流程请从模板发起。'
              : '仅供查阅，可在详情中查看节点、会话与产物记录。'
          }}
        </p>
      </div>
      <div class="wf-row">
        <el-button plain :disabled="loading || cleaning" @click="load">刷新</el-button>
        <el-button
          v-if="canManage"
          plain
          :disabled="!terminalCount"
          :loading="cleaning"
          @click="cleanTerminal"
          >清理已结束（{{ terminalCount }}）</el-button
        >
      </div>
    </div>
    <LoadNotice v-if="error" :error="error" :compact="!!missions.length" disabled-on404 @retry="load" />
    <el-table v-if="!error || missions.length" :data="missions" v-loading="loading" stripe>
      <el-table-column
        prop="title"
        label="旧版流程"
        :min-width="compact ? 150 : 230"
        :show-overflow-tooltip="!compact"
      >
        <template #default="{ row }">
          <router-link
            :to="`/flows/instances/${encodeURIComponent(row.id)}`"
            style="color: inherit; text-decoration: none"
          >
            <b>{{ row.title }}</b>
          </router-link>
          <div class="muted" style="font-size: 11px; font-family: monospace">{{ row.id }}</div>
          <div v-if="compact" class="wf-row">
            <el-tag :type="missionTags[row.status] || 'warning'" size="small">{{
              missionLabels[row.status] || row.status
            }}</el-tag>
            <small>{{ row.nodesDone }} / {{ row.nodesTotal }} 个节点</small>
          </div>
        </template>
      </el-table-column>
      <el-table-column v-if="!compact" label="状态" width="100">
        <template #default="{ row }">
          <el-tag :type="missionTags[row.status] || 'warning'" size="small">{{
            missionLabels[row.status] || row.status
          }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="!compact" label="进度" width="170">
        <template #default="{ row }">
          <el-progress
            :percentage="row.nodesTotal ? Math.round((row.nodesDone / row.nodesTotal) * 100) : 0"
            :stroke-width="10"
            :format="() => `${row.nodesDone}/${row.nodesTotal}`"
          />
        </template>
      </el-table-column>
      <el-table-column v-if="!compact" label="Token" width="80">
        <template #default="{ row }">{{ row.tokens }}k</template>
      </el-table-column>
      <el-table-column v-if="!compact" label="时钟（分）" width="104">
        <template #default="{ row }">{{ row.clockMin }}</template>
      </el-table-column>
      <el-table-column
        :label="canManage ? '操作' : '查看'"
        :width="canManage && !compact ? 212 : 82"
        fixed="right"
      >
        <template #default="{ row }">
          <div class="wf-row controls">
            <el-button
              v-if="canManage"
              size="small"
              plain
              :loading="ticking === row.id"
              :disabled="cleaning"
              @click="tick(row)"
              >推进</el-button
            >
            <el-button
              size="small"
              type="primary"
              @click="router.push('/flows/instances/' + encodeURIComponent(row.id))"
              >详情</el-button
            >
            <el-button
              v-if="canManage"
              size="small"
              type="danger"
              plain
              :disabled="cleaning"
              @click="remove(row)"
              >删除</el-button
            >
          </div>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无旧版实例" :image-size="80" />
      </template>
    </el-table>
  </div>
</template>
<style scoped>
.controls .el-button {
  margin-left: 0;
}
</style>
