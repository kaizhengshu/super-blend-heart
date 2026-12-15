<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getRequirement } from "../api";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const loadError = ref("");
const payload = ref(null);
const docDialog = ref({ visible: false, title: "", updatedAt: "", content: "" });

const teamId = computed(() => String(route.params.team || ""));
const requirementId = computed(() => String(route.params.id || ""));
const requirement = computed(() => payload.value?.requirement || null);
const tasks = computed(() => requirement.value?.tasks || []);
const flow = computed(() => requirement.value?.flow || {});
const backQuery = computed(() => ({
  scope: route.query.scope === "mine" ? "mine" : "team",
  team: teamId.value || "CTT449",
}));

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    payload.value = await getRequirement(teamId.value, requirementId.value);
  } catch (error) {
    payload.value = null;
    loadError.value = error?.message || "无法加载需求详情";
  } finally {
    loading.value = false;
  }
}

function backToList() {
  router.push({ path: "/requirements", query: backQuery.value });
}

function openDoc(doc) {
  if (!doc) return;
  docDialog.value = {
    visible: true,
    title: doc.title || "文档",
    updatedAt: doc.updatedAt || "",
    content: doc.content || "",
  };
}

onMounted(load);
</script>

<template>
  <div class="req-detail-page">
    <button type="button" class="req-back" @click="backToList">
      <span aria-hidden="true">←</span>
      返回需求列表
    </button>

    <el-alert
      v-if="loadError"
      class="req-error"
      type="error"
      :closable="false"
      show-icon
      title="需求加载失败"
      :description="loadError"
    />

    <div v-loading="loading" class="req-detail-body">
      <template v-if="requirement">
        <header class="req-detail-head">
          <h1>{{ requirement.title }}</h1>
          <p class="req-detail-meta">
            <span>需求 {{ requirement.id }}</span>
            <span class="req-meta-dot" aria-hidden="true">·</span>
            <span>状态 {{ requirement.status }}</span>
            <span class="req-meta-dot" aria-hidden="true">·</span>
            <span>版本 {{ requirement.version }}</span>
            <span class="req-meta-dot" aria-hidden="true">·</span>
            <button
              v-if="requirement.requirementDoc"
              type="button"
              class="req-doc-link"
              @click="openDoc(requirement.requirementDoc)"
            >
              需求文档
            </button>
          </p>
        </header>

        <section class="req-panel">
          <h2>需求级流程</h2>
          <div class="req-flow-row">
            <span class="req-flow-name">需求 {{ requirement.id }} · {{ flow.name }}</span>
            <code class="req-flow-id">{{ flow.flowId }}</code>
            <span class="req-flow-status"><i aria-hidden="true"></i>{{ flow.status }}</span>
            <span class="req-flow-node">当前节点：{{ flow.currentNode }}</span>
          </div>
        </section>

        <section class="req-panel">
          <h2>任务清单 ({{ tasks.length }})</h2>
          <div class="req-task-scroll">
            <table class="req-table req-task-table">
              <colgroup>
                <col style="width: 100px" />
                <col />
                <col style="width: 76px" />
                <col style="width: 82px" />
                <col style="width: 196px" />
                <col style="width: 88px" />
                <col style="width: 210px" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">编号</th>
                  <th scope="col">标题</th>
                  <th scope="col">A2 状态</th>
                  <th scope="col">处理人</th>
                  <th scope="col">研发系统</th>
                  <th scope="col">详设文档</th>
                  <th scope="col">所属流程</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="task in tasks" :key="task.id">
                  <td class="req-task-id">{{ task.id }}</td>
                  <td class="req-task-title" :title="task.title">{{ task.title }}</td>
                  <td>{{ task.a2Status }}</td>
                  <td>{{ task.owner }}</td>
                  <td>
                    <div class="req-system-name">{{ task.system }}</div>
                    <div class="req-service-name">{{ task.service }}</div>
                  </td>
                  <td>
                    <button
                      v-if="task.designDoc"
                      type="button"
                      class="req-doc-link"
                      @click="openDoc(task.designDoc)"
                    >
                      详设文档
                    </button>
                    <span v-else class="req-dash">—</span>
                  </td>
                  <td class="req-process-name" :title="task.processName">{{ task.processName }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>

      <el-empty v-else-if="!loading && !loadError" description="未找到该需求" />
    </div>

    <el-dialog v-model="docDialog.visible" :title="docDialog.title" width="min(760px, 92vw)" append-to-body>
      <div class="req-doc-meta">
        <span v-if="docDialog.updatedAt">更新于 {{ docDialog.updatedAt }}</span>
        <span v-if="docDialog.updatedAt" aria-hidden="true">·</span>
        <span>固定假数据</span>
        <span aria-hidden="true">·</span>
        <span>只读</span>
      </div>
      <pre class="req-doc-content">{{ docDialog.content }}</pre>
      <template #footer>
        <el-button @click="docDialog.visible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.req-detail-page {
  min-width: 0;
}

