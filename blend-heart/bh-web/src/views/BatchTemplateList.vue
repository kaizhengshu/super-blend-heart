<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { cronHuman } from "../composables/useBatchTopic.js";
import { getBatchTemplates, getWorkTypes, promoteCustomTemplate, copyPlatformTemplateToCustom } from "../api";
import TemplateRelatedJobsDialog from "../components/batch/TemplateRelatedJobsDialog.vue";

const router = useRouter();
const loading = ref(true);
const templates = ref({ platform: [], custom: [] });
const typeTree = ref([]);
const source = ref("platform");
const selectedType = ref("all");
const query = ref("");
const expanded = ref(new Set());
const relatedVisible = ref(false);
const relatedTemplate = ref(null);

const allTypeRows = computed(() => {
  const rows = [];
  const walk = (node, parent = null) => {
    rows.push({ ...node, parentLabel: parent?.label || "" });
    for (const child of node.children || []) walk(child, node);
  };
  for (const group of typeTree.value) walk(group);
  return rows;
});
const typeMap = computed(() => new Map(allTypeRows.value.map((row) => [String(row.id), row])));
const sourceTemplates = computed(() => (source.value === "custom" ? templates.value.custom : templates.value.platform));
const totalTemplates = computed(() => templates.value.platform.length + templates.value.custom.length);
const usedTypes = computed(() => new Set([...templates.value.platform, ...templates.value.custom].map((item) => String(item.type || "other"))).size);

function matchesSelectedType(template) {
  if (selectedType.value === "all") return true;
  const target = String(selectedType.value);
  const id = String(template.type || "other");
  let current = typeMap.value.get(id);
  if (id === target) return true;
  const seen = new Set();
  while (current?.parentId && !seen.has(String(current.id))) {
    seen.add(String(current.id));
    if (String(current.parentId) === target) return true;
    current = typeMap.value.get(String(current.parentId));
  }
  return target === "other" && !typeMap.value.has(id);
}

const visibleTemplates = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return sourceTemplates.value.filter((template) => {
    if (!matchesSelectedType(template)) return false;
    if (!needle) return true;
    return `${template.name || ""} ${template.desc || ""} ${template.prompt || ""}`.toLowerCase().includes(needle);
  });
});

function countForType(id) {
  const target = String(id);
  return sourceTemplates.value.filter((template) => {
    if (String(template.type || "other") === target) return true;
    let current = typeMap.value.get(String(template.type || "other"));
    const seen = new Set();
    while (current?.parentId && !seen.has(String(current.id))) {
      seen.add(String(current.id));
      if (String(current.parentId) === target) return true;
      current = typeMap.value.get(String(current.parentId));
    }
    return target === "other" && !typeMap.value.has(String(template.type || "other"));
  }).length;
}

