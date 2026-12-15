<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getRequirements } from "../api";

const AUTO_SYNC_KEY = "bh.requirements.autoSync";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const loadError = ref("");
const payload = ref(null);
const autoSync = ref(true);

const teamId = computed(() => String(route.query.team || "CTT449"));
const scope = computed(() => (route.query.scope === "mine" ? "mine" : "team"));
const team = computed(() => payload.value?.team || { id: teamId.value, name: "商城研发团队" });
const groups = computed(() => payload.value?.groups || []);
const total = computed(() => payload.value?.total || 0);

function readAutoSync() {
  try {
    return localStorage.getItem(AUTO_SYNC_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeAutoSync(value) {
  try {
    localStorage.setItem(AUTO_SYNC_KEY, value ? "1" : "0");
  } catch {
    /* 本机禁用存储时仅保留当前会话内的开关状态 */
  }
}

async function load({ manual = false } = {}) {
  loading.value = true;
  loadError.value = "";
  try {
    payload.value = await getRequirements({ scope: scope.value, team: teamId.value });
    if (manual) ElMessage.success("已重新加载固定假数据");
  } catch (error) {
    loadError.value = error?.message || "无法加载需求数据";
    ElMessage.error(`需求数据加载失败：${loadError.value}`);
  } finally {
    loading.value = false;
  }
}

function switchScope(nextScope) {
  if (nextScope === scope.value) return;
  router.replace({
    path: "/requirements",
    query: { scope: nextScope, team: teamId.value },
  });
}

function openRequirement(item) {
  router.push({
    path: `/requirements/${encodeURIComponent(teamId.value)}/${encodeURIComponent(item.id)}`,
    query: { scope: scope.value },
  });
}

function onAutoSyncChange(value) {
  writeAutoSync(value);
  if (value) {
    ElMessage.info("已开启任务自动同步开关；固定假数据不会发起真实同步");
  }
}

function createRequirement() {
  ElMessage.info("当前为固定假数据演示，新建需求不会写入数据");
}

onMounted(() => {
  autoSync.value = readAutoSync();
  load();
});
</script>

<template>
  <div class="req-page">
    <header class="req-page__heading">
      <h1>需求管理</h1>
      <p>
        按版本分组查看已排期的研发需求；列表读取本地数据，「刷新」会同步全量需求及其对应任务，「任务自动同步」开启后，打开任意需求详情页都会先走 A2 同步该需求的任务。
      </p>
    </header>

    <el-alert
      v-if="loadError"
      class="req-error"
      type="error"
      :closable="false"
      show-icon
      title="需求数据加载失败"
      :description="`${loadError}。请确认 bh-console-api 已启动后重试。`"
    />

    <section class="req-toolbar-card">
      <div class="req-toolbar-row">
        <div class="req-team">
          <span class="req-team__label">团队</span>
          <strong>{{ team.name }}（{{ team.id }}）</strong>
          <span class="req-team__badge">默认团队</span>
        </div>

        <div class="req-scope-switch" role="tablist" aria-label="需求范围">
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'mine'"
            :class="{ 'is-active': scope === 'mine' }"
            @click="switchScope('mine')"
          >
            我的
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'team'"
            :class="{ 'is-active': scope === 'team' }"
            @click="switchScope('team')"
          >
            团队
          </button>
        </div>

        <div class="req-toolbar-actions">
          <label class="req-auto-sync" title="固定假数据模式：开关只保存本地偏好，不会连接公司内网">
            <span>任务自动同步</span>
            <el-switch v-model="autoSync" size="small" @change="onAutoSyncChange" />
          </label>
          <el-button :loading="loading" @click="load({ manual: true })">刷新团队</el-button>
          <el-button type="primary" @click="createRequirement">新建需求</el-button>
        </div>
      </div>

      <div class="req-toolbar-meta">
        <span>数据源：{{ payload?.dataSource || "—" }}</span>
        <span class="req-meta-dot" aria-hidden="true">·</span>
        <span>本地最后同步：{{ payload?.lastSyncedAt || "—" }}</span>
        <span class="req-demo-tag">固定假数据</span>
      </div>
    </section>

    <div v-if="!loadError" class="req-status-heading">
      <span>进行中</span>
      <span class="req-status-count">{{ payload ? total : "…" }}</span>
    </div>

    <div v-loading="loading" class="req-groups">
      <div v-if="!loading && !loadError && !groups.length" class="req-empty">
        <el-empty description="当前范围暂无进行中的需求" />
      </div>

      <section v-for="group in groups" :key="group.version" class="req-group">
        <header class="req-group__head">
          <strong>{{ group.version }}</strong>
          <span class="req-group__id">{{ group.versionId }}</span>
          <span class="req-group__release">上线日期：{{ group.releaseDate }}</span>
          <span class="req-group__count">{{ group.total }} 条</span>
        </header>

        <div class="req-table-scroll">
          <table class="req-table">
            <colgroup>
              <col style="width: 102px" />
              <col />
              <col style="width: 78px" />
              <col style="width: 132px" />
              <col style="width: 196px" />
              <col style="width: 92px" />
              <col style="width: 92px" />
              <col style="width: 100px" />
              <col style="width: 70px" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">编号</th>
                <th scope="col">标题</th>
                <th scope="col">状态</th>
                <th scope="col">需求级流程进度</th>
                <th scope="col">版本</th>
                <th scope="col">域产品</th>
                <th scope="col">架构师</th>
                <th scope="col">测试负责人</th>
                <th scope="col">类型</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in group.items"
                :key="item.id"
                class="req-row"
                tabindex="0"
                role="link"
                :aria-label="`查看需求 ${item.id} ${item.title}`"
                @click="openRequirement(item)"
                @keydown.enter.prevent="openRequirement(item)"
                @keydown.space.prevent="openRequirement(item)"
              >
                <td class="req-id">{{ item.id }}</td>
                <td class="req-title" :title="item.title">{{ item.title }}</td>
                <td>{{ item.status }}</td>
                <td>{{ item.flowProgress || "—" }}</td>
                <td class="req-version">{{ item.version }}</td>
                <td>{{ item.domainProduct }}</td>
                <td>{{ item.architect }}</td>
                <td>{{ item.testOwner }}</td>
                <td>{{ item.type }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.req-page {
  min-width: 0;
}

.req-page__heading {
  margin-bottom: 18px;
}

.req-page__heading h1 {
  margin: 0;
  color: var(--bh-ink);
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1.25;
}

.req-page__heading p {
  max-width: 1120px;
  margin: 10px 0 0;
  color: var(--bh-ink-soft);
  font-size: 13px;
  line-height: 1.7;
}

.req-error {
  margin-bottom: 14px;
}

.req-toolbar-card {
  padding: 15px 18px 12px;
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  box-shadow: var(--bh-shadow-soft);
}

.req-toolbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 18px;
}

.req-team {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
}

.req-team__label {
  color: var(--bh-ink-soft);
}

.req-team strong {
  color: var(--bh-ink);
  font-weight: 650;
}

.req-team__badge {
  padding: 2px 8px;
  border: 1px solid var(--bh-line);
  border-radius: 999px;
  color: var(--bh-ink-soft);
  background: var(--bh-paper);
  font-size: 11px;
  line-height: 1.5;
}

.req-scope-switch {
  display: inline-flex;
  align-items: center;
  padding: 3px;
  border: 1px solid var(--bh-line);
  border-radius: 11px;
  background: var(--bh-paper);
}

.req-scope-switch button {
  min-width: 54px;
  padding: 5px 16px;
  border: 0;
  border-radius: 8px;
  color: var(--bh-ink-soft);
  background: transparent;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease;
}

.req-scope-switch button:hover {
  color: var(--bh-cyan-deep);
}

.req-scope-switch button.is-active {
  color: #fff;
  background: var(--bh-cyan-deep);
  box-shadow: 0 4px 10px rgba(14, 138, 150, 0.2);
}

.req-scope-switch button:focus-visible,
.req-row:focus-visible,
.req-back:focus-visible,
.req-doc-link:focus-visible {
  outline: 2px solid rgba(14, 138, 150, 0.42);
  outline-offset: 2px;
}

.req-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}

.req-auto-sync {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-right: 2px;
  color: var(--bh-ink-soft);
  font-size: 12px;
  cursor: pointer;
}

.req-toolbar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--bh-line);
  color: var(--bh-ink-soft);
  font-size: 12px;
}

