<script setup>
import { computed, onMounted, ref } from "vue";
import { getSkillsCatalog } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const loading = ref(true);
const skills = ref([]);
const query = ref("");
const selected = ref(null);

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return skills.value;
  return skills.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      s.path.toLowerCase().includes(q) ||
      s.bucket.includes(q) ||
      (s.description || "").toLowerCase().includes(q),
  );
});

async function load() {
  loading.value = true;
  try {
    const data = await getSkillsCatalog();
    skills.value = data.skills || [];
    selected.value = skills.value[0] || null;
  } finally {
    loading.value = false;
  }
}

function bucketHint(bucket) {
  return config.skills.buckets[bucket] || bucket;
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="skills-layout">
    <ExplainFold :title="config.skills.title" style="grid-column: 1 / -1">
      <p>{{ config.skills.intro }}</p>
      <ul style="margin: 8px 0 0; padding-left: 18px">
        <li v-for="(hint, key) in config.skills.buckets" :key="key">{{ hint }}</li>
      </ul>
    </ExplainFold>

    <aside class="skills-list">
      <el-input v-model="query" placeholder="搜索 name / path / description…" clearable style="margin-bottom: 8px" />
      <div
        v-for="s in filtered"
        :key="s.path"
        :class="['skill-item', { active: selected?.path === s.path }]"
        @click="selected = s"
      >
        <strong>{{ s.name }}</strong>
        <span class="bucket">{{ s.bucket }}</span>
      </div>
    </aside>
    <main v-if="selected" class="skills-detail">
      <h3>{{ selected.name }}</h3>
      <p><el-tag size="small">{{ selected.bucket }}</el-tag></p>
      <p class="bucket-hint">{{ bucketHint(selected.bucket) }}</p>
      <p><code>{{ selected.path }}</code></p>
      <p>{{ selected.description || "—" }}</p>
    </main>
    <el-empty v-else description="选左侧一条查看 SKILL.md 摘要" />
  </div>
</template>

<style scoped>
.skills-layout {
  display: grid;
  grid-template-columns: 280px 1fr;
  gap: 16px;
  min-height: 400px;
}
.skills-list {
  border-right: 1px solid #eee;
  padding-right: 12px;
  overflow: auto;
  max-height: 560px;
}
.skill-item {
  padding: 8px;
  border-radius: 6px;
  cursor: pointer;
  margin-bottom: 4px;
}
.skill-item.active {
  background: var(--el-color-primary-light-9);
}
.bucket {
  font-size: 11px;
  color: #888;
  margin-left: 8px;
}
.bucket-hint {
  font-size: 12px;
  color: #888;
  margin: 4px 0;
}
</style>