function sourceCount(kind) { return kind === "custom" ? templates.value.custom.length : templates.value.platform.length; }
function typeLabel(template) {
  const id = String(template?.type || "other");
  const row = typeMap.value.get(id);
  return row?.label || (id === "other" ? "其他" : `其他（${id}）`);
}
function typePath(template) {
  const labels = [];
  let current = typeMap.value.get(String(template?.type || "other"));
  const seen = new Set();
  while (current && !seen.has(String(current.id))) {
    seen.add(String(current.id));
    labels.unshift(current.label);
    current = current.parentId ? typeMap.value.get(String(current.parentId)) : null;
  }
  return labels.length ? labels.join(" / ") : "其他";
}
function templateName(template) {
  const names = { "Code Review": "代码评审", "Unit Test": "单元测试" };
  return names[template.name] || template.name || "未命名模板";
}
function templateKind(template) { return template.kind === "workflow" ? "工作流任务" : "提示词任务"; }
function templateSchedule(template) {
  const schedule = String(template.schedule || "").trim().replace(/\s+/g, " ");
  if (!schedule) return "按需执行";
  return schedule === "* * * * *" ? "每分钟" : cronHuman(schedule);
}
function groupLabel() {
  if (selectedType.value === "all") return "全部模板";
  return typeMap.value.get(String(selectedType.value))?.label || "其他";
}
function groupDescription() {
  if (selectedType.value === "all") return "统一查看底座与自定义模板，按工作分类快速定位。";
  const row = typeMap.value.get(String(selectedType.value));
  return row?.description || (row?.parentId ? `${row.parentLabel}下的模板` : "按工作目标组织模板，减少查找和维护成本。");
}
function toggleGroup(id) {
  const next = new Set(expanded.value);
  if (next.has(id)) next.delete(id); else next.add(id);
  expanded.value = next;
}
function selectType(id) {
  selectedType.value = id;
  const row = typeMap.value.get(String(id));
  if (row?.parentId) expanded.value = new Set([...expanded.value, String(row.parentId)]);
}
function chooseSource(kind) {
  source.value = kind;
  selectedType.value = "all";
  query.value = "";
}
async function load() {
  loading.value = true;
  try {
    const [templateData, typeData] = await Promise.all([getBatchTemplates(), getWorkTypes()]);
    templates.value = { platform: templateData.platform || [], custom: templateData.custom || [] };
    typeTree.value = typeData.tree || templateData.groups || [];
    const firstUsedGroup = typeTree.value.find((group) => countForType(group.id) > 0);
    if (firstUsedGroup) expanded.value = new Set([String(firstUsedGroup.id)]);
  } catch (error) {
    ElMessage.error(error.message || "模板加载失败");
  } finally {
    loading.value = false;
  }
}
function viewDetail(template) { router.push(`/batch/templates/${encodeURIComponent(template.id)}`); }
function viewRelatedJobs(template) { relatedTemplate.value = template; relatedVisible.value = true; }
function editTemplate(template) { router.push(`/batch/templates/${encodeURIComponent(template.id)}/edit`); }
function createJob(template) { router.push({ path: "/batch/jobs/new", query: { fromTemplate: template.id } }); }
function createTemplate() { router.push({ path: "/batch/templates/new", query: source.value === "platform" ? { source: "platform" } : undefined }); }
async function promoteTemplate(template) {
  try {
    const result = await promoteCustomTemplate(template.id);
    ElMessage.success(result.created ? "已升级为底座模板" : "已存在对应的底座模板");
    await load();
  } catch (error) { ElMessage.error(error.message || "升级失败"); }
}
async function copyTemplate(template) {
  try {
    await ElMessageBox.confirm(`确定把模板「${templateName(template)}」复制到我的模板吗？`, "确认复制", { confirmButtonText: "复制", cancelButtonText: "取消", type: "info" });
  } catch { return; }
  try {
    await copyPlatformTemplateToCustom(template.id);
    ElMessage.success("已复制到我的模板");
    await load();
  } catch (error) { ElMessage.error(error.message || "复制失败"); }
}
onMounted(load);
</script>

<template>
  <div v-loading="loading" class="template-page">
    <section class="template-hero">
      <div>
        <h1>任务模板</h1>
      </div>
      <div class="hero-actions">
        <el-button plain @click="router.push('/batch/work-types')">类型维护</el-button>
        <el-button type="primary" @click="createTemplate">新建{{ source === 'platform' ? '底座' : '自定义' }}模板</el-button>
      </div>
    </section>

    <section class="template-layout">
      <main class="template-content">
        <div class="content-head">
          <div class="content-title"><div class="title-line"><h2>{{ groupLabel() }}</h2><div class="source-tabs" aria-label="模板来源"><button :class="{ active: source === 'platform' }" type="button" @click="chooseSource('platform')"><span class="source-dot source-dot--cyan" />底座模板 <b>{{ sourceCount('platform') }}</b></button><button :class="{ active: source === 'custom' }" type="button" @click="chooseSource('custom')"><span class="source-dot source-dot--violet" />我的模板 <b>{{ sourceCount('custom') }}</b></button></div></div></div>
          <div class="template-filters"><el-select v-model="selectedType" class="template-type-select" aria-label="工作分类"><el-option label="全部工作分类" value="all" /><el-option v-for="group in typeTree" :key="group.id" :label="`${group.label}（${countForType(group.id)}）`" :value="group.id" /><el-option label="其他" value="other" /></el-select><el-input v-model="query" clearable placeholder="搜索模板名称或说明" class="template-search" /></div>
        </div>
        <div class="result-hint">共 {{ visibleTemplates.length }} 个模板<span v-if="selectedType !== 'all'"> · 当前分类</span><span v-if="query"> · 搜索结果</span></div>
        <div v-if="visibleTemplates.length" class="template-grid">
          <article v-for="template in visibleTemplates" :key="template.id" class="template-card">
            <div class="template-card__top">
              <span class="template-kind" :title="`模板类型：${typeLabel(template)}`">{{ typeLabel(template) }}</span>
            </div>
            <h3>{{ templateName(template) }}</h3>
            <p class="template-desc">{{ template.desc || '将常用操作封装为可重复执行的任务。' }}</p>
            <p class="template-schedule" :title="template.schedule || '按需执行'">运行时间：{{ templateSchedule(template) }}</p>
            <div class="template-card__actions">
              <el-button text @click="viewDetail(template)">查看</el-button>
              <el-button text @click="viewRelatedJobs(template)">关联任务</el-button>
              <el-button text @click="editTemplate(template)">编辑</el-button>
              <el-button v-if="source === 'custom' && !template.promotedToId" text @click="promoteTemplate(template)">升级为底座模板</el-button>
              <el-button v-if="source === 'platform'" text @click="copyTemplate(template)">复制到我的模板</el-button>
              <el-button type="primary" text @click="createJob(template)">创建任务</el-button>
            </div>
          </article>
        </div>
        <el-empty v-else :description="query ? '没有匹配的模板' : '当前分类暂无模板'" />
      </main>
    </section>
    <TemplateRelatedJobsDialog v-model="relatedVisible" :template="relatedTemplate" />
  </div>