.req-meta-dot {
  opacity: 0.55;
}

.req-demo-tag {
  margin-left: 2px;
  padding: 1px 7px;
  border: 1px solid rgba(14, 138, 150, 0.18);
  border-radius: 999px;
  color: var(--bh-cyan-deep);
  background: var(--bh-cyan-soft);
  font-size: 11px;
  line-height: 1.5;
}

.req-status-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 22px 0 12px;
  color: var(--bh-ink);
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.req-status-count {
  padding: 1px 7px;
  border: 1px solid var(--bh-line);
  border-radius: 6px;
  color: var(--bh-ink-soft);
  background: var(--bh-surface);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.6;
}

.req-groups {
  min-height: 140px;
}

.req-empty {
  padding: 30px 0;
  border: 1px dashed var(--bh-line);
  border-radius: var(--bh-radius);
  background: rgba(255, 255, 255, 0.58);
}

.req-group {
  margin-bottom: 22px;
  overflow: hidden;
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  box-shadow: var(--bh-shadow-soft);
}

.req-group__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 12px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--bh-line);
}

.req-group__head strong {
  color: var(--bh-ink);
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.req-group__id {
  color: var(--bh-ink-soft);
  font-family: var(--bh-font-mono);
  font-size: 11.5px;
}

.req-group__release {
  color: var(--bh-ink-soft);
  font-size: 12px;
}

.req-group__count {
  color: var(--bh-ink-soft);
  font-size: 12px;
}

.req-table-scroll {
  overflow-x: auto;
  scrollbar-color: rgba(14, 138, 150, 0.42) transparent;
  scrollbar-width: thin;
}

.req-table {
  width: 100%;
  min-width: 1120px;
  border-collapse: collapse;
  table-layout: fixed;
}

.req-table th,
.req-table td {
  padding: 12px 14px;
  border-bottom: 1px solid rgba(28, 36, 52, 0.06);
  text-align: left;
  vertical-align: middle;
}

.req-table thead th {
  color: var(--bh-ink-soft);
  background: var(--bh-surface-raised);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: 0.01em;
  white-space: nowrap;
}

.req-table tbody tr:last-child td {
  border-bottom: 0;
}

.req-row {
  cursor: pointer;
  transition: background-color 150ms ease;
}

.req-row:hover {
  background: var(--bh-cyan-soft);
}

.req-row td {
  color: var(--bh-ink);
  font-size: 13px;
}

.req-id {
  color: var(--bh-cyan-deep) !important;
  font-family: var(--bh-font-mono);
  font-size: 12.5px !important;
  font-weight: 600;
  white-space: nowrap;
}

.req-title {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.req-version {
  color: var(--bh-ink-soft) !important;
  font-family: var(--bh-font-mono);
  font-size: 11.5px !important;
  line-height: 1.45;
  white-space: normal;
  word-break: break-all;
}

.req-table td:not(.req-title):not(.req-version) {
  white-space: nowrap;
}

@media (max-width: 900px) {
  .req-page__heading h1 {
    font-size: 23px;
  }

  .req-toolbar-actions {
    margin-left: 0;
  }
}

@media (max-width: 640px) {
  .req-toolbar-card {
    padding: 13px 14px 11px;
  }

  .req-toolbar-row {
    align-items: flex-start;
    gap: 10px;
  }

  .req-toolbar-actions {
    width: 100%;
  }

  .req-auto-sync {
    margin-right: auto;
  }

  .req-status-heading {
    margin-top: 18px;
  }
}
</style>
