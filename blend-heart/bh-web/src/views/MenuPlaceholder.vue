<script setup>
import { computed } from "vue";
import { useRoute } from "vue-router";

const route = useRoute();
const title = computed(() => route.meta.title || "功能");
const description = computed(
  () => route.meta.placeholder || "该入口已还原，页面能力尚未接入；当前仅保留菜单与导航位置。",
);
</script>

<template>
  <section class="menu-placeholder">
    <span class="menu-placeholder__eyebrow">菜单已还原</span>
    <h1>{{ title }}</h1>
    <p>{{ description }}</p>
    <span class="menu-placeholder__hint">页面能力待后续接入</span>
  </section>
</template>

<style scoped>
.menu-placeholder {
  max-width: 720px;
  padding: 28px 30px;
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  box-shadow: var(--bh-shadow-soft);
}

.menu-placeholder__eyebrow {
  display: inline-flex;
  align-items: center;
  margin-bottom: 12px;
  padding: 3px 9px;
  border: 1px solid rgba(14, 138, 150, 0.18);
  border-radius: 999px;
  color: var(--bh-cyan-deep);
  background: var(--bh-cyan-soft);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.04em;
}

.menu-placeholder h1 {
  margin: 0 0 10px;
  color: var(--bh-ink);
  font-size: 24px;
  letter-spacing: -0.03em;
}

.menu-placeholder p {
  margin: 0 0 18px;
  color: var(--bh-ink-soft);
  font-size: 13px;
  line-height: 1.75;
}

.menu-placeholder__hint {
  display: inline-flex;
  padding: 5px 10px;
  border: 1px solid var(--bh-line);
  border-radius: 8px;
  color: var(--bh-ink-soft);
  background: var(--bh-paper);
  font-size: 12px;
}
</style>
