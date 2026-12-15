<script setup>
import { ref, computed, onMounted } from "vue";
import {
  getBaseUpdateConflicts,
  getBaseUpdateConflictContent,
  resolveBaseUpdateConflict,
  resolveAllBaseUpdateConflicts,
  getBaseUpdateStatus,
} from "../api.js";

const props = defineProps({
  embedded: { type: Boolean, default: false },
});
const files = ref([]);
const loading = ref(false);
const current = ref(null);
const selections = ref([]);
const saving = ref(false);
const showCustom = ref(false);
const customContent = ref("");
const bulkSaving = ref(false);
const backendFeatures = ref([]);
const viewMode = ref("blocks");
const diffLeft = ref(null);
const diffRight = ref(null);

const supportsBatch = computed(() => backendFeatures.value.includes("conflicts-resolve-all"));
const batchDialog = ref({ show: false, mode: "ours", label: "", files: [] });
const manualNewDialog = ref({ show: false, content: "" });

function splitLines(text) {
  return String(text || "").split(/\r\n|\r|\n/);
}

async function loadList() {
  loading.value = true;
  try {
    const r = await getBaseUpdateConflicts();
    files.value = r.files || [];
    if (current.value) {
      const still = files.value.find((f) => f.rel === current.value.rel);
      if (!still) current.value = null;
    }
  } catch (e) {
    ElMessage.error("加载冲突列表失败：" + e.message);
  } finally {
    loading.value = false;
  }
}

async function openFile(rel) {
  try {
    current.value = await getBaseUpdateConflictContent(rel);
    selections.value = (current.value.regions || []).map(() => "both");
    customContent.value = "";
    showCustom.value = false;
    viewMode.value = "blocks";
  } catch (e) {
    ElMessage.error("加载冲突详情失败：" + e.message);
  }
}

function contextOf(region) {
  const lines = splitLines(current.value.base);
  return {
    before: lines.slice(Math.max(0, region.baseStart - 2), region.baseStart),
    after: lines.slice(region.baseEnd, Math.min(lines.length, region.baseEnd + 2)),
  };
}

const resultText = computed(() => {
  if (!current.value || current.value.kind !== "text") return "";
  const eol = (String(current.value.base).match(/\r\n|\r|\n/) || ["\n"])[0];
  let lines = splitLines(current.value.base);
  const regions = [...current.value.regions].sort((a, b) => b.baseStart - a.baseStart);
  for (const r of regions) {
    const idx = current.value.regions.indexOf(r);
    const sel = selections.value[idx] || "both";
    let start;
    let end;
    let chosen;
    if (sel === "ours") {
      start = r.oursStart ?? r.baseStart;
      end = r.oursEnd ?? r.baseEnd;
      chosen = r.oursLines;
    } else if (sel === "theirs") {
      start = r.theirsStart ?? r.baseStart;
      end = r.theirsEnd ?? r.baseEnd;
      chosen = r.theirsLines;
    } else {
      start = r.baseStart;
      end = r.baseEnd;
      chosen = [...(r.oursLines || []), ...(r.theirsLines || [])];
    }
    lines.splice(start, end - start, ...chosen);
  }
  return lines.join(eol);
});

/** 整文件左右 diff（本地 vs 底座新版），附带两侧行号。 */
const fullDiff = computed(() => {
  if (!current.value || current.value.kind !== "text" || !Array.isArray(current.value.diff)) return [];
  const out = [];
  let on = 0;
  let tn = 0;
  for (const r of current.value.diff) {
    const o = (r.o || []).map((text) => ({ n: ++on, text }));
    const th = (r.th || []).map((text) => ({ n: ++tn, text }));
    out.push({ t: r.t, o, th });
  }
  return out;
});

function syncDiffScroll(e, from) {
  const other = from === "left" ? diffRight.value : diffLeft.value;
  if (other) other.scrollTop = e.target.scrollTop;
}

