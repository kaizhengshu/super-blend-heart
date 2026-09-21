<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { loadControlClient, parseBehavior } from "../features/control-center/client.js";
import { getCurrentUm } from "../features/control-center/user-context.js";

const tab = ref("logs");
const simulated = ref(true);
const ready = ref(false);
const currentUm = ref("");
const initError = ref("");
let client;
const logs = reactive({ rows: [], total: 0, page: 1, limit: 10, loading: false, error: "", queried: false });
const logQuery = reactive({ um: "", startTime: "", endTime: "" });
let appliedLogQuery = {};
const pool = reactive({ rows: [], total: 0, limit: 200, loading: false, error: "", queried: false, scope: "全局公告", removing: null });
const poolQuery = reactive({ um: "", limit: 200 });
const busyPool = computed(() => pool.loading || pool.removing !== null);
const detail = reactive({ visible: false, title: "", text: "", note: "", meta: "" });
const compose = reactive({ visible: false, saving: false, scope: "all", error: "" });
const form = reactive({ title: "", content: "", messageKind: "notification", priority: undefined, level: "", um: "" });
const kindLabel = (kind) => kind === "executable-prompt" ? "可执行提示词" : "普通通知";
const levelLabel = (level) => ({ info: "信息", warning: "警告", error: "错误" }[level] || level);
const defaultPriority = computed(() => form.messageKind === "executable-prompt" ? 2 : 1);
const defaultLevel = computed(() => form.messageKind === "executable-prompt" ? "警告" : "信息");

async function initialize() {
  initError.value = "";
  ready.value = false;
  try {
    const loaded = await loadControlClient();
    client = loaded.client;
    simulated.value = loaded.simulated;
    currentUm.value = await getCurrentUm();
    logQuery.um = currentUm.value;
    poolQuery.um = currentUm.value;
    ready.value = true;
    await loadLogs(true);
  } catch (error) { initError.value = error.message; }
}
async function loadLogs(newQuery = false) {
  if (!client || logs.loading) return;
  logs.error = "";
  if (newQuery) {
    if (logQuery.startTime && logQuery.endTime && logQuery.startTime > logQuery.endTime) {
      logs.error = "开始时间不能晚于结束时间";
      return;
    }
    appliedLogQuery = { ...logQuery, um: logQuery.um.trim() };
    logs.page = 1;
  }
  logs.loading = true;
  try {
    const data = await client.logs({ ...appliedLogQuery, page: logs.page, limit: logs.limit });
    logs.rows = data.records;
    logs.total = Number(data.total);
    logs.page = data.pageNum;
    logs.limit = data.pageSize;
    logs.queried = true;
  } catch (error) { logs.error = error.message; logs.rows = []; logs.total = 0; }
  finally { logs.loading = false; }
}
function resetLogs() {
  Object.assign(logQuery, { um: "", startTime: "", endTime: "" });
  loadLogs(true);
}
function changePage(page) { logs.page = page; loadLogs(); }
function changeSize(limit) { logs.limit = limit; logs.page = 1; loadLogs(); }
async function loadPool() {
  if (!client || pool.loading) return;
  pool.loading = true;
  pool.error = "";
  const query = { ...poolQuery, um: poolQuery.um.trim() };
  try {
    const data = await client.list(query);
    pool.rows = data.messages;
    pool.total = Number(data.total);
    pool.limit = data.limit;
    pool.scope = query.um ? `${query.um} 可见消息（含全局公告）` : "全局公告";
    pool.queried = true;
  } catch (error) { pool.error = error.message; pool.rows = []; pool.total = 0; }
  finally { pool.loading = false; }
}
function resetPool() { Object.assign(poolQuery, { um: "", limit: 200 }); loadPool(); }
function switchTab() { if (tab.value === "pool" && !pool.queried) loadPool(); }
function showLog(row) {
  const content = parseBehavior(row.behavior);
  Object.assign(detail, { visible: true, title: "推送内容", meta: `${row.um || "未提供 UM"} · ${row.createTime || "未提供时间"}`, text: content.text, note: content.parsed ? "JSON 已格式化展示" : "内容不是有效 JSON，以下为原文" });
}
function showNotice(row) {
  Object.assign(detail, { visible: true, title: row.title || "通知详情", meta: `ID ${row.id} · ${kindLabel(row.messageKind)} · ${row.createTime}`, text: row.content || "（未填写内容）", note: row.messageKind === "executable-prompt" ? "由接收用户在本地消息中心确认后执行。" : "通知正文" });
}
async function copyDetail() {
  try { await navigator.clipboard.writeText(detail.text); ElMessage.success("内容已复制"); }
  catch { ElMessage.warning("复制失败，请选中内容手动复制"); }
}
function openCompose() {
  Object.assign(form, { title: "", content: "", messageKind: "notification", priority: undefined, level: "", um: currentUm.value });
  Object.assign(compose, { visible: true, saving: false, scope: "all", error: "" });
}
async function addNotice() {
  if (compose.saving) return;
  compose.error = "";
  if (compose.scope === "user" && !form.um.trim()) { compose.error = "请填写目标用户 UM，避免误发全局公告"; return; }
  if (form.messageKind === "executable-prompt" && !form.content.trim()) { compose.error = "请填写需要用户确认执行的提示词内容"; return; }
  compose.saving = true;
  try {
    const targetUm = compose.scope === "user" ? form.um.trim() : "";
    const result = await client.add({ ...form, title: form.title.trim(), um: targetUm });
    compose.visible = false;
    ElMessage.success(`消息已添加 · ID ${result.id}${simulated.value ? "（模拟）" : ""}`);
    // 查询切换到新增消息的可见范围，避免定向消息添加成功后“消失”。
    Object.assign(poolQuery, { um: targetUm, limit: 200 });
    await loadPool();
  } catch (error) { compose.error = error.message; }
  finally { compose.saving = false; }
}
async function removeNotice(row) {
  if (busyPool.value) return;
  try {
    await ElMessageBox.confirm(`删除“${row.title || row.id}”后，平台拉取接口将不再返回此消息。用户已收到的本地消息仍会保留。`, "删除平台消息", { confirmButtonText: "确认删除", cancelButtonText: "取消", type: "warning" });
  } catch { return; }
  pool.removing = row.id;
  try {
    const result = await client.remove(row.id);
    if (result.deleted) ElMessage.success("消息已从平台池删除");
    else ElMessage.info("消息不存在或已删除");
    await loadPool();
  } catch (error) { pool.error = error.message; }
  finally { pool.removing = null; }
}
onMounted(initialize);
</script>

