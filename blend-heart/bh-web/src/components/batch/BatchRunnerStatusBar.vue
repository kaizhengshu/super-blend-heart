<script setup>
import { computed, ref } from "vue";
import { InfoFilled } from "@element-plus/icons-vue";
import { batch } from "../../copy/consoleHelp.js";
import { formatBeijingTime } from "../../utils/beijingTime.js";
import TrafficLight from "./TrafficLight.vue";

const props = defineProps({
  health: { type: Object, default: null },
  workflowView: Boolean,
  loading: { type: Boolean, default: false },
  restarting: { type: Boolean, default: false },
  stopping: { type: Boolean, default: false },
  lastCheckedAt: { type: Number, default: null },
  onRefresh: { type: Function, required: true },
  onRestart: { type: Function, default: null },
  onStop: { type: Function, default: null },
  onDisableStub: { type: Function, default: null },
});

const popoverOpen = ref(false);
const actionBusy = ref(false);

const isStub = computed(() => props.health?.batch?.stub === true);

const mode = computed(() => {
  if (props.restarting || props.stopping) return "loading";
  if (props.loading && !props.health) return "loading";
  if (props.loading) return "loading";
  if (!props.health) return "loading";
  if (isStub.value) return "stub";
  if (props.health.opencode?.ok === true) return "ok";
  return "down";
});

const isConnected = computed(() => mode.value === "ok");

const statusLabel = computed(() => {
  const rs = batch.runnerStatus;
  if (mode.value === "loading") {
    if (props.restarting) return rs.statusStarting;
    if (props.stopping) return rs.statusStopping;
    return rs.statusChecking;
  }
  if (mode.value === "stub") return rs.statusStub;
  if (mode.value === "ok") return rs.statusConnected;
  return rs.statusDisconnected;
});

const displayStatus = computed(() =>
  props.workflowView ? statusLabel.value.replace("OpenCode", "执行器") : statusLabel.value,
);

const compactStatusLabel = computed(() => {
  if (mode.value === "loading") return "检查中";
  if (mode.value === "stub") return "模拟";
  if (mode.value === "ok") return "已连接";
  return "未连接";
});

const opencodeUrl = computed(() => props.health?.opencode?.url || "");
const portLabel = computed(() => {
  const p = props.health?.opencode?.port;
  if (p) return String(p);
  if (!opencodeUrl.value) return "—";
  try {
    return new URL(opencodeUrl.value).port || "—";
  } catch {
    return "—";
  }
});
const versionLabel = computed(() => props.health?.opencode?.version || "");
const managedPid = computed(() => props.health?.opencode?.pid || null);
const lastCheckedLabel = computed(() => formatRelative(props.lastCheckedAt));
const errorText = computed(() => props.health?.opencode?.error || "—");

const canStop = computed(() => !isStub.value && isConnected.value && !!props.onStop);
const canStart = computed(() => !isStub.value && !!props.onRestart && !props.restarting);
const canDisableStub = computed(() => isStub.value && !!props.onDisableStub && !actionBusy.value);

function formatRelative(ts) {
  if (!ts) return "—";
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 5) return "刚刚";
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  return formatBeijingTime(ts);
}

async function runAction(fn) {
  if (!fn || actionBusy.value) return;
  actionBusy.value = true;
  try {
    await fn();
  } finally {
    actionBusy.value = false;
  }
}

async function handleRefresh() {
  await runAction(() => props.onRefresh());
}

async function handleRestart() {
  if (!props.onRestart) return;
  await runAction(async () => {
    try {
      // 开启前先做一次真实模型往返检测；已通则不重复拉起。
      const checked = await props.onRefresh();
      if (checked?.opencode?.ok === true && checked?.opencode?.modelVerified === true) {
        ElMessage.info("OpenCode 链接已正常，无需重复开启");
        return;
      }
      await props.onRestart();
      ElMessage.success("已开启 OpenCode 链接");
    } catch (e) {
      ElMessage.error(e?.message || "开启失败");
    }
  });
}

