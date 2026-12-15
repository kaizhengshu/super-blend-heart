<script setup>
import { ref, onMounted, watch } from "vue";
import { useRouter } from "vue-router";
import BaseUpdateConflicts from "./BaseUpdateConflicts.vue";
import PendingDeletions from "../components/base-update/PendingDeletions.vue";
import BaseUpdateResult from "../components/base-update/BaseUpdateResult.vue";
import {
  getBaseUpdateStatus,
  getBaseUpdatePackages,
  generateBaseUpdatePackage,
  uploadBaseUpdatePackage,
  openBaseUpdateFolder,
  getBaseUpdateReleaseNotes,
  saveBaseUpdateReleaseNotes,
  getBaseUpdateVersion,
  saveBaseUpdateVersion,
} from "../api.js";

const router = useRouter();
const status = ref(null);
const packages = ref([]);
const uploading = ref(false);
const generating = ref(false);
const generatingWs = ref(false);
const uploadResult = ref(null);
const includeTemplateJobs = ref(false);
const installTemplateJobs = ref(false);
const generateResult = ref(null);
const workspaceResult = ref(null);
const activeTab = ref("upgrade");
const notesVersion = ref("");
const notesContent = ref("");
const notesSaving = ref(false);
const notesSavedAt = ref("");
const baseVersion = ref("");
const versionSaving = ref(false);
const folderNotice = ref(null);

function fmtSize(bytes) {
  if (!bytes) return "-";
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** 等待新控制台 API 就绪（旧进程被杀、新进程起来后 /status 返回 200） */
async function waitForNewConsole(maxMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const res = await fetch("/api/v1/base-update/status", { cache: "no-store" });
      if (res.ok) return true;
    } catch {
      /* 重启窗口内忽略 */
    }
    await sleep(1000);
  }
  return false;
}

function forceRefresh(pendingConflicts, pendingDeletions) {
  const tab = pendingConflicts > 0 ? "conflicts" : (pendingDeletions || 0) > 0 ? "deletions" : "";
  const target = tab ? `/base-update/upgrade?tab=${tab}` : "/base-update/upgrade";
  const sep = target.includes("?") ? "&" : "?";
  window.location.href = `${target}${sep}_t=${Date.now()}`;
}

async function loadStatus() {
  try {
    status.value = await getBaseUpdateStatus();
    baseVersion.value = status.value?.currentVersion || "";
    await loadReleaseNotes();
  } catch (e) {
    ElMessage.error("读取状态失败：" + e.message);
  }
}

function bumpVersion(v, delta) {
  const m = String(v || "").match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return "";
  const patch = Math.max(0, Number(m[3]) + delta);
  return `${m[1]}.${m[2]}.${patch}`;
}

async function changeBaseVersion(delta) {
  const next = bumpVersion(baseVersion.value, delta);
  if (!next || next === baseVersion.value) return;
  versionSaving.value = true;
  try {
    const r = await saveBaseUpdateVersion(next);
    baseVersion.value = r.version;
    if (status.value) status.value.currentVersion = r.version;
    await loadReleaseNotes(r.version);
    ElMessage.success(`底座版本已改为 v${r.version}`);
  } catch (e) {
    ElMessage.error("修改版本失败：" + e.message);
  } finally {
    versionSaving.value = false;
  }
}

async function loadReleaseNotes(version) {
  let v = String(version || status.value?.currentVersion || "");
  if (!v) {
    try {
      v = String((await getBaseUpdateVersion()).version || "");
    } catch {
      /* 旧版 API 无此路由，保持为空 */
    }
  }
  if (!v) return;
  try {
    const r = await getBaseUpdateReleaseNotes(v);
    notesVersion.value = r.version;
    notesContent.value = r.content || "";
  } catch (e) {
    ElMessage.error(
      e.status === 404
        ? "升级说明功能需要新版控制台 API：请重启控制台或重新升级后再试"
        : "读取升级说明失败：" + e.message
    );
  }
}

async function saveReleaseNotes() {
  if (!notesVersion.value) {
    await loadReleaseNotes();
  }
  if (!notesVersion.value) {
    ElMessage.warning("暂无版本号：请重启控制台或重新升级后重试");
    return;
  }
  notesSaving.value = true;
  try {
    const r = await saveBaseUpdateReleaseNotes(notesVersion.value, notesContent.value);
    notesSavedAt.value = new Date().toLocaleTimeString();
    ElMessage.success("升级说明已保存：" + r.path);
  } catch (e) {
    ElMessage.error("保存失败：" + e.message);
  } finally {
    notesSaving.value = false;
  }
}