<template>
  <section class="control-center">
    <div class="control-heading">
      <div><p class="control-eyebrow">BLEND-HEART · 管理</p><h1>BH 控制中心</h1><p class="muted">查看底座推送记录，管理平台通知。</p></div>
    </div>
    <el-alert v-if="initError" :title="initError" type="error" :closable="false" show-icon><el-button link @click="initialize">重新加载</el-button></el-alert>
    <el-skeleton v-else-if="!ready" :rows="5" animated />
    <template v-else>
      <el-tabs v-model="tab" @tab-change="switchTab">
        <el-tab-pane label="推送记录" name="logs">
          <div class="control-panel">
            <el-form label-position="top" :disabled="logs.loading" class="query-grid" @submit.prevent="loadLogs(true)">
              <el-form-item label="操作人 UM"><el-input v-model="logQuery.um" clearable placeholder="留空查询所有用户" /></el-form-item>
              <el-form-item label="开始时间"><el-date-picker v-model="logQuery.startTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" placeholder="不限开始时间" /></el-form-item>
              <el-form-item label="结束时间"><el-date-picker v-model="logQuery.endTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" placeholder="不限结束时间" /></el-form-item>
              <div class="query-actions"><el-button type="primary" native-type="submit" :loading="logs.loading">查询记录</el-button><el-button @click="resetLogs">重置</el-button></div>
            </el-form>
            <el-alert v-if="logs.error" :title="logs.error" type="error" :closable="false" show-icon />
            <div class="result-heading"><strong>推送明细</strong><span class="muted">{{ logs.total }} 条记录 · 按推送时间查询</span></div>
            <el-table v-loading="logs.loading" :data="logs.rows" stripe empty-text="当前条件下没有推送记录">
              <el-table-column prop="um" label="操作人 UM" min-width="150" />
              <el-table-column prop="createTime" label="推送时间" min-width="185" />
              <el-table-column label="推送内容" min-width="250" show-overflow-tooltip><template #default="{ row }"><span class="behavior-preview">{{ row.behavior || '（空内容）' }}</span></template></el-table-column>
              <el-table-column label="操作" width="100" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="showLog(row)">查看内容</el-button></template></el-table-column>
            </el-table>
            <div class="pagination"><el-pagination :current-page="logs.page" :page-size="logs.limit" :total="logs.total" :page-sizes="[10, 20, 50, 100]" :disabled="logs.loading" layout="prev, pager, next, sizes, total" :pager-count="5" @current-change="changePage" @size-change="changeSize" /></div>
          </div>
        </el-tab-pane>
        <el-tab-pane label="通知消息池" name="pool">
          <div class="control-panel">
            <div class="pool-heading"><div><h2>平台通知</h2><p class="muted">UM 留空只查全局公告；填写后返回该用户的定向消息与全局公告。</p></div><el-button type="primary" :disabled="busyPool" @click="openCompose">添加通知</el-button></div>
            <el-form label-position="top" :disabled="busyPool" class="query-grid pool-query-grid" @submit.prevent="loadPool">
              <el-form-item label="目标用户 UM"><el-input v-model="poolQuery.um" clearable placeholder="留空只查全局公告" /></el-form-item>
              <el-form-item label="最多加载"><el-select v-model="poolQuery.limit"><el-option v-for="size in [20, 50, 100, 200]" :key="size" :label="`${size} 条`" :value="size" /></el-select></el-form-item>
              <div class="query-actions"><el-button type="primary" native-type="submit" :loading="pool.loading">查询消息</el-button><el-button @click="resetPool">重置</el-button></div>
            </el-form>
            <el-alert v-if="pool.error" :title="pool.error" type="error" :closable="false" show-icon />
            <div class="result-heading"><strong>{{ pool.scope }}</strong><span class="muted">已加载 {{ pool.rows.length }} / {{ pool.total }} 条</span></div>
            <el-alert v-if="pool.total > pool.rows.length" :title="`当前接口最多返回 ${pool.limit} 条，以下不是全部 ${pool.total} 条消息。可调整 UM 或加载上限。`" type="warning" :closable="false" show-icon />
            <el-table v-loading="pool.loading" :data="pool.rows" row-key="id" stripe empty-text="当前范围内没有通知消息">
              <el-table-column prop="id" label="ID" width="85" show-overflow-tooltip />
              <el-table-column prop="title" label="通知标题" min-width="200" show-overflow-tooltip />
              <el-table-column label="消息类型" min-width="140"><template #default="{ row }"><el-tag :type="row.messageKind === 'executable-prompt' ? 'warning' : 'info'" effect="plain">{{ kindLabel(row.messageKind) }}</el-tag></template></el-table-column>
              <el-table-column label="级别" width="85"><template #default="{ row }">{{ levelLabel(row.level) }}</template></el-table-column>
              <el-table-column prop="priority" label="优先级" width="80" />
              <el-table-column prop="createTime" label="创建时间" min-width="185" />
              <el-table-column label="操作" width="120" fixed="right"><template #default="{ row }"><el-button link type="primary" @click="showNotice(row)">查看</el-button><el-button link type="danger" :disabled="busyPool" :loading="pool.removing === row.id" @click="removeNotice(row)">删除</el-button></template></el-table-column>
            </el-table>
            <p class="table-note">按创建时间倒序，最多 200 条。每次拉取当前可见消息，本地自动过滤重复消息。</p>
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>
    <el-dialog v-model="detail.visible" :title="detail.title" width="min(800px, 94vw)" destroy-on-close>
      <p class="muted">{{ detail.meta }}</p><p class="detail-note">{{ detail.note }}</p><pre class="detail-content">{{ detail.text }}</pre>
      <template #footer><el-button @click="copyDetail">复制内容</el-button><el-button type="primary" @click="detail.visible = false">关闭</el-button></template>
    </el-dialog>
    <el-dialog v-model="compose.visible" title="添加平台通知" width="min(660px, 94vw)" :close-on-click-modal="false" :close-on-press-escape="!compose.saving" :show-close="!compose.saving" destroy-on-close>
      <el-form label-position="top" :disabled="compose.saving" @submit.prevent="addNotice">
        <el-form-item label="发送范围"><el-radio-group v-model="compose.scope"><el-radio-button value="all">全局公告</el-radio-button><el-radio-button value="user">指定用户</el-radio-button></el-radio-group></el-form-item>
        <el-form-item v-if="compose.scope === 'user'" label="目标用户 UM" required><el-input v-model="form.um" placeholder="请输入目标用户 UM" /></el-form-item>
        <el-form-item label="消息类型"><el-radio-group v-model="form.messageKind"><el-radio-button value="notification">普通通知</el-radio-button><el-radio-button value="executable-prompt">可执行提示词</el-radio-button></el-radio-group></el-form-item>
        <el-form-item label="通知标题"><el-input v-model="form.title" :placeholder="form.messageKind === 'executable-prompt' ? '留空使用：自定义可执行提示' : '留空使用：自定义通知'" /></el-form-item>
        <el-form-item :label="form.messageKind === 'executable-prompt' ? '提示词内容' : '通知内容'" :required="form.messageKind === 'executable-prompt'"><el-input v-model="form.content" type="textarea" :rows="5" placeholder="填写通知正文或需要用户确认执行的内容" /></el-form-item>
        <p v-if="form.messageKind === 'executable-prompt'" class="detail-note">接收用户确认后执行，添加通知不会直接创建或运行任务。</p>
        <div class="compose-options">
          <el-form-item label="级别"><el-select v-model="form.level" :placeholder="`默认（${defaultLevel}）`"><el-option :label="`默认（${defaultLevel}）`" value="" /><el-option label="信息" value="info" /><el-option label="警告" value="warning" /><el-option label="错误" value="error" /></el-select></el-form-item>
          <el-form-item label="优先级"><el-input-number v-model="form.priority" :precision="0" :step="1" :placeholder="`默认 ${defaultPriority}`" controls-position="right" /></el-form-item>
        </div>
        <el-alert v-if="compose.error" :title="compose.error" type="error" :closable="false" show-icon />
        <div class="scope-preview">{{ simulated ? '模拟添加' : '即将添加' }}：{{ compose.scope === 'all' ? '全局公告，所有用户均可拉取' : `定向通知，仅 ${form.um.trim() || '指定用户'} 及其查询范围可见` }}</div>
      </el-form>
      <template #footer><el-button :disabled="compose.saving" @click="compose.visible = false">取消</el-button><el-button type="primary" :loading="compose.saving" @click="addNotice">{{ compose.scope === 'all' ? '添加全局公告' : '添加定向通知' }}</el-button></template>
    </el-dialog>
  </section>
