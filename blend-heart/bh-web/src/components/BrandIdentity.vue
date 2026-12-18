<script setup>
defineEmits(["activate"]);
</script>

<template>
  <button
    type="button"
    class="brand-identity"
    aria-label="融核智能工作台"
    title="融核智能工作台"
    @click="$emit('activate')"
  >
    <span class="brand-identity__copy" aria-hidden="true">
      <span class="brand-identity__name"><span>融核<span class="brand-identity__owner">智能工作台</span></span></span>
    </span>
  </button>
</template>

<style scoped>
.brand-identity {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  max-width: 100%;
  padding: 0;
  border: 0;
  border-radius: 7px;
  color: var(--bh-ink);
  background: transparent;
  font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
  text-align: left;
  cursor: pointer;
  user-select: none;
}
.brand-identity:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 5px;
}
.brand-identity__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}
.brand-identity__name {
  display: flex;
  align-items: center;
  gap: 12px;
  font-family: "STZhongsong", "Source Han Serif SC", "Noto Serif SC", "SimSun", serif;
  font-size: 27px;
  font-weight: 600;
  letter-spacing: 5px;
  line-height: 1.2;
  color: var(--bh-ink);
}
.brand-identity__owner {
  display: block;
  margin-top: 5px;
  color: var(--bh-ink-soft);
  font-family: "SimSun", "Noto Serif SC", serif;
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 3px;
  line-height: 1.4;
}
</style>
