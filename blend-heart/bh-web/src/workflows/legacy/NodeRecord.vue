<script setup>
import { computed, onMounted, ref } from 'vue'
import { getSuperAgentNodeSession } from '../../api.js'

const props = defineProps({ state: Object, node: Object, session: Boolean })
defineEmits(['close'])
const entries = ref([])
const loading = ref(false)
const error = ref(false)
const files = computed(() => props.state.outputs?.byNode?.[props.node.id] || [])
const job = computed(() => props.state.jobIds?.[props.node.id])
const criteria = computed(() => [props.node.acceptance].flat().filter(Boolean))

async function load() {
  loading.value = true
  error.value = false
  try {
    const response = await getSuperAgentNodeSession(props.state.id, props.node.id)
    entries.value = response.entries || []
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (props.session) load()
})
</script>

<template>
  <el-drawer
    :model-value="true"
    :title="(session ? '会话' : '节点详情') + ' · ' + node.name"
    size="min(460px, 100%)"
    @closed="$emit('close')"
  >
    <div class="wf wf-stack record">
      <template v-if="session">
        <p v-if="loading" role="status">正在读取会话…</p>
        <p v-else-if="error" class="wf-note bad" role="alert">
          会话暂时无法读取。<button type="button" class="wf-btn small" @click="load">重试读取</button>
        </p>
        <section v-else-if="entries.length" class="wf-stack">
          <h3>会话记录</h3>
          <article v-for="(entry, i) in entries" :key="i">
            <small
              >{{ entry.role === 'user' ? '我' : '节点' }}
              <template v-if="entry.at"> · {{ new Date(entry.at).toLocaleString() }}</template>
            </small>
            <p>{{ entry.text }}</p>
          </article>
        </section>
        <el-empty v-else-if="!node.chat?.length" description="暂无会话记录" :image-size="80" />
        <section v-if="node.chat?.length" class="wf-stack">
          <h3>最近的节点指令</h3>
          <article v-for="(item, i) in node.chat" :key="i">
            <small>第 {{ item.at }} 分钟</small>
            <p>{{ item.message }}</p>
            <p v-if="item.reply">{{ item.reply }}</p>
          </article>
        </section>
      </template>
      <template v-else>
        <small
          >{{ node.id }} · 第 {{ node.attempt || 0 }} 次尝试 · 配置 v{{ node.configRev || 1 }}</small
        >
        <section v-if="node.prompt">
          <h3>执行说明</h3>
          <p>{{ node.prompt }}</p>
        </section>
        <section v-if="criteria.length">
          <h3>验收条件</h3>
          <ul>
            <li v-for="(item, index) in criteria" :key="index">{{ item }}</li>
          </ul>
        </section>
        <section v-if="node.skippedReason">
          <h3>跳过原因</h3>
          <p>{{ node.skippedReason }}</p>
        </section>
        <section>
          <h3>产物与证据</h3>
          <p v-for="f in files" :key="f.path">
            <code>{{ f.path }}</code>
          </p>
          <p v-if="!files.length">暂无产物记录</p>
          <router-link v-if="job" :to="{ path: '/batch/runs', query: { jobId: job } }"
            >查看关联任务的执行历史</router-link
          >
        </section>
        <section v-if="node.audit?.length">
          <h3>最近的变更</h3>
          <article v-for="(item, i) in node.audit" :key="i">
            <small>第 {{ item.at }} 分钟 · {{ item.action }}</small>
            <p>{{ item.detail }}</p>
          </article>
        </section>
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.record p {
  white-space: pre-wrap;
  margin-block: 6px;
}
.record ul {
  padding-left: 20px;
}
.record article {
  background: var(--bh-surface-raised);
  padding: 10px 12px;
  border-radius: var(--bh-radius);
}
</style>