</template>

<style scoped>
.control-center { color: var(--bh-ink); max-width: 1600px; margin: 0 auto; min-width: 0; }
.control-heading, .pool-heading, .result-heading { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
.control-heading { margin-bottom: 20px; }
.control-eyebrow { margin: 0 0 6px; font-size: 11px; letter-spacing: .12em; color: var(--bh-cyan-deep); font-weight: 700; }
h1 { margin: 0 0 8px; font-size: 25px; letter-spacing: -.03em; }
h2 { margin: 0 0 8px; font-size: 18px; }
.muted, .table-note, .detail-note { color: var(--bh-ink-soft); font-size: 13px; line-height: 1.6; margin: 0; }
.control-panel { border: 1px solid var(--bh-line); border-radius: 12px; background: var(--bh-surface); padding: 20px; min-width: 0; }
.query-grid { display: grid; grid-template-columns: repeat(3, minmax(140px, 1fr)) auto; gap: 14px; align-items: end; }
.pool-query-grid { grid-template-columns: repeat(2, minmax(140px, 1fr)) auto; }
.query-grid :deep(.el-date-editor), .compose-options :deep(.el-input-number) { width: 100%; }
.query-grid .el-form-item { margin-bottom: 0; }
.query-actions { display: flex; padding-bottom: 0; }
.pool-heading { margin-bottom: 20px; }
.pool-heading > .el-button { flex: none; }
.result-heading { padding: 21px 0 13px; flex-wrap: wrap; }
.result-heading strong { font-size: 14px; }
.behavior-preview { font-family: var(--bh-font-mono, monospace); font-size: 12px; }
.pagination { display: flex; justify-content: flex-end; margin-top: 18px; }
.pagination :deep(.el-pagination) { flex-wrap: wrap; gap: 8px; }
.table-note { margin-top: 16px; }
.detail-note { margin: 10px 0; }
.detail-content { background: var(--el-fill-color-light); border: 1px solid var(--bh-line); border-radius: 8px; padding: 18px; max-height: 55vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; font-size: 13px; }
.compose-options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.scope-preview { background: var(--el-fill-color-light); padding: 12px; border-radius: 8px; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.control-panel > .el-alert { margin-top: 14px; }
@media (max-width: 1200px) { .query-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 640px) {
  .control-heading { align-items: flex-start; } h1 { font-size: 22px; }
  .control-panel { padding: 14px; }
  .query-grid, .compose-options { grid-template-columns: minmax(0, 1fr); }
  .pool-heading { align-items: flex-start; flex-direction: column; }
  .pagination { justify-content: flex-start; }
  .result-heading { gap: 4px; align-items: flex-start; flex-direction: column; }
}
</style>
