<script setup>
defineProps({
  rel: { type: String, default: "" },
  content: { type: String, default: "" },
  missing: { type: Boolean, default: false },
});
</script>

<template>
  <div class="platform-source">
    <div class="platform-source-head">
      <code>{{ rel || "—" }}</code>
      <el-tag v-if="missing" type="warning" size="small">文件缺失</el-tag>
    </div>
    <pre class="platform-source-pre">{{ missing ? "(缺失)" : content || "(空)" }}</pre>
  </div>
</template>