function setSelection(idx, sel) {
  selections.value[idx] = sel;
}

function pickAll(sel) {
  selections.value = selections.value.map(() => sel);
}

async function bulkResolve(mode) {
  const label = mode === "ours" ? "采用新版底座" : "保留本地";
  batchDialog.value = { show: true, mode, label, files: [...files.value] };
}

async function confirmBatch() {
  const { mode, label, files: targets } = batchDialog.value;
  if (!targets.length) return;
  bulkSaving.value = true;
  try {
    const r = await resolveAllBaseUpdateConflicts(mode);
    if (r.failed?.length) {
      ElMessage.warning(
        `已${label} ${r.resolved.length} 个，${r.failed.length} 个无法按此模式处理：` +
          r.failed.map((f) => f.rel).join("、")
      );
    } else {
      ElMessage.success(`已全部${label}（${r.resolved.length} 个）`);
    }
    await loadList();
    batchDialog.value.show = false;
  } catch (e) {
    if (e.status === 404) {
      ElMessage.error(
        "当前控制台进程仍是旧版 API，还没有批量解决接口。请重启控制台后重试" +
          "（升级后会自动重启；若失败可运行 bh-build-web.bat，或重新上传升级包触发重启）。"
      );
    } else {
      ElMessage.error("批量解决失败：" + e.message);
    }
  } finally {
    bulkSaving.value = false;
  }
}

function openManualNew() {
  if (!current.value?.oursContent) {
    ElMessage.warning("新版内容不可用");
    return;
  }
  manualNewDialog.value = { show: true, content: current.value.oursContent };
}

