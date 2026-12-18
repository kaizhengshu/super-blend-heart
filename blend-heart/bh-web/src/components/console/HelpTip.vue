<script setup>
import { computed, onBeforeUnmount, ref, useSlots, watch } from "vue";

const props = defineProps({
  /** 说明正文（HTML 字符串）；不传时使用默认插槽 */
  html: { type: String, default: "" },
  /** 浮层标题 */
  title: { type: String, default: "" },
  /** 用于生成无障碍标签的字段名，如「任务包」 */
  label: { type: String, default: "" },
  placement: { type: String, default: "top-start" },
  width: { type: String, default: "min(360px, calc(100vw - 48px))" },
});

const slots = useSlots();
const visible = ref(false);
const triggerRef = ref(null);
const resolvedPlacement = ref(props.placement);
const hasContent = computed(() => Boolean(props.html) || Boolean(slots.default?.()));
const ariaLabel = computed(() => `查看${props.label ? `「${props.label}」` : ""}说明`);

// 控制台内容区是可滚动容器，浮层按触发点当下位置选择向上/向下，保证完整可见。
function updatePlacement() {
  const el = triggerRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const base = String(props.placement || "top-start");
  if (!base.startsWith("top") && !base.startsWith("bottom")) return;
  const side = base.startsWith("bottom") ? "bottom" : "top";
  const align = base.endsWith("-end") ? "-end" : base.endsWith("-start") ? "-start" : "";
  const spaceTop = rect.top;
  const spaceBottom = window.innerHeight - rect.bottom;
  const preferBottom = side === "bottom";
  const flip = preferBottom ? spaceTop > spaceBottom : spaceBottom > spaceTop;
  resolvedPlacement.value = (flip ? (preferBottom ? "top" : "bottom") : side) + align;
}

function onKeydown(event) {
  if (event.key === "Escape") visible.value = false;
}

watch(visible, (open) => {
  if (open) document.addEventListener("keydown", onKeydown);
  else document.removeEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => document.removeEventListener("keydown", onKeydown));
</script>

<template>
  <el-popover
    v-if="hasContent"
    v-model:visible="visible"
    trigger="click"
    :placement="resolvedPlacement"
    :width="width"
    :show-arrow="false"
    :persistent="false"
    strategy="fixed"
    :fallback-placements="['top-start', 'bottom-start', 'top', 'bottom']"
    popper-class="bh-help-popper"
  >
    <template #reference>
      <button
        ref="triggerRef"
        type="button"
        class="bh-help-trigger"
        :aria-label="ariaLabel"
        :title="ariaLabel"
        :aria-expanded="visible"
        aria-haspopup="dialog"
        @click.capture="updatePlacement"
      >
        <span aria-hidden="true">?</span>
      </button>
    </template>
    <div class="bh-help-content">
      <p v-if="title" class="bh-help-title">{{ title }}</p>
      <div v-if="html" v-html="html" />
      <slot v-else />
    </div>
  </el-popover>
</template>
