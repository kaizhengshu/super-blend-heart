<script setup>
import { themes, defaultTheme } from "./core.js";
import { useTheme } from "./theme.js";
const { id, saved, select } = useTheme();
</script>

<template>
  <fieldset>
    <legend>界面风格</legend>
    <p>控制台、融融和流程编排共用所选风格。</p>
    <div class="options">
      <label v-for="item in themes" :key="item.id">
        <input type="radio" name="theme" :value="item.id" :checked="id === item.id" @change="select(item.id)" />
        <span>{{ item.label }}<small>{{ item.description }}</small></span>
        <i :data-bh-theme="item.id" aria-hidden="true"></i>
      </label>
    </div>
    <footer>
      <span role="status">{{ saved ? '选择后立即生效，自动保存在当前浏览器。' : '浏览器无法保存，本次选择仅在当前页面生效。' }}</span>
      <el-button :disabled="id === defaultTheme" @click="select(defaultTheme)">恢复默认</el-button>
    </footer>
  </fieldset>
</template>

<style scoped>
fieldset { margin: 0; min-width: 0; padding: 0; border: 0; }
legend { font-size: 18px; font-weight: 600; }
p, small, footer { color: var(--bh-ink-soft); font-size: 14px; }
.options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; margin: 22px 0; }
label { display: flex; align-items: center; gap: 10px; padding: 18px 12px; border: 1px solid var(--bh-line); border-radius: var(--bh-radius-sm); cursor: pointer; }
label:has(:checked) { background: var(--bh-primary-soft); border-color: var(--bh-primary-deep); }
label:focus-within { outline: 2px solid var(--bh-focus); outline-offset: 2px; }
input { accent-color: var(--bh-primary-deep); }
small { display: block; margin-top: 5px; font-size: 13px; }
i { margin-left: auto; width: 24px; height: 24px; border-radius: 50%; background: var(--bh-heart); }
footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
</style>