async function confirmManual(mode) {
  const text =
    mode === "theirs"
      ? "保留本地：当前文件内容保持不变，仅标记该冲突已解决。确定继续？"
      : "标记已解决：文件内容保持不变，仅从冲突列表移除。确定继续？";
  try {
    await ElMessageBox.confirm(text, "确认", {
      type: "info",
      confirmButtonText: "确认",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  save(mode);
}

async function save(mode) {
  if (!current.value) return;
  saving.value = true;
  try {
    const payload = {};
    if (current.value.kind === "text") {
      payload.mode = mode === "mixed" ? "mixed" : mode;
      if (mode === "mixed") payload.choices = selections.value;
      if (mode === "custom") payload.content = customContent.value;
    } else {
      payload.mode = mode;
    }
    await resolveBaseUpdateConflict(current.value.rel, payload);
    ElMessage.success("已解决：" + current.value.rel);
    current.value = null;
    await loadList();
  } catch (e) {
    ElMessage.error("保存失败：" + e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  loadList();
  try {
    const st = await getBaseUpdateStatus();
    backendFeatures.value = st?.features || [];
  } catch {
    backendFeatures.value = [];
  }
});
</script>

<template>
  <div class="conflict-page">
    <div class="head">
      <h2 v-if="!props.embedded">底座更新 · 冲突处理</h2>
      <el-button :loading="loading" size="small" @click="loadList">刷新</el-button>
    </div>

    <el-empty v-if="!loading && files.length === 0" description="没有未解决的冲突 🎉" />

    <el-row v-else :gutter="12">
      <el-col :span="6">
        <el-alert
          v-if="!supportsBatch"
          type="warning"
          :closable="false"
          title="当前控制台 API 是旧版，缺少「一键批量解决」功能"
          description="请重启控制台后重试（升级后会自动重启；若失败可运行 bh-build-web.bat，或重新上传升级包触发重启）；暂可逐个文件处理。"
          class="bulk-alert"
        />
        <div class="bulk-actions">
          <el-button
            size="small"
            type="warning"
            plain
            :disabled="!supportsBatch || !files.length || bulkSaving"
            :loading="bulkSaving"
            @click="bulkResolve('theirs')"
          >一键全部保留本地</el-button>
          <el-button
            size="small"
            type="success"
            plain
            :disabled="!supportsBatch || !files.length || bulkSaving"
            :loading="bulkSaving"
            @click="bulkResolve('ours')"
          >一键全部用新版</el-button>
        </div>
        <div class="file-list">
          <div
            v-for="f in files"
            :key="f.rel"
            class="file-item"
            :class="{ active: current && current.rel === f.rel }"
            @click="openFile(f.rel)"
          >
            <div class="file-name">{{ f.rel }}</div>
            <div class="file-meta">
              <el-tag v-if="f.kind === 'text'" size="small" type="warning">{{ f.regionCount }} 处冲突</el-tag>
              <el-tag v-else size="small" type="info">需人工选择</el-tag>
            </div>
          </div>
        </div>
      </el-col>

      <el-col :span="18">
        <div v-if="current" class="detail">
          <h3>{{ current.rel }}</h3>
          <el-alert v-if="current.message" :title="current.message" type="warning" :closable="false" />

          <!-- 文本冲突：三栏逐块合并 -->
          <template v-if="current.kind === 'text'">
            <div class="view-toggle">
              <el-radio-group v-model="viewMode" size="small">
                <el-radio-button value="blocks">冲突块视图</el-radio-button>
                <el-radio-button value="full">整文件对比</el-radio-button>
              </el-radio-group>
            </div>

            <div v-if="viewMode === 'blocks'">
              <div v-for="(region, idx) in current.regions" :key="idx" class="region">
              <div class="region-head">
                <span class="region-title">冲突块 {{ idx + 1 }}</span>
                <span class="region-actions">
                  <el-button size="small" @click="setSelection(idx, 'theirs')">← 用本地</el-button>
                  <el-button size="small" @click="setSelection(idx, 'both')">两者都要</el-button>
                  <el-button size="small" @click="setSelection(idx, 'ours')">用新版 →</el-button>
                </span>
              </div>
              <el-row :gutter="8">
                <el-col :span="8">
                  <div class="pane pane-local">
                    <div class="pane-title">本地（你的版本）</div>
                    <div v-for="(ln, li) in contextOf(region).before" :key="'b' + li" class="ctx">{{ ln }}</div>
                    <div
                      v-for="(ln, li) in region.theirsLines"
                      :key="'t' + li"
                      class="diff diff-local"
                      :class="{ chosen: selections[idx] === 'theirs' }"
                    >{{ ln }}</div>
                    <div v-for="(ln, li) in contextOf(region).after" :key="'a' + li" class="ctx">{{ ln }}</div>
                  </div>
                </el-col>
                <el-col :span="8">
                  <div class="pane pane-ours">
                    <div class="pane-title">底座新版</div>
                    <div v-for="(ln, li) in contextOf(region).before" :key="'b' + li" class="ctx">{{ ln }}</div>
                    <div
                      v-for="(ln, li) in region.oursLines"
                      :key="'o' + li"
                      class="diff diff-ours"
                      :class="{ chosen: selections[idx] === 'ours' }"
                    >{{ ln }}</div>
                    <div v-for="(ln, li) in contextOf(region).after" :key="'a' + li" class="ctx">{{ ln }}</div>
                  </div>
                </el-col>
                <el-col :span="8">
                  <div class="pane pane-result">
                    <div class="pane-title">合并结果</div>
                    <div
                      v-for="(ln, li) in (selections[idx] === 'theirs' ? region.theirsLines : selections[idx] === 'ours' ? region.oursLines : [...region.oursLines, ...region.theirsLines])"
                      :key="'r' + li"
                      class="diff diff-result"
                    >{{ ln }}</div>
                  </div>
                </el-col>
              </el-row>
            </div>
            </div>

            <!-- 整文件左右 diff：本地 vs 底座新版 逐行红绿对比 + 合并结果预览 -->
            <div v-else class="full-diff">
              <el-alert
                v-if="!fullDiff.length"
                type="info"
                :closable="false"
                title="该文件较大或差异过多，未生成整文件对比：请在左侧「冲突块视图」中逐块处理"
              />
              <template v-else>
                <div class="side-diff">
                  <div class="side-col">
                    <div class="pane-title">本地（你的版本）</div>
                    <div ref="diffLeft" class="side-lines" @scroll="syncDiffScroll($event, 'left')">
                      <template v-for="(row, ri) in fullDiff" :key="'o' + ri">
                        <template v-if="row.th.length">
                          <div
                            v-for="ln in row.th"
                            :key="ln.n"
                            class="diff-line"
                            :class="{ 'line-local': row.t === 'ins' || row.t === 'mod' }"
                          >
                            <span class="ln">{{ ln.n }}</span><span class="tx">{{ ln.text }}</span>
                          </div>
                        </template>
                        <template v-else>
                          <div v-for="ln in row.o" :key="'b' + ln.n" class="diff-line line-blank"><span class="ln">&nbsp;</span></div>
                        </template>
                      </template>
                    </div>
                  </div>
                  <div class="side-col">
                    <div class="pane-title">底座新版</div>
                    <div ref="diffRight" class="side-lines" @scroll="syncDiffScroll($event, 'right')">
                      <template v-for="(row, ri) in fullDiff" :key="'t' + ri">
                        <template v-if="row.o.length">
                          <div
                            v-for="ln in row.o"
                            :key="ln.n"
                            class="diff-line"
                            :class="{ 'line-ours': row.t === 'del' || row.t === 'mod' }"
                          >
                            <span class="ln">{{ ln.n }}</span><span class="tx">{{ ln.text }}</span>
                          </div>
                        </template>
                        <template v-else>
                          <div v-for="ln in row.th" :key="'b' + ln.n" class="diff-line line-blank"><span class="ln">&nbsp;</span></div>
                        </template>
                      </template>
                    </div>
                  </div>
                </div>
                <div class="result-preview">
                  <div class="pane-title">合并结果（随「冲突块视图」的选择实时更新）</div>
                  <pre class="result-text">{{ resultText }}</pre>
                </div>
              </template>
            </div>

            <div class="detail-actions">
              <el-button size="small" @click="pickAll('theirs')">整个文件用本地</el-button>
              <el-button size="small" @click="pickAll('both')">整个文件两者都要</el-button>
              <el-button size="small" @click="pickAll('ours')">整个文件用新版</el-button>
              <el-divider direction="vertical" />
              <el-button size="small" type="primary" :loading="saving" @click="save('mixed')">
                确认保存（写回文件）
              </el-button>
              <el-button size="small" @click="showCustom = !showCustom">自定义编辑</el-button>
            </div>
            <div v-if="showCustom" class="custom-box">
              <el-input
                v-model="customContent"
                type="textarea"
                :rows="10"
                placeholder="直接编辑最终文件内容（整文件）"
              />
              <el-button size="small" type="primary" :loading="saving" @click="save('custom')">保存自定义内容</el-button>
            </div>
          </template>

          <!-- 二进制 / 手工冲突 -->
          <template v-else>
            <el-alert
              type="warning"
              title="无法安全自动合并：请先对照两侧内容，再选择整文件版本；需要组合两侧改动时请手动合并"
              :closable="false"
            />
            <ol class="manual-guide">
              <li>对照下方“本地版本”和“升级包版本”；二进制文件可按大小与 SHA-256 校验。</li>
              <li>若只需一侧，点击“应用本地版本”或“应用升级包版本”。</li>
              <li>若两侧内容都要：用编辑器打开 <code>{{ current.localPath }}</code>，并参考 <code>{{ current.oursPath }}</code> 完成合并；保存后回到这里点击“我已手动合并”。</li>
            </ol>
            <div class="manual-compare">
              <div class="manual-side">
                <div class="pane-title">本地版本 · {{ current.localPath }}</div>
                <div class="manual-meta">{{ current.localKind }} · {{ current.localSize ?? 0 }} 字节<span v-if="current.localSha256"> · SHA-256 {{ current.localSha256 }}</span></div>
                <pre v-if="current.localKind === 'text'" class="manual-content">{{ current.localContent }}</pre>
                <el-empty v-else :description="current.localKind === 'directory' ? '本地路径是目录，无法预览文件内容' : current.localKind === 'binary' ? '二进制文件不提供文本预览' : '本地文件不存在'" :image-size="54" />
                <el-alert v-if="current.localTruncated" type="warning" :closable="false" title="内容超过 1 MB，页面仅展示前 1 MB；请按上方路径在编辑器中查看全文" />
              </div>
              <div class="manual-side">
                <div class="pane-title">升级包版本 · {{ current.oursPath }}</div>
                <div class="manual-meta">{{ current.oursKind || 'missing' }} · {{ current.oursSize ?? 0 }} 字节<span v-if="current.oursSha256"> · SHA-256 {{ current.oursSha256 }}</span></div>
                <pre v-if="current.oursKind === 'text'" class="manual-content">{{ current.oursContent }}</pre>
                <el-empty v-else :description="current.oursKind === 'binary' ? '二进制文件不提供文本预览' : '升级包版本不可用'" :image-size="54" />
                <el-alert v-if="current.oursTruncated" type="warning" :closable="false" title="内容超过 1 MB，页面仅展示前 1 MB；请按上方路径在编辑器中查看全文" />
              </div>
            </div>
            <div class="detail-actions">
              <el-button size="small" :loading="saving" @click="confirmManual('theirs')">应用本地版本</el-button>
              <el-button
                v-if="current.oursAvailable"
                size="small"
                :loading="saving"
                @click="openManualNew()"
              >应用升级包版本</el-button>
              <el-button size="small" type="primary" plain :loading="saving" @click="confirmManual('keep-current')">我已手动合并</el-button>
            </div>
          </template>
        </div>
        <el-empty v-else description="从左侧选择冲突文件" />
      </el-col>
    </el-row>

    <!-- 批量解决预览确认 -->
    <el-dialog
      v-model="batchDialog.show"
      :title="'一键批量解决（' + batchDialog.files.length + ' 个未解决冲突）'"
      width="560px"
    >
      <el-alert
        type="warning"
        :closable="false"
        :title="'将把以下冲突全部「' + batchDialog.label + '」并立即写回文件'"
        style="margin-bottom: 10px"
      />
      <div class="batch-preview-list">
        <div v-for="f in batchDialog.files" :key="f.rel" class="batch-preview-row">
          <span class="batch-rel">{{ f.rel }}</span>
          <el-tag size="small" :type="f.kind === 'text' ? 'warning' : 'info'">
            {{ f.kind === "text" ? f.regionCount + " 处冲突块" : "手工" }}
          </el-tag>
        </div>
      </div>
      <p class="muted" style="margin-top: 8px">原版内容保留在 .bh-base/conflicts/ 目录，可找回。</p>
      <template #footer>
        <el-button @click="batchDialog.show = false">取消</el-button>
        <el-button type="primary" :loading="bulkSaving" @click="confirmBatch">确认应用</el-button>
      </template>
    </el-dialog>

    <!-- 手工冲突：采用新版底座 内容预览确认 -->
    <el-dialog v-model="manualNewDialog.show" title="采用新版底座（内容预览）" width="620px">
      <p class="muted">确认后文件内容将被替换为以下新版底座内容：</p>
      <pre class="manual-new-preview">{{ manualNewDialog.content }}</pre>
      <template #footer>
        <el-button @click="manualNewDialog.show = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="manualNewDialog.show = false; save('ours')">确认应用</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.conflict-page {
  padding: 4px;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.head h2 {
  margin: 0 0 10px;
}
.file-list {
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  overflow: hidden;
}
.bulk-actions {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.bulk-actions .el-button {
  flex: 1;
  margin: 0;
}
.bulk-alert {
  margin-bottom: 8px;
}
.file-item {
  padding: 8px 10px;
  cursor: pointer;
  border-bottom: 1px solid #f0f2f5;
}
.file-item:hover {
  background: #f5f7fa;
}
.file-item.active {
  background: #ecf5ff;
}
.file-name {
  font-size: 13px;
  word-break: break-all;
}
.file-meta {
  margin-top: 4px;
}
.detail h3 {
  margin-top: 0;
}
.region {
  margin-top: 14px;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  padding: 10px;
}
.region-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.region-title {
  font-weight: 600;
  font-size: 13px;
}
.pane {
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  min-height: 60px;
  max-height: 240px;
  overflow: auto;
  font-size: 12px;
  line-height: 1.5;
  padding: 6px;
  background: #fff;
}
.pane-title {
  font-weight: 600;
  margin-bottom: 4px;
  font-size: 12px;
  color: #606266;
}
.ctx {
  color: #909399;
  background: #fafafa;
}
.diff {
  white-space: pre-wrap;
  word-break: break-all;
}
.diff-local {
  background: #fef0f0;
  color: #c0392b;
}
.diff-ours {
  background: #f0f9eb;
  color: #2f6f2f;
}
.diff-result {
  background: #ecf5ff;
  color: #1f4e79;
}
.chosen {
  outline: 2px solid #409eff;
}
.detail-actions {
  margin-top: 14px;
}
.custom-box {
  margin-top: 12px;
}
.view-toggle {
  margin-bottom: 10px;
}
.full-diff {
  margin-top: 4px;
}
.side-diff {
  display: flex;
  gap: 8px;
}
.side-col {
  flex: 1;
  min-width: 0;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  overflow: hidden;
}
.side-lines {
  max-height: 360px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  background: #fff;
}
.diff-line {
  display: flex;
  white-space: pre-wrap;
  word-break: break-all;
  padding: 0 6px;
}
.diff-line .ln {
  width: 38px;
  flex: none;
  text-align: right;
  padding-right: 8px;
  color: #c0c4cc;
  user-select: none;
}
.diff-line .tx {
  flex: 1;
}
.line-local {
  background: #fef0f0;
  color: #c0392b;
}
.line-ours {
  background: #f0f9eb;
  color: #2f6f2f;
}
.line-blank {
  background: repeating-linear-gradient(
    45deg,
    #fafafa,
    #fafafa 4px,
    #f2f3f5 4px,
    #f2f3f5 8px
  );
}
.result-preview {
  margin-top: 10px;
}
.result-text {
  background: #f8f9fb;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  padding: 8px 10px;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
  overflow: auto;
}
.batch-preview-list {
  max-height: 260px;
  overflow: auto;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
}
.batch-preview-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 8px;
  border-bottom: 1px solid #f0f2f5;
  font-size: 12px;
}
.batch-preview-row:last-child {
  border-bottom: none;
}
.batch-rel {
  word-break: break-all;
  margin-right: 8px;
}
.manual-new-preview {
  background: #f8f9fb;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  padding: 8px 10px;
  max-height: 320px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}
.manual-guide {
  margin: 12px 0;
  padding-left: 22px;
  color: #606266;
  font-size: 13px;
  line-height: 1.8;
}
.manual-compare {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 10px;
}
.manual-side {
  min-width: 0;
  border: 1px solid #e4e7ed;
  border-radius: 6px;
  padding: 8px;
}
.manual-meta {
  margin-bottom: 6px;
  color: #909399;
  font-size: 11px;
  word-break: break-all;
}
.manual-content {
  box-sizing: border-box;
  min-height: 180px;
  max-height: 420px;
  margin: 0;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  background: #f8f9fb;
  padding: 8px;
}
@media (max-width: 900px) {
  .manual-compare { grid-template-columns: 1fr; }
}
</style>