.req-back {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 16px;
  padding: 0;
  border: 0;
  color: var(--bh-ink-soft);
  background: transparent;
  font-size: 13px;
  cursor: pointer;
  transition: color 150ms ease;
}

.req-back:hover {
  color: var(--bh-cyan-deep);
}

.req-back:focus-visible,
.req-doc-link:focus-visible {
  outline: 2px solid rgba(14, 138, 150, 0.42);
  outline-offset: 3px;
  border-radius: 4px;
}

.req-error {
  margin-bottom: 14px;
}

.req-detail-body {
  min-height: 240px;
}

.req-detail-head {
  margin-bottom: 18px;
}

.req-detail-head h1 {
  margin: 0 0 10px;
  color: var(--bh-ink);
  font-size: 25px;
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1.35;
}

.req-detail-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin: 0;
  color: var(--bh-ink-soft);
  font-size: 13px;
  line-height: 1.6;
}

.req-meta-dot {
  opacity: 0.55;
}

.req-doc-link {
  padding: 0;
  border: 0;
  color: var(--bh-cyan-deep);
  background: transparent;
  font-size: inherit;
  font-weight: 650;
  cursor: pointer;
}

.req-doc-link:hover {
  text-decoration: underline;
}

.req-panel {
  margin-bottom: 18px;
  padding: 18px 20px 20px;
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  box-shadow: var(--bh-shadow-soft);
}

.req-panel h2 {
  margin: 0 0 14px;
  color: var(--bh-ink);
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.req-flow-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px 12px;
  padding: 12px 14px;
  border: 1px solid var(--bh-line);
  border-radius: 10px;
  background: var(--bh-surface-raised);
}

.req-flow-name {
  color: var(--bh-ink);
  font-size: 13px;
  font-weight: 650;
}

.req-flow-id {
  padding: 2px 8px;
  border: 1px solid var(--bh-line);
  border-radius: 6px;
  color: var(--bh-ink-soft);
  background: var(--bh-surface);
  font-family: var(--bh-font-mono);
  font-size: 11px;
}

.req-flow-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  color: var(--bh-success);
  background: rgba(25, 115, 74, 0.1);
  font-size: 12px;
  font-weight: 650;
}

.req-flow-status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.req-flow-node {
  color: var(--bh-ink-soft);
  font-size: 12px;
}

.req-task-scroll {
  overflow-x: auto;
  border: 1px solid var(--bh-line);
  border-radius: 10px;
  scrollbar-color: rgba(14, 138, 150, 0.42) transparent;
  scrollbar-width: thin;
}

.req-table {
  width: 100%;
  min-width: 1040px;
  border-collapse: collapse;
  table-layout: fixed;
}

.req-table th,
.req-table td {
  padding: 11px 14px;
  border-bottom: 1px solid rgba(28, 36, 52, 0.06);
  text-align: left;
  vertical-align: middle;
}

.req-table thead th {
  color: var(--bh-ink-soft);
  background: var(--bh-surface-raised);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
}

.req-table tbody tr:last-child td {
  border-bottom: 0;
}

.req-table tbody td {
  color: var(--bh-ink);
  font-size: 13px;
}

.req-task-id {
  color: var(--bh-cyan-deep) !important;
  font-family: var(--bh-font-mono);
  font-size: 12.5px !important;
  font-weight: 600;
  white-space: nowrap;
}

.req-task-title,
.req-process-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.req-system-name {
  color: var(--bh-ink);
  font-size: 12.5px;
}

.req-service-name {
  margin-top: 2px;
  color: var(--bh-ink-soft);
  font-family: var(--bh-font-mono);
  font-size: 10.5px;
  line-height: 1.4;
}

.req-dash {
  color: var(--bh-ink-soft);
}

.req-table td:nth-child(3),
.req-table td:nth-child(4) {
  white-space: nowrap;
}

.req-doc-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
  color: var(--bh-ink-soft);
  font-size: 12px;
}

.req-doc-content {
  max-height: 58vh;
  margin: 0;
  padding: 16px;
  overflow: auto;
  border: 1px solid var(--bh-line);
  border-radius: 10px;
  color: var(--bh-ink);
  background: var(--bh-paper);
  font-family: var(--bh-font);
  font-size: 13px;
  line-height: 1.75;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 900px) {
  .req-detail-head h1 {
    font-size: 22px;
  }

  .req-panel {
    padding: 16px 14px;
  }
}
</style>