</template>

<style scoped>
.template-page { min-height: 100%; color: var(--bh-ink); }
.template-hero { display:flex; align-items:center; justify-content:space-between; gap:24px; margin-bottom:12px; padding:0 2px; }
.eyebrow,.content-kicker { color:var(--bh-cyan-deep); font-size:11px; font-weight:750; letter-spacing:.12em; text-transform:uppercase; }
.template-hero h1 { margin:0; font-size:28px; letter-spacing:-.05em; }
.template-hero p,.content-head p { margin:0; color:var(--bh-ink-soft); font-size:13px; }
.hero-actions { display:flex; gap:9px; }
.template-stats { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:14px; }
.stat-card { min-height:92px; padding:16px 18px; border:1px solid var(--bh-line); border-radius:14px; background:rgba(255,255,255,.78); box-shadow:var(--bh-shadow-soft); }
.stat-card span,.stat-card small { display:block; color:var(--bh-ink-soft); font-size:12px; }
.stat-card strong { display:block; margin:7px 0 3px; color:var(--bh-ink); font-size:25px; letter-spacing:-.04em; }
.stat-card--accent { border-color:rgba(20,184,198,.28); background:linear-gradient(135deg,rgba(20,184,198,.12),rgba(124,131,247,.08)); }
.source-tabs { display:flex; gap:6px; margin-bottom:14px; padding:4px; width:max-content; border:1px solid var(--bh-line); border-radius:12px; background:rgba(255,255,255,.7); }
.source-tabs button { display:flex; align-items:center; gap:8px; border:0; border-radius:9px; padding:9px 14px; background:transparent; color:var(--bh-ink-soft); font:600 13px var(--bh-font); cursor:pointer; }
.source-tabs button.active { color:var(--bh-ink); background:var(--bh-surface); box-shadow:0 3px 12px rgba(28,36,52,.08); }
.source-tabs b { color:var(--bh-cyan-deep); font-size:12px; }
.source-dot { width:7px; height:7px; border-radius:50%; }.source-dot--cyan{background:var(--bh-cyan)}.source-dot--violet{background:var(--bh-lilac)}
.template-layout { display:block; }
.type-nav { position:sticky; top:16px; padding:12px 9px; border:1px solid var(--bh-line); border-radius:16px; background:rgba(255,255,255,.72); box-shadow:var(--bh-shadow-soft); }
.type-nav__head { display:flex; justify-content:space-between; align-items:center; padding:4px 9px 10px; color:var(--bh-ink); font-weight:700; }.type-nav__head small{color:var(--bh-ink-soft);font-size:11px;font-weight:500}
.type-nav__item,.type-nav__child { display:flex; align-items:center; width:100%; border:0; background:transparent; color:var(--bh-ink-soft); font:600 12px var(--bh-font); text-align:left; cursor:pointer; }
.type-nav__item { gap:8px; min-height:38px; padding:6px 8px; border-radius:10px; }.type-nav__item:hover,.type-nav__child:hover{background:var(--bh-cyan-soft);color:var(--bh-ink)}
.type-nav__item.active,.type-nav__child.active { color:var(--bh-cyan-deep); background:linear-gradient(90deg,rgba(20,184,198,.14),rgba(124,131,247,.1)); }
.type-nav__item b,.type-nav__child b { margin-left:auto; min-width:19px; color:var(--bh-ink-soft); font-size:11px; text-align:right; }.type-nav__item.active b,.type-nav__child.active b{color:var(--bh-cyan-deep)}
.nav-icon { display:inline-grid; place-items:center; width:24px; height:24px; border-radius:8px; background:rgba(124,131,247,.11); color:#646bd8; font-size:11px; font-weight:750; }.nav-icon--all{background:rgba(20,184,198,.12);color:var(--bh-cyan-deep)}
.type-group__row { display:flex; align-items:center; }.type-group__row .type-nav__item{flex:1}.expand-button{width:25px;height:25px;border:0;background:transparent;color:var(--bh-ink-soft);font:700 16px var(--bh-font);cursor:pointer}.expand-button:hover{color:var(--bh-cyan-deep)}
.type-children { margin:1px 0 5px 32px; padding-left:8px; border-left:1px solid var(--bh-line); }.type-nav__child{min-height:31px;padding:4px 8px;font-weight:550}.type-nav__child b{font-weight:550}
.template-content { min-width:0; padding:18px 20px 22px; border:1px solid var(--bh-line); border-radius:16px; background:rgba(255,255,255,.64); box-shadow:var(--bh-shadow-soft); }
.content-head { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:0 0 14px; border-bottom:1px solid var(--bh-line); }.content-head h2{margin:0;font-size:21px;letter-spacing:-.04em}.content-title{flex:0 0 auto}.title-line{display:flex;align-items:center;gap:18px}.source-tabs{margin:0}.template-filters{display:flex;gap:10px;align-items:center;min-width:0}.template-type-select{width:180px}.template-search{width:220px}
.result-hint { margin:14px 0 11px; color:var(--bh-ink-soft); font-size:12px; }.template-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.template-card { display:flex; min-height:190px; flex-direction:column; padding:14px 16px 10px; border:1px solid var(--bh-line); border-radius:14px; background:var(--bh-surface); box-shadow:0 6px 20px rgba(28,36,52,.05); transition:transform 160ms ease,box-shadow 160ms ease,border-color 160ms ease; }.template-card:hover{transform:translateY(-2px);border-color:rgba(20,184,198,.35);box-shadow:0 12px 28px rgba(28,36,52,.09)}
.template-card__top{display:flex;justify-content:space-between;align-items:center;gap:8px}.template-kind{display:inline-flex;align-items:center;min-height:23px;padding:0 8px;border-radius:999px;font-size:11px;font-weight:700}.template-kind{color:var(--bh-ink-soft);background:var(--bh-paper);font-weight:550}
.template-card h3{margin:10px 0 5px;font-size:16px;letter-spacing:-.02em}.template-desc{display:-webkit-box;min-height:0;margin:0 0 8px;overflow:hidden;color:var(--bh-ink-soft);font-size:12px;line-height:1.5;-webkit-box-orient:vertical;-webkit-line-clamp:1}.template-meta{display:flex;align-items:center;gap:10px;margin-top:4px;color:var(--bh-ink);font-size:12px}.meta-label{flex:0 0 50px;color:var(--bh-ink-soft)}.type-path{color:var(--bh-cyan-deep);font-weight:650}.template-card__actions{display:flex;justify-content:flex-end;gap:1px;margin-top:auto;padding-top:7px;border-top:1px solid var(--bh-line)}.template-card__governance{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:2px;margin-top:1px}.template-governance{align-items:center}.review-state{font-size:11px;font-weight:700}.review-state--pending{color:#b7791f}.review-state--rejected{color:#c44b4b}.review-state--published{color:#2b8a5a}.review-state--none{color:var(--bh-ink-soft)}
@media (max-width: 640px){.template-hero{align-items:stretch;flex-direction:column}.hero-actions{width:100%}.hero-actions .el-button{flex:1}.source-tabs{width:100%}.source-tabs button{flex:1;justify-content:center}.content-head{align-items:stretch;flex-direction:column}.title-line{align-items:stretch;flex-direction:column;gap:8px}.template-filters{align-items:stretch;flex-direction:column}.template-type-select,.template-search{width:100%}.template-grid{grid-template-columns:1fr}.template-content{padding:14px}.template-card{min-height:205px}}
.template-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); }
.template-card { min-width: 0; min-height: 148px; padding: 18px 18px 10px; box-shadow: none; }
.template-card:hover { transform: none; box-shadow: 0 4px 14px rgba(28,36,52,.04); }
.template-card h3 { margin: 0 0 8px; }
.template-desc { margin: 0 0 6px; line-height: 1.6; -webkit-line-clamp: 2; }
.template-schedule { margin: 0 0 16px; color: var(--bh-ink-soft); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.template-card__actions { align-items: center; flex-wrap: nowrap; gap: 4px; padding-top: 8px; overflow-x: auto; }
.template-card__actions :deep(.el-button) { flex: 0 0 auto; margin: 0; padding: 8px; font-size: 12px; }
</style>