async function handleStop() {
  if (!props.onStop) return;
  await runAction(async () => {
    try {
      await props.onStop();
      ElMessage.success("已关闭 OpenCode 链接");
    } catch (e) {
      ElMessage.error(e?.message || "关闭失败");
    }
  });
}

async function handleDisableStub() {
  if (!props.onDisableStub) return;
  await runAction(async () => {
    try {
      await props.onDisableStub();
      ElMessage.success("已关闭模拟，切换为实连模式");
    } catch (e) {
      ElMessage.error(e?.message || "关闭模拟失败");
    }
  });
}
</script>

<template>
  <div class="batch-runner-status">
    <el-popover v-model:visible="popoverOpen" placement="bottom-end" :width="320" trigger="click">
      <template #reference>
        <button
          type="button"
          class="batch-runner-status__inline"
          :class="`batch-runner-status__inline--${mode}`"
          :title="batch.runnerStatus.detailButton"
          :aria-label="`${displayStatus}，打开连接详情`"
          :aria-expanded="popoverOpen"
          aria-haspopup="dialog"
        >
          <TrafficLight :state="mode" />
          <span class="batch-runner-status__label">
            <span class="batch-runner-status__label--full">{{ displayStatus }}</span>
            <span class="batch-runner-status__label--compact">{{ compactStatusLabel }}</span>
          </span>
          <InfoFilled class="batch-runner-status__info-icon" aria-hidden="true" />
        </button>
      </template>

      <div class="batch-runner-status__popover">
        <div class="batch-runner-status__popover-head">
          <TrafficLight :state="mode" />
          <span class="batch-runner-status__popover-title">{{ displayStatus }}</span>
        </div>

        <dl class="batch-runner-status__dl">
          <dt>控制台模式</dt>
          <dd>{{ isStub ? "模拟 stub" : "实连 live" }}</dd>
          <template v-if="!isStub">
            <dt>连接地址</dt>
            <dd><code>{{ opencodeUrl || "—" }}</code></dd>
            <dt>端口</dt>
            <dd>{{ portLabel }}</dd>
            <dt v-if="managedPid">进程</dt>
            <dd v-if="managedPid">pid {{ managedPid }}</dd>
            <dt v-if="versionLabel">版本</dt>
            <dd v-if="versionLabel">{{ versionLabel }}</dd>
            <dt v-if="mode === 'down'">错误</dt>
            <dd v-if="mode === 'down'" class="batch-runner-status__error">{{ errorText }}</dd>
          </template>
          <dt>上次检测</dt>
          <dd>{{ lastCheckedLabel }}</dd>
        </dl>

        <p class="batch-runner-status__hint">{{ batch.runnerStatus.popoverSharedHint }}</p>
        <p v-if="isStub" class="batch-runner-status__hint">{{ batch.runnerStatus.popoverStubIntro }}</p>

        <div v-if="isStub" class="batch-runner-status__actions">
          <button
            type="button"
            class="batch-runner-status__action batch-runner-status__action--primary"
            :disabled="!canDisableStub"
            @click="handleDisableStub"
          >
            关闭模拟
          </button>
        </div>

        <div v-if="!isStub" class="batch-runner-status__actions">
          <button
            type="button"
            class="batch-runner-status__action"
            :disabled="!canStop || actionBusy"
            @click="handleStop"
          >
            {{ batch.runnerStatus.actionStop }}
          </button>
          <button
            type="button"
            class="batch-runner-status__action"
            :disabled="!canStart || actionBusy"
            @click="handleRestart"
          >
            {{ batch.runnerStatus.actionStart }}
          </button>
          <button
            type="button"
            class="batch-runner-status__action"
            :disabled="actionBusy || loading"
            @click="handleRefresh"
          >
            {{ batch.runnerStatus.actionCheck }}
          </button>
        </div>
      </div>
    </el-popover>
  </div>
</template>