async function loadPackages() {
  try {
    const r = await getBaseUpdatePackages();
    packages.value = r.packages || [];
  } catch {
    /* 非维护者机器可能无发布目录 */
  }
}

async function onFileChange(uploadFile) {
  const file = uploadFile.raw;
  if (!file) return;
  uploading.value = true;
  uploadResult.value = null;
  try {
    const r = await uploadBaseUpdatePackage(file, installTemplateJobs.value);
    uploadResult.value = r;
    await loadStatus();
    if (r.pendingConflicts > 0) activeTab.value = "conflicts";
    if (r.willRestart) {
      ElMessage.success("升级完成，控制台即将自动重启，页面将自动强制刷新…");
      setTimeout(async () => {
        await waitForNewConsole();
        forceRefresh(r.pendingConflicts, r.pendingDeletions?.length);
      }, 2500);
    } else if (r.alreadyLatest) {
      ElMessage.info("已是最新版本，无需升级");
    } else if (r.ok) {
      ElMessage.success("升级完成");
      forceRefresh(r.pendingConflicts, r.pendingDeletions?.length);
    } else {
      ElMessage.error("升级失败：" + (r.error || "未知错误"));
    }
  } catch (e) {
    ElMessage.error("升级失败：" + e.message);
  } finally {
    uploading.value = false;
  }
}

async function onGenerate(kind) {
  if (kind === "workspace") {
    generatingWs.value = true;
    workspaceResult.value = null;
  } else {
    generating.value = true;
    generateResult.value = null;
  }
  try {
    const r = await generateBaseUpdatePackage(kind, includeTemplateJobs.value);
    if (kind === "workspace") workspaceResult.value = r;
    else generateResult.value = r;
    await loadPackages();
    ElMessage.success(kind === "workspace" ? "纯净工作区压缩包已生成" : "升级包已生成");
    // 生成后整页刷新，让底座版本 / 更新说明 / 历史包列表同步到最新
    setTimeout(() => window.location.reload(), 1200);
  } catch (e) {
    ElMessage.error("生成失败：" + e.message);
  } finally {
    if (kind === "workspace") generatingWs.value = false;
    else generating.value = false;
  }
}

async function onOpenFolder(kind = "upgrade", version = "") {
  try {
    const r = await openBaseUpdateFolder(kind, version);
    if (r.interactive === false) {
      folderNotice.value = { dir: r.dir, opened: r.opened };
      ElMessage.warning("资源管理器未能弹出：当前控制台运行在隔离会话");
    } else {
      folderNotice.value = null;
      ElMessage.success("已打开文件夹：" + r.dir);
    }
  } catch (e) {
    ElMessage.error(
      e.status === 404
        ? "打开文件夹需要新版控制台 API：请重启控制台或重新升级后再试"
        : "打开文件夹失败：" + e.message
    );
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success("路径已复制");
  } catch {
    ElMessage.error("复制失败，请手动选择复制");
  }
}

onMounted(() => {
  if (router.currentRoute.value.query.tab === "conflicts") activeTab.value = "conflicts";
  if (router.currentRoute.value.query.tab === "deletions") activeTab.value = "deletions";
  loadStatus();
  loadPackages();
});

watch(
  () => router.currentRoute.value.query.tab,
  (t) => {
    if (t === "conflicts") activeTab.value = "conflicts";
    if (t === "deletions") activeTab.value = "deletions";
  }
);
</script>

