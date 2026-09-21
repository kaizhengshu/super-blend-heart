<script setup>
import { computed, onMounted, ref } from "vue";
import { getSkillMountConfig, getSkillsCatalog, saveSkillMountConfig } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const loading = ref(true);
const saving = ref(false);
const skills = ref([]);
const mounts = ref(null);
const query = ref("");
const selected = ref(null);
const mountError = ref("");
const savedAt = ref("");
const commonText = ref("");
const packCommonText = ref("");

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return skills.value;
  return skills.value.filter(
    (s) =>
      s.name.toLowerCase().includes(q) ||
      (s.displayPath || s.path).toLowerCase().includes(q) ||
      (s.absolutePath || "").toLowerCase().includes(q) ||
      s.bucket.includes(q) ||
      (s.description || "").toLowerCase().includes(q),
  );
});

async function load() {
  loading.value = true;
  try {
    const [data, mountData] = await Promise.all([getSkillsCatalog(), getSkillMountConfig()]);
    skills.value = data.skills || [];
    mounts.value = mountData;
    commonText.value = (mountData.user?.common_skills || []).join("\n");
    packCommonText.value = (mountData.user?.pack_common_skills || []).join("\n");
    selected.value = skills.value[0] || null;
  } catch (error) {
    mountError.value = error?.message || "加载 Skills 配置失败";
  } finally {
    loading.value = false;
  }
}

function bucketHint(bucket) {
  return config.skills.buckets[bucket] || bucket;
}

function parseLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

async function saveMounts() {
  saving.value = true;
  mountError.value = "";
  savedAt.value = "";
  try {
    const data = await saveSkillMountConfig({
      common_skills: parseLines(commonText.value),
      pack_common_skills: parseLines(packCommonText.value),
    });
    mounts.value = data;
    commonText.value = (data.user?.common_skills || []).join("\n");
    packCommonText.value = (data.user?.pack_common_skills || []).join("\n");
    const refreshed = await getSkillsCatalog();
    skills.value = refreshed.skills || [];
    selected.value = skills.value.find((item) => item.path === selected.value?.path) || skills.value[0] || null;
    savedAt.value = new Date().toLocaleTimeString();
  } catch (error) {
    const errors = error?.body?.errors || [];
    mountError.value = errors.length
      ? errors.map((item) => `${item.group}: ${item.path}（${item.error}）`).join("；")
      : error?.message || "保存失败";
  } finally {
    saving.value = false;
  }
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

    <section class="mount-card" style="grid-column: 1 / -1">
      <div class="mount-card-head">
        <div>
          <h3>加载范围与用户追加</h3>
          <p class="mount-note">仓库默认值只读；下面两栏只保存用户追加项，写入 <code>{{ mounts?.userFile || "%USERPROFILE%/.config/blend-heart/skill-mounts.yaml" }}</code>。</p>
        </div>
        <el-button type="primary" :loading="saving" @click="saveMounts">保存用户追加</el-button>
      </div>
      <div class="scope-grid">
        <div class="scope-item">
          <div class="scope-title"><el-tag size="small">common_skills</el-tag> 未选 Pack 也加载</div>
          <p>开题引导和所有已选 Pack 都会使用；适合跨流程通用 Skill。</p>
          <p class="scope-default">默认：{{ mounts?.defaults?.common_skills?.join("、") || "无" }}</p>
          <el-input v-model="commonText" type="textarea" :rows="3" placeholder="每行一个追加目录；支持相对路径或绝对路径" />
        </div>
        <div class="scope-item">
          <div class="scope-title"><el-tag size="small" type="warning">pack_common_skills</el-tag> 选定 Pack 后加载</div>
          <p>只在已选 Pack 的会话中加载；未选 Pack 的开题引导不会加载。</p>
          <p class="scope-default">默认：{{ mounts?.defaults?.pack_common_skills?.join("、") || "无" }}</p>
          <el-input v-model="packCommonText" type="textarea" :rows="3" placeholder="每行一个追加目录；支持相对路径或绝对路径" />
        </div>
      </div>
      <p class="path-note">路径规则：相对路径相对 blend-heart 根目录；绝对路径支持 <code>D:/skills</code>、<code>D:\\skills</code>、UNC 和 POSIX 路径。保存时会检查目录存在且包含至少一个 SKILL.md。</p>
      <el-alert v-if="mountError" type="error" :title="mountError" :closable="false" show-icon />
      <el-alert v-else-if="savedAt" type="success" :title="`已保存（${savedAt}）`" :closable="false" show-icon />
      <div v-if="mounts?.entries?.length" class="mount-status">
        <span class="status-label">当前解析结果</span>
        <el-tag v-for="entry in mounts.entries" :key="`${entry.group}:${entry.path}`" size="small" :type="entry.valid ? 'success' : 'danger'" effect="plain">
          {{ entry.group }} · {{ entry.path }} → {{ entry.valid ? `${entry.skillCount} 个 Skill` : entry.error }}
        </el-tag>
      </div>
    </section>

    <aside class="skills-list">
      <el-input v-model="query" placeholder="搜索 name / path / description…" clearable style="margin-bottom: 8px" />
      <div
        v-for="s in filtered"
        :key="s.id"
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
      <p><code>{{ selected.absolutePath || selected.path }}</code></p>
      <p v-if="selected.absolutePath && selected.absolutePath !== selected.path" class="bucket-hint">配置路径：<code>{{ selected.path }}</code> · 来源：{{ selected.source === "user" ? "用户追加" : "仓库默认" }}</p>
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
.mount-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  padding: 16px;
  background: var(--el-bg-color);
}
.mount-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.mount-card h3 { margin: 0 0 4px; }
.mount-note, .scope-item p, .path-note { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
.scope-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.scope-item { padding: 12px; border-radius: 8px; background: var(--el-fill-color-light); }
.scope-title { font-weight: 600; }
.scope-default { overflow-wrap: anywhere; }
.path-note { margin: 10px 0; }
.mount-status { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }
.status-label { font-size: 12px; color: var(--el-text-color-secondary); }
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
@media (max-width: 760px) {
  .skills-layout { grid-template-columns: 1fr; }
  .skills-list { border-right: 0; border-bottom: 1px solid #eee; padding: 0 0 12px; max-height: 320px; }
  .scope-grid { grid-template-columns: 1fr; }
  .mount-card-head { flex-direction: column; }
}
</style>
