<script setup>
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import BatchRunnerStatusBar from "./components/batch/BatchRunnerStatusBar.vue";
import RongrongFab from "./components/RongrongFab.vue";
import { useBatchRunnerStatus } from "./composables/useBatchRunnerStatus.js";

const route = useRoute();
const router = useRouter();

const pageTitle = computed(() => route.meta.title || "控制台");
const isCompanion = computed(() => route.path.startsWith("/agent/companion"));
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

const workNav = [
  { path: "/pack/topics", title: "研发任务" },
  {
    title: "定时任务",
    children: [
      { path: "/batch/templates", title: "任务模板" },
      { path: "/batch/jobs", title: "我的任务" },
      { path: "/batch/runs", title: "执行历史" },
      { path: "/batch/supervisor", title: "融融监看" },
    ],
  },
];

const settingsNav = [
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
      { path: "/config/skills", title: "Skills" },
      { path: "/config/platform", title: "平台能力" },
      { path: "/config/systems", title: "系统仓库" },
      { path: "/config/doctor", title: "健康检查" },
    ],
  },
];

const helpNav = [
  { path: "/help/usage", title: "使用说明" },
  { path: "/help/arch", title: "架构图" },
  { path: "/dev.html", title: "开发者中心", external: true },
];

function goNav(item) {
  if (item.external) {
    window.open(item.path, "_blank", "noopener,noreferrer");
    return;
  }
  go(item.path);
}

function isActive(path) {
  if (path === "/pack/topics") return route.path === path || route.path.startsWith("/pack/topics/");
  return route.path === path || route.path.startsWith(path + "/");
}

function go(path) {
  router.push(path);
}
</script>

<template>
  <el-container class="shell">
    <el-aside width="220px" class="aside">
      <div class="brand">
        <span class="brand-logo" aria-label="blend-heart 融核">
          <span class="brand-en">
            <span class="brand-blend">blend</span><span class="brand-sep">-</span><span class="brand-heart">heart</span>
          </span>
          <span class="brand-cn">融核</span>
        </span>
      </div>
      <el-menu :default-active="route.path">
        <el-menu-item index="/agent/companion" :class="{ 'is-active': isActive('/agent/companion') }" @click="go('/agent/companion')">
          融融助手
        </el-menu-item>
        <div class="nav-section">做事</div>
        <el-menu-item index="/pack/topics" :class="{ 'is-active': isActive('/pack/topics') }" @click="go('/pack/topics')">
          研发任务
        </el-menu-item>
        <el-sub-menu index="batch-group">
          <template #title>定时任务</template>
          <el-menu-item
            v-for="c in workNav[1].children"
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
      <el-header class="header">
        <div class="header-row">
          <h2>{{ pageTitle }}</h2>
          <BatchRunnerStatusBar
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
        </div>
      </el-header>
      <el-main class="main" :class="{ 'main--chat': isCompanion }">
        <router-view />
      </el-main>
    </el-container>
    <RongrongFab v-if="!isCompanion" />
  </el-container>
</template>

<style>
html, body, #app { height: 100%; margin: 0; }
.shell { height: 100vh; }
.aside {
  border-right: 1px solid var(--bh-line);
  background:
    linear-gradient(180deg, rgba(255,255,255,0.72), rgba(247,248,252,0.92)),
    radial-gradient(420px 240px at 0% 0%, rgba(34, 211, 238, 0.12), transparent 70%);
  overflow-y: auto;
}
.brand {
  padding: 20px 16px 18px;
  border-bottom: 1px solid transparent;
  position: relative;
}
.brand::after {
  content: "";
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 0;
  height: 2px;
  border-radius: 1px;
  background: var(--bh-heart);
  opacity: 0.7;
}
.brand-logo {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  font-weight: 700;
  line-height: 1.2;
}
.brand-en {
  font-family: var(--bh-font-brand);
  font-size: 15px;
  letter-spacing: 0.08em;
  text-transform: lowercase;
}
.brand-cn {
  font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.18em;
  background: var(--bh-heart);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.brand-blend {
  background: linear-gradient(135deg, #0ea5e9 0%, #14b8c6 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.brand-sep {
  color: #94a3b8;
  font-weight: 600;
  margin: 0 1px;
  opacity: 0.85;
}
.brand-heart {
  background: var(--bh-heart);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.nav-section {
  padding: 16px 20px 6px;
  font-size: 10px;
  font-weight: 650;
  color: var(--bh-ink-soft);
  text-transform: uppercase;
  letter-spacing: 0.14em;
}
.header {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--bh-line);
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(10px);
  min-height: 58px;
  height: auto !important;
  padding: 10px 24px;
}
.header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  width: 100%;
}
.header h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.03em;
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
</style>
