<script setup>
import { computed, defineAsyncComponent, ref, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from "vue-router";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import BatchRunnerStatusBar from "./components/batch/BatchRunnerStatusBar.vue";
import { petVisible } from "./features/personal/floatingPet.js";
import { useBatchRunnerStatus } from "./composables/useBatchRunnerStatus.js";
import { mayAutoReload } from "./composables/useAutoReloadGuard.js";
import { getBaseUpdateStatus } from "./api.js";
import NotificationBell from "./components/NotificationBell.vue";
import BrandIdentity from "./components/BrandIdentity.vue";

const RongrongFab = defineAsyncComponent(() => import("./components/RongrongFab.vue"));
const route = useRoute();
const router = useRouter();
let brandClicks = [];
function onBrandClick() {
  const now = Date.now();
  brandClicks = brandClicks.filter((time) => now - time <= 1200);
  brandClicks.push(now);
  if (brandClicks.length === 3) {
    brandClicks = [];
    go("/bh-control-center");
  }
}
// 每次进入控制台默认显示完整侧栏；收起/展开仅作用于当前页面会话。
const asideHidden = ref(false);
const asideOpen = ref(false);
function toggleAside() {
  asideHidden.value = !asideHidden.value;
}
function openAside() {
  asideOpen.value = true;
}
function closeAside() {
  asideOpen.value = false;
}

const pageTitle = computed(() => route.meta.title || "控制台");
const isCompanion = computed(() => route.path.startsWith("/agent/companion"));
const isCanvas = computed(() => route.meta.shell === "canvas" || (route.path.startsWith("/pack/topics/") && route.path.endsWith("/editor")));
const isWorkbench = computed(() => route.meta.shell === "workbench" && String(route.params.id||"").startsWith("wf-"));
// The instance workspaces and the instance list already have their own page title.
const compactHeader = computed(() => isWorkbench.value || route.meta.compactHeader === true);
// On narrow list views the bottom corner belongs to row actions. The same
// companion remains available in the existing mobile menu; no preference changes.
const drawerWidth = window.matchMedia("(max-width: 900px)");
const narrowShell = ref(drawerWidth.matches);
function syncShellWidth(event) { narrowShell.value = event.matches; }
onMounted(() => drawerWidth.addEventListener("change", syncShellWidth));
onBeforeUnmount(() => drawerWidth.removeEventListener("change", syncShellWidth));
const showFloatingPet = computed(() => route.matched.length && petVisible.value && !isCompanion.value && !isCanvas.value &&
  (!narrowShell.value || route.meta.mobileFloatingPet !== false));


// 底座版本变化自动强制刷新（升级后用户/同事打开的控制台都能看到新代码）
let verTimer = null;
let verSig = null;
const versionReloadPending = ref(false);
async function checkBaseVersion() {
  try {
    const s = await getBaseUpdateStatus();
    const sig = `${s.currentVersion}|${s.installedVersion}`;
    if (verSig && verSig !== sig) {
      versionReloadPending.value = !mayAutoReload();
      if (versionReloadPending.value) return;
      const last = Number(sessionStorage.getItem("bh-ver-reload") || 0);
      const now = Date.now();
      if (now - last > 15000) {
        sessionStorage.setItem("bh-ver-reload", String(now));
        // Keep the exact open file, run/attempt and anchor. Those are part of
        // the current workbench route, not disposable cache parameters.
        const target = new URL(window.location.href);
        target.searchParams.set("_t", String(now));
        window.location.replace(target.href);
      }
      return;
    }
    versionReloadPending.value = false;
    verSig = sig;
  } catch {
    /* 控制台重启期间忽略，下一轮再试 */
  }
}
onMounted(() => {
  checkBaseVersion();
  verTimer = setInterval(checkBaseVersion, 20000);
  window.addEventListener("keydown", onShellKeydown);
});
onBeforeUnmount(() => {
  if (verTimer) clearInterval(verTimer);
  window.removeEventListener("keydown", onShellKeydown);
});

function onShellKeydown(event) {
  if (event.key === "Escape") closeAside();
}
const {
  health: batchHealth,
  loading: batchHealthLoading,
  restarting: batchRestarting,
  stopping: batchStopping,
  lastCheckedAt: batchLastCheckedAt,
  refresh: refreshBatchHealth,
  restart: restartBatchOpencodeClient,
  stopClient: stopBatchOpencodeClient,
  disableStub: disableBatchStubClient,
} = useBatchRunnerStatus(ref(true));

import {listDrafts,unreadDrafts} from './workflows/designer/proposals.js'
let proposalTimer
function refreshDraftBadge(){if(!document.hidden)listDrafts().catch(()=>{})}
onMounted(()=>{refreshDraftBadge();proposalTimer=setInterval(refreshDraftBadge,15000)})
onBeforeUnmount(()=>clearInterval(proposalTimer))
const flowNav = [
  { path: "/flows/smart", title: "智能编排" },
  { path: "/flows/templates", title: "编排模板" },
  { path: "/flows/instances", title: "编排实例" },
];

const researchNav = [
  { path: "/topic-wizard", title: "开题向导" },
  { path: "/pack/topics", title: "任务列表" },
];

const scheduleNav = {
  title: "执行调度",
  children: [
    { path: "/batch/templates", title: "任务模板" },
    { path: "/batch/jobs", title: "我的任务" },
    { path: "/batch/runs", title: "执行历史" },
    { path: "/batch/supervisor", title: "融融监看" },
    { path: "/batch/execution-standards", title: "执行规范" },
  ],
};

const settingsNav = [
  { title: "个性化", children: [{ path: "/config/personalization", title: "外观与主题" }] },
  {
    title: "工作方式(Pack)",
    children: [
      { path: "/config/packs", title: "pack列表" },
      { path: "/config/load", title: "加载配置" },
    ],
  },
  {
    title: "环境与能力",
    children: [
      { path: "/config/skills", title: "Skills管理" },
      { path: "/config/platform", title: "平台能力" },
      { path: "/config/systems", title: "系统仓库" },
      { path: "/config/doctor", title: "健康检查" },
      { path: "/config/env", title: "本机环境" },
      { path: "/config/agents-md", title: "AGENTS.md" },
    ],
  },
  {
    title: "日志",
    children: [{ path: "/logs", title: "运行日志" }],
  },
];

const helpNav = [
  { path: "/help/usage", title: "使用说明" },
  { path: "/base-update/upgrade", title: "离线升级" },
  { path: "/help/arch", title: "架构图" },
  { path: "/dev.html", title: "开发者中心", external: true },
];

function goNav(item) {
  if (item.external) {
    window.open(item.path, "_blank", "noopener,noreferrer");
    return;
  }
  closeAside();
  go(item.path);
}

function openOpencode() {
  const url = batchHealth.value?.opencode?.url || "";
  closeAside();
  if (!url) {
    ElMessage.warning("OpenCode 未连接，请先点顶栏「开启链接」");
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

function isActive(path) {
  if (path === "/pack/topics") return route.path === path || route.path.startsWith("/pack/topics/");
  return route.path === path || route.path.startsWith(path + "/");
}

function go(path) {
  closeAside();
  router.push(path);
}
</script>

<template>
  <el-config-provider :locale="zhCn">
  <el-container :class="['shell', { 'shell--editor': isCanvas }]">
    <el-aside v-if="!isCanvas" :width="asideHidden ? '0px' : '232px'" :class="['aside', { 'aside--hidden': asideHidden, 'aside--drawer-open': asideOpen }]">
      <div class="brand">
        <BrandIdentity @activate="onBrandClick" />
      </div>
      <el-menu :default-active="route.path">
        <div class="nav-section">总览</div>
        <el-menu-item index="/agent/companion" :class="{ 'is-active': isActive('/agent/companion') }" @click="go('/agent/companion')">
          融融
        </el-menu-item>
        <el-menu-item index="/dashboard" :class="{ 'is-active': isActive('/dashboard') }" @click="go('/dashboard')">Dashboard</el-menu-item>
        <button type="button" class="nav-action" @click="openOpencode">打开 OC</button>
        <div class="nav-section">研发</div>
        <el-menu-item index="/requirements" :class="{ 'is-active': isActive('/requirements') }" @click="go('/requirements')">需求中心</el-menu-item>
        <el-sub-menu index="flow-group">
          <template #title>流程编排</template>
          <el-menu-item
            v-for="c in flowNav"
            :key="c.path"
            :index="c.path"
            :class="{ 'is-active': isActive(c.path) }"
            @click="go(c.path)"
          >
            {{ c.title }}<span v-if="c.path==='/flows/smart' && unreadDrafts" style="margin-left:auto;font-weight:700;color:var(--bh-primary)">{{unreadDrafts}}</span>
          </el-menu-item>
        </el-sub-menu>
        <el-sub-menu index="research-task-group">
          <template #title>研发任务</template>
          <el-menu-item
            v-for="c in researchNav"
            :key="c.path"
            :index="c.path"
            :class="{ 'is-active': isActive(c.path) }"
            @click="go(c.path)"
          >
            {{ c.title }}
          </el-menu-item>
        </el-sub-menu>
        <el-sub-menu index="batch-group">
          <template #title>{{ scheduleNav.title }}</template>
          <el-menu-item
            v-for="c in scheduleNav.children"
            :key="c.path"
            :index="c.path"
            :class="{ 'is-active': isActive(c.path) }"
            @click="go(c.path)"
          >
            {{ c.title }}
          </el-menu-item>
        </el-sub-menu>

        <div class="nav-section">设置</div>
        <template v-for="(group, gi) in settingsNav" :key="gi">
          <el-sub-menu :index="'settings-' + gi">
            <template #title>{{ group.title }}</template>
            <el-menu-item
              v-for="c in group.children"
              :key="c.path"
              :index="c.path"
              :class="{ 'is-active': isActive(c.path) }"
              @click="go(c.path)"
            >
              {{ c.title }}
            </el-menu-item>
          </el-sub-menu>
        </template>

        <div class="nav-section">帮助</div>
        <el-sub-menu index="help-group">
          <template #title>帮助</template>
          <el-menu-item
            v-for="c in helpNav"
            :key="c.path"
            :index="c.path"
            :class="{ 'is-active': !c.external && isActive(c.path) }"
            @click="goNav(c)"
          >
            {{ c.title }}
          </el-menu-item>
        </el-sub-menu>
      </el-menu>
    </el-aside>
    <el-container>
      <el-header v-if="!isCanvas" :class="['header', {'header--workbench': compactHeader}]">
        <div class="header-row">
          <div class="header-title">
            <button class="mobile-menu-trigger" type="button" aria-label="打开菜单" @click="openAside">菜单</button>
            <div v-if="!compactHeader" class="header-title__copy">
              <span class="header-title__eyebrow">融核 · 智能工作台</span>
              <h2>{{ pageTitle }}</h2>
            </div>
          </div>
          <div class="header-actions">
            <div class="header-utilities">
              <BatchRunnerStatusBar
                :workflow-view="route.path.startsWith('/flows/')"
                :health="batchHealth"
                :loading="batchHealthLoading"
                :restarting="batchRestarting"
                :stopping="batchStopping"
                :last-checked-at="batchLastCheckedAt"
                :on-refresh="refreshBatchHealth"
                :on-restart="restartBatchOpencodeClient"
                :on-stop="stopBatchOpencodeClient"
                :on-disable-stub="disableBatchStubClient"
              />
              <span v-if="!isCompanion" class="header-utilities__divider" aria-hidden="true"></span>
              <NotificationBell v-if="!isCompanion" />
            </div>
          </div>
        </div>
      </el-header>
      <el-main class="main" :class="{ 'main--chat': isCompanion, 'main--editor': isCanvas, 'main--workbench': isWorkbench }">
        <p v-if="versionReloadPending" class="bh-upgrade-notice" role="status">新版已就绪，当前编辑保留；保存后将自动刷新。</p>
        <router-view v-slot="{ Component }">
          <Transition name="bh-route" mode="out-in">
            <component :is="Component" :key="route.path.startsWith('/flows/') ? route.path : route.fullPath" />
          </Transition>
        </router-view>
      </el-main>
    </el-container>
    <button v-if="!isCanvas && asideOpen" class="aside-overlay" type="button" aria-label="关闭菜单" @click="closeAside" />
    <button v-if="!isCanvas" class="aside-toggle" type="button" :aria-label="asideHidden ? '展开菜单' : '收起菜单'" :title="asideHidden ? '展开菜单' : '收起菜单'" @click="toggleAside"><span aria-hidden="true">{{ asideHidden ? '›' : '‹' }}</span></button>
    <RongrongFab v-if="showFloatingPet" />
  </el-container>
  </el-config-provider>
</template>

<style>
html, body, #app { height: 100%; margin: 0; }
.shell { height: 100vh; }
.shell--editor { height: 100vh; }
.aside {
  position: relative;
  border-right: 1px solid var(--bh-line);
  background: var(--bh-surface);
  overflow-y: auto;
  transition: width 0.2s ease;
}
.aside--hidden {
  overflow: visible;
  border-right: 0;
}
.aside--hidden > * {
  visibility: hidden;
  pointer-events: none;
}
.brand {
  display: flex;
  align-items: center;
  min-height: 80px;
  box-sizing: border-box;
  padding: 18px 24px;
  border-bottom: 1px solid var(--bh-line);
}
.nav-section {
  padding: 16px 20px 6px;
  font-size: 10px;
  font-weight: 650;
  color: var(--bh-ink-soft);
  text-transform: uppercase;
  letter-spacing: 0.14em;
}
.nav-action {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: calc(100% - 20px);
  height: 40px;
  margin: 2px 10px;
  padding: 0 20px;
  border: 0;
  border-radius: var(--bh-radius-sm);
  color: var(--el-menu-text-color, #303133);
  background: transparent;
  font-family: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease;
}
.nav-action:hover,
.nav-action:focus-visible {
  color: var(--bh-cyan-deep);
  background: var(--el-menu-hover-bg-color, var(--bh-cyan-soft));
}
.nav-action:focus-visible {
  outline: 2px solid rgba(14, 138, 150, 0.32);
  outline-offset: -2px;
}
.header {
  display: flex;
  align-items: center;
  border-top: 2px solid #29333d;
  border-bottom: 1px solid var(--bh-line);
  background: var(--bh-surface);
  min-height: 68px;
  height: auto !important;
  padding: 10px 28px;
}
.header.header--workbench{min-height:40px;padding:2px 16px}
.header--workbench .header-row{display:flex;justify-content:space-between;gap:4px}
.header--workbench .header-actions{margin-left:auto}
.main.main--workbench{padding:8px 14px 6px;display:flex;flex-direction:column;min-height:0;min-width:0}
.main--workbench > *{flex:1;min-height:0;width:100%}
.main > .bh-upgrade-notice{flex:0 0 auto;margin:0;padding:6px 12px;box-sizing:border-box;
  color:var(--el-text-color-primary);background:var(--el-color-info-light-9);font-size:13px}
.header-row {
  display: flex;
  align-items: center;
  gap: 18px;
  width: 100%;
}
.header-title {
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 0 1 auto;
}
.header-title__copy {
  min-width: 0;
}
.header-title__eyebrow {
  display: block;
  margin-bottom: 2px;
  color: var(--bh-ink-soft);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.14em;
  line-height: 1.2;
  text-transform: uppercase;
}
.header-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-left: auto;
}
.header-utilities {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.header-utilities__divider {
  width: 1px;
  height: 24px;
  background: var(--bh-line);
}
.aside-toggle {
  position: fixed;
  z-index: 10;
  top: 50%;
  left: 220px;
  width: 18px;
  height: 60px;
  padding: 0;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-left: 0;
  border-radius: 0 9px 9px 0;
  color: var(--bh-ink-soft);
  background: var(--bh-surface);
  box-shadow: 3px 0 12px rgba(28, 36, 52, 0.08);
  cursor: pointer;
  transform: translateY(-50%);
  transition: left 0.2s ease, background 0.15s ease, color 0.15s ease;
}
.aside-toggle:hover,
.aside-toggle:focus-visible {
  color: var(--bh-cyan-deep);
  background: var(--bh-surface);
  outline: 2px solid rgba(14, 138, 150, 0.22);
  outline-offset: 2px;
}
.aside-toggle span {
  display: block;
  font-size: 22px;
  line-height: 58px;
}
.aside--hidden ~ .aside-toggle {
  left: 0;
}
.header h2 {
  margin: 0;
  overflow: hidden;
  font-size: 19px;
  font-weight: 650;
  letter-spacing: -0.03em;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}
.main {
  background: transparent;
  padding: 20px 24px 24px;
}
.main--chat {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 8px 16px 10px;
}
.main--chat > * {
  flex: 1;
  min-height: 0;
}
.main--editor {
  height: 100vh;
  min-height: 0;
  overflow: hidden;
  padding: 0;
}

.mobile-menu-trigger,
.aside-overlay {
  display: none;
}

.bh-route-enter-active,
.bh-route-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.bh-route-enter-from,
.bh-route-leave-to { opacity: 0; transform: translateY(6px); }

@media (max-width: 900px) {
  .shell { min-width: 0; }
  .aside { width: 232px !important; max-width: 82vw; position: fixed; inset: 0 auto 0 0; z-index: 30; transform: translateX(-100%); transition: transform 200ms ease; box-shadow: var(--bh-shadow); }
  .aside.aside--drawer-open { transform: translateX(0); }
  .aside--hidden { width: 232px !important; }
  .aside-toggle { display: none; }
  .aside-overlay { display: block; position: fixed; inset: 0; z-index: 20; border: 0; background: rgba(23, 36, 43, 0.34); }
  .header { padding: 10px 16px; }
  .header-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; }
  .header-actions { grid-column: 2; grid-row: 1; margin-left: 0; }
  .main { min-width: 0; padding: 16px; }
  .mobile-menu-trigger { display: inline-flex; align-items: center; justify-content: center; margin-right: 10px; padding: 0 8px; min-height: 30px; border: 1px solid var(--bh-line); border-radius: var(--bh-radius-sm); color: var(--bh-cyan); background: var(--bh-surface); font-size: 12px; cursor: pointer; }
  .mobile-menu-trigger:active { transform: scale(0.98); }
}

@media (max-width: 640px) {
  .header { min-height: 62px; padding: 9px 12px; }
  .header-row { align-items: center; gap: 8px; }
  .header-title__eyebrow { display: none; }
  .header h2 { font-size: 17px; }
  .header-utilities { gap: 8px; }
  .batch-runner-status__inline { min-height: 36px; gap: 7px; padding: 0 9px; border-radius: 9px; font-size: 12px; }
  .batch-runner-status__label--full { display: none; }
  .batch-runner-status__label--compact { display: inline; }
  .batch-runner-status__info-icon { width: 14px; height: 14px; }
  .main { padding: 12px; }
  .main--chat { padding: 8px; }
}
</style>