<template>
  <div class="upgrade-page">
    <div class="head">
      <div>
        <h2>离线升级</h2>
        <p class="muted">
          升级前会自动备份当前底座到「底座上级目录/.bh-backups/」（例如 D:\super-blend-heart\.bh-backups\），
          文件名为 backup-&lt;版本&gt;-&lt;时间戳&gt;.zip，仅保留最近 3 份。
        </p>
      </div>
      <el-button type="success" :loading="generatingWs" @click="onGenerate('workspace')">
        {{ generatingWs ? "打包中…" : "生成纯净 super-blend-heart 压缩包" }}
      </el-button>
    </div>

    <el-alert
      type="error"
      :closable="false"
      style="margin-bottom: 10px"
      title="升级后如需重建前端：请进入 bh-web 目录执行 npm install，再执行 npm run build"
    />

    <el-alert v-if="status && status.interactive === false" type="warning" :closable="false" style="margin-bottom: 10px">
      <template #title>当前控制台运行在隔离会话（沙箱桌面），「打开文件夹」无法弹出资源管理器</template>
      <div class="muted">
        请关闭当前控制台进程后，在桌面环境重新启动：双击
        <code>blend-heart\start-bh-web.bat</code>（或在 blend-heart 目录打开 PowerShell 运行
        <code>&amp; "..\.tools\node\node.exe" tools\bh-console-api\index.mjs --port 8787</code>，窗口保持打开）。
        重启后刷新页面即可一键打开：<code>{{ status.releasesDir }}</code>
      </div>
    </el-alert>

    <el-alert
      v-if="folderNotice"
      type="warning"
      :closable="true"
      style="margin-bottom: 10px"
      @close="folderNotice = null"
    >
      <template #title>资源管理器未能弹出（当前控制台运行在隔离会话，无法在桌面显示窗口）</template>
      <div class="muted">
        发布目录：<code>{{ folderNotice.dir }}</code>
        <el-button size="small" style="margin-left: 8px" @click="copyText(folderNotice.dir)">复制路径</el-button>
        <div style="margin-top: 6px">
          若需一键打开：请在桌面环境（双击 start-bh-web.bat）重启控制台后重试；或直接手动打开上面的目录。
        </div>
      </div>
    </el-alert>

    <el-tabs v-model="activeTab">
      <el-tab-pane label="升级" name="upgrade">
        <el-row :gutter="12">
          <el-col :span="8">
            <el-card shadow="never">
              <template #header>当前状态</template>
          <el-descriptions :column="1" size="small" border>
            <el-descriptions-item label="底座版本">
              {{ status?.currentVersion || "-" }}
            </el-descriptions-item>
            <el-descriptions-item label="已安装版本">
              {{ status?.installedVersion || "未记录" }}
            </el-descriptions-item>
            <el-descriptions-item label="未解决冲突">
              <el-tag v-if="status?.pendingConflicts" type="warning">
                {{ status.pendingConflicts }} 个
              </el-tag>
              <span v-else>无 🎉</span>
            </el-descriptions-item>
            <el-descriptions-item label="待确认删除">
              <el-tag v-if="status?.pendingDeletions?.length" type="danger">
                {{ status.pendingDeletions.length }} 个
              </el-tag>
              <span v-else>无</span>
            </el-descriptions-item>
            <el-descriptions-item label="最近报告">
              {{ status?.lastReport || "-" }}
            </el-descriptions-item>
          </el-descriptions>
          <el-divider v-if="status?.lastUpdate" />
          <BaseUpdateResult v-if="status?.lastUpdate" :last-update="status.lastUpdate" />
          <div class="card-actions">
            <el-button size="small" @click="loadStatus">刷新</el-button>
            <el-button
              v-if="status?.pendingConflicts"
              size="small"
              type="warning"
              @click="activeTab = 'conflicts'"
            >去处理冲突</el-button>
            <el-button
              v-if="status?.pendingDeletions?.length"
              size="small"
              type="danger"
              @click="activeTab = 'deletions'"
            >去确认删除</el-button>
          </div>
            </el-card>
          </el-col>

          <el-col :span="8">
            <el-card shadow="never">
              <template #header>上传升级包（同事端）</template>
          <el-upload
            drag
            :auto-upload="false"
            :show-file-list="false"
            accept=".zip"
            :on-change="onFileChange"
            :disabled="uploading"
          >
            <div class="upload-area">
              <div class="upload-title">{{ uploading ? "正在升级…" : "点击或拖拽升级包到此处" }}</div>
              <div class="upload-hint">bh-base-&lt;版本&gt;.zip · 自动合并，你本地添加的工具不会被覆盖</div>
            </div>
          </el-upload>
          <el-checkbox v-model="installTemplateJobs" class="template-jobs-option">
            带入升级包中的模板任务
          </el-checkbox>
          <p class="muted option-hint">默认关闭；开启后只新增不存在的任务，同 ID 的本地任务不会被覆盖。</p>

            <el-alert
              v-if="uploadResult?.willRestart"
            type="success"
            :closable="false"
            title="升级完成，控制台即将自动重启（约 3 秒），页面会短暂断开"
            class="result"
          />
          <el-alert
            v-else-if="uploadResult?.alreadyLatest"
            type="info"
            :closable="false"
            title="已是最新版本，无需升级"
            class="result"
          />
          <el-alert
            v-else-if="uploadResult && !uploadResult.ok"
            type="error"
            :closable="false"
            :title="'升级失败：' + (uploadResult.error || '未知错误')"
            class="result"
          />
          <div v-else-if="uploadResult" class="result">
            <el-descriptions :column="2" size="small" border>
              <el-descriptions-item label="版本">{{ uploadResult.version }}</el-descriptions-item>
              <el-descriptions-item label="覆盖">{{ uploadResult.stats?.apply ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="新增">{{ uploadResult.stats?.add ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="自动合并">{{ uploadResult.stats?.merge ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="删除">{{ uploadResult.stats?.del ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="保留本地">{{ uploadResult.stats?.keep ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="冲突">{{ uploadResult.stats?.conflict ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="报告">{{ uploadResult.reportPath }}</el-descriptions-item>
              <el-descriptions-item v-if="uploadResult.templateJobs" label="模板任务">新增 {{ uploadResult.templateJobs.added }}，跳过 {{ uploadResult.templateJobs.skipped }}</el-descriptions-item>
              <el-descriptions-item v-if="uploadResult.lastUpdate?.maintenanceJobs" label="系统运维任务">
                新增 {{ uploadResult.lastUpdate.maintenanceJobs.added }}，强制覆盖 {{ uploadResult.lastUpdate.maintenanceJobs.overwritten ?? 0 }}，更新 {{ uploadResult.lastUpdate.maintenanceJobs.updated }}，冲突 {{ uploadResult.lastUpdate.maintenanceJobs.conflicts }}
              </el-descriptions-item>
            </el-descriptions>
            <BaseUpdateResult :last-update="uploadResult.lastUpdate" />
            <el-button
              v-if="uploadResult.pendingConflicts"
              type="warning"
              size="small"
              class="mt"
              @click="activeTab = 'conflicts'"
            >有 {{ uploadResult.pendingConflicts }} 个冲突，去处理 →</el-button>
            <el-button
              v-if="uploadResult.pendingDeletions?.length"
              type="danger"
              size="small"
              class="mt"
              @click="activeTab = 'deletions'"
            >有 {{ uploadResult.pendingDeletions.length }} 个待确认删除 →</el-button>
          </div>
            </el-card>
          </el-col>

          <el-col :span="8">
            <el-card shadow="never">
              <template #header>生成升级包（维护者）</template>
          <p class="muted">
            从当前底座打包（自动剔除本机私有配置、产物、日志、缓存）。版本号取 README 中的 vX.Y.Z。
          </p>
          <div class="muted">底座版本</div>
          <div style="display: flex; align-items: center; gap: 10px; margin-top: 6px">
            <el-button
              size="small"
              circle
              :disabled="versionSaving || !baseVersion || bumpVersion(baseVersion, -1) === baseVersion"
              @click="changeBaseVersion(-1)"
            >−</el-button>
            <span style="font-weight: 600; font-size: 14px">v{{ baseVersion || "?" }}</span>
            <el-button
              size="small"
              circle
              type="primary"
              :disabled="versionSaving"
              @click="changeBaseVersion(1)"
            >＋</el-button>
            <span v-if="versionSaving" class="muted">保存中…</span>
          </div>
          <p class="muted" style="margin-top: 6px">
            点击 − / ＋ 调整 patch 版本号并保存到 README.md；生成升级包 / 升级说明均按此版本。
          </p>
          <el-checkbox v-model="includeTemplateJobs" class="template-jobs-option">
            将模板创建的任务放入升级包
          </el-checkbox>
          <p class="muted option-hint">任务以独立可选清单写入包内；同事端可再次选择是否安装。</p>
          <el-button type="primary" :loading="generating" @click="onGenerate('upgrade')">
            {{ generating ? "打包中…" : "生成升级包" }}
          </el-button>
          <div v-if="generateResult" class="result">
            <el-descriptions :column="1" size="small" border>
              <el-descriptions-item label="版本">{{ generateResult.version }}</el-descriptions-item>
              <el-descriptions-item label="大小">{{ fmtSize(generateResult.zipSize) }}</el-descriptions-item>
              <el-descriptions-item label="位置">{{ generateResult.zipPath }}</el-descriptions-item>
              <el-descriptions-item label="模板任务">{{ generateResult.includeTemplateJobs ? "已带入（可选安装）" : "未带入" }}</el-descriptions-item>
            </el-descriptions>
            <el-button
              v-if="generateResult.version"
              type="primary"
              size="small"
              class="mt"
              @click="onOpenFolder('upgrade', generateResult.version)"
            >打开文件夹</el-button>
          </div>

          <div v-if="workspaceResult" class="result">
            <el-descriptions :column="1" size="small" border>
              <el-descriptions-item label="版本">{{ workspaceResult.version }}</el-descriptions-item>
              <el-descriptions-item label="大小">{{ fmtSize(workspaceResult.zipSize) }}</el-descriptions-item>
              <el-descriptions-item label="位置">{{ workspaceResult.zipPath }}</el-descriptions-item>
            </el-descriptions>
            <el-button
              v-if="workspaceResult.version"
              type="success"
              size="small"
              class="mt"
              @click="onOpenFolder('workspace', workspaceResult.version)"
            >打开文件夹</el-button>
          </div>

          <el-divider />
          <div class="muted">📝 升级说明（docs/releases/v{{ notesVersion || "?" }}.md）</div>
          <el-input
            v-model="notesContent"
            type="textarea"
            :rows="8"
            placeholder="写本版更新内容；保存后随升级包带给同事，并展示在升级结果页的「更新内容」里"
            style="margin-top: 6px; font-family: ui-monospace, monospace; font-size: 12px"
          />
          <div style="margin-top: 8px; display: flex; align-items: center; gap: 8px">
            <el-button size="small" type="primary" :loading="notesSaving" @click="saveReleaseNotes">
              保存升级说明
            </el-button>
            <el-button size="small" @click="loadReleaseNotes()">重新加载</el-button>
            <span v-if="notesSavedAt" class="muted">已保存 {{ notesSavedAt }}</span>
          </div>
          <p class="muted" style="margin-top: 6px">
            保存到 docs/releases/v&lt;版本&gt;.md；生成升级包时自动写入包内「更新说明」，升级方控制台也会展示。
          </p>

          <template v-if="packages.length">
            <el-divider />
            <div class="muted">历史包（升级包 + 纯净工作区包）</div>
            <div v-for="p in packages.slice(0, 10)" :key="p.kind + '-' + p.version" class="pkg-row">
              <span>
                <el-tag
                  size="small"
                  :type="p.kind === 'workspace' ? 'success' : 'primary'"
                  style="margin-right: 6px"
                >{{ p.kind === "workspace" ? "纯净" : "升级" }}</el-tag>
                v{{ p.version }} · {{ fmtSize(p.size) }}
              </span>
              <el-button size="small" @click="onOpenFolder(p.kind, p.version)">打开文件夹</el-button>
            </div>
          </template>
            </el-card>
          </el-col>
        </el-row>
      </el-tab-pane>
      <el-tab-pane
        :label="'冲突处理' + (status?.pendingConflicts ? '（' + status.pendingConflicts + '）' : '')"
        name="conflicts"
      >
        <BaseUpdateConflicts embedded />
      </el-tab-pane>
      <el-tab-pane
        :label="'待确认删除' + (status?.pendingDeletions?.length ? '（' + status.pendingDeletions.length + '）' : '')"
        name="deletions"
      >
        <PendingDeletions
          :pending="status?.pendingDeletions || []"
          :kept="status?.keptFiles || []"
          @changed="loadStatus"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.upgrade-page {
  padding: 4px;
}
.upgrade-page h2 {
  margin: 0 0 4px;
}
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
.head h2 {
  margin-bottom: 4px;
}
.muted {
  color: #909399;
  font-size: 13px;
  line-height: 1.6;
}
.upload-area {
  padding: 14px 6px;
}
.upload-title {
  font-size: 15px;
  color: #303133;
}
.upload-hint {
  font-size: 12px;
  color: #909399;
  margin-top: 6px;
}
.template-jobs-option {
  display: block;
  margin-top: 12px;
}
.option-hint {
  margin: 4px 0 0;
  font-size: 12px;
}
.card-actions {
  margin-top: 12px;
}
.result {
  margin-top: 12px;
}
.mt {
  margin-top: 10px;
}
.pkg-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 13px;
}
</style>
