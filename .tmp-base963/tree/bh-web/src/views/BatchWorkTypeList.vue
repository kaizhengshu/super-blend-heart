<script setup>
import { computed, onMounted, ref } from "vue";
import { createWorkType, deleteWorkType, getWorkTypes, updateWorkType } from "../api";

const loading = ref(true);
const saving = ref(false);
const types = ref([]);
const tree = ref([]);
const dialogVisible = ref(false);
const editing = ref(null);
const form = ref({ label: "", parentId: "", description: "", enabled: true });

const customTypes = computed(() => types.value.filter((type) => type.source === "custom"));
const boundTypes = computed(() => types.value.filter((type) => Number(type.usage?.total || 0) > 0));
const parentOptions = computed(() => types.value.filter((type) => !editing.value || String(type.id) !== String(editing.value.id)));

function flatten(nodes, result = []) {
  for (const node of nodes || []) { result.push(node); flatten(node.children, result); }
  return result;
}
function groupRows(group) {
  const rows = [];
  const walk = (node, depth) => {
    rows.push({ ...node, depth });
    for (const child of node.children || []) walk(child, depth + 1);
  };
  walk(group, 0);
  return rows;
}
function usageText(type) {
  const usage = type.usage || {};
  return usage.total ? `${usage.total} 处绑定` : "未使用";
}
function usageDetail(type) {
  const usage = type.usage || {};
  const parts = [];
  if (usage.templates) parts.push(`${usage.templates} 个模板`);
  if (usage.jobs) parts.push(`${usage.jobs} 个任务`);
  if (usage.runs) parts.push(`${usage.runs} 条历史记录`);
  if (usage.messages) parts.push(`${usage.messages} 条消息`);
  return parts.join("、") || "暂无绑定";
}
function isCustom(type) { return type.source === "custom"; }
function isProtected(type) { return String(type.id) === "other" || !isCustom(type); }
function parentLabel(type) { return type.parentId ? (types.value.find((item) => String(item.id) === String(type.parentId))?.label || "—") : "一级分类"; }
function openCreate() {
  editing.value = null;
  form.value = { label: "", parentId: "", description: "", enabled: true };
  dialogVisible.value = true;
}
function openEdit(type) {
  if (!isCustom(type)) return;
  editing.value = type;
  form.value = { label: type.label || "", parentId: type.parentId || "", description: type.description || "", enabled: type.enabled !== false };
  dialogVisible.value = true;
}
async function save() {
  if (!form.value.label.trim()) { ElMessage.warning("请填写类型名称"); return; }
  saving.value = true;
  try {
    const payload = { label: form.value.label.trim(), parentId: form.value.parentId || null, description: form.value.description.trim(), enabled: form.value.enabled };
    if (editing.value) await updateWorkType(editing.value.id, payload);
    else await createWorkType(payload);
    ElMessage.success(editing.value ? "类型已更新" : "类型已新增");
    dialogVisible.value = false;
    await load();
  } catch (error) { ElMessage.error(error.message || "保存失败"); }
  finally { saving.value = false; }
}
async function remove(type) {
  if (isProtected(type)) { ElMessage.warning("内置类型和“其他”不能删除"); return; }
  const detail = usageDetail(type);
  if (Number(type.usage?.total || 0) > 0) { ElMessage.warning(`${type.label}已有${detail}，不能删除`); return; }
  try { await ElMessageBox.confirm(`确认删除类型“${type.label}”？删除后不可恢复。`, "删除工作类型", { type: "warning" }); }
  catch { return; }
  try { await deleteWorkType(type.id); ElMessage.success("类型已删除"); await load(); }
  catch (error) {
    const usage = error.body?.usage;
    if (error.body?.error === "type_in_use" && usage) ElMessage.warning(`${type.label}已有${usageDetail({ usage })}，不能删除`);
    else ElMessage.error(error.message || "删除失败");
  }
}
async function load() {
  loading.value = true;
  try {
    const data = await getWorkTypes();
    types.value = data.types || flatten(data.tree || []);
    tree.value = data.tree || [];
  } catch (error) { ElMessage.error(error.message || "类型加载失败"); }
  finally { loading.value = false; }
}
onMounted(load);
</script>

<template>
  <div v-loading="loading" class="work-type-page">
    <section class="work-type-hero">
      <div><div class="eyebrow">任务编排中心</div><h1>工作类型维护</h1><p>管理模板、任务、消息和执行历史共用的分类目录。</p></div>
      <el-button type="primary" @click="openCreate">新增类型</el-button>
    </section>

    <section class="type-stats">
      <div class="type-stat type-stat--accent"><span>全部类型</span><strong>{{ types.length }}</strong><small>一级分类与子类型</small></div>
      <div class="type-stat"><span>内置类型</span><strong>{{ types.length - customTypes.length }}</strong><small>随底座版本维护</small></div>
      <div class="type-stat"><span>自定义类型</span><strong>{{ customTypes.length }}</strong><small>只保存在本机控制面</small></div>
      <div class="type-stat"><span>已绑定类型</span><strong>{{ boundTypes.length }}</strong><small>有引用时不可删除</small></div>
    </section>

    <el-alert class="type-tip" type="info" :closable="false" show-icon>
      内置类型和“其他”用于保证升级及旧数据兼容；新增类型不会修改底座注册表，类型标识也不会因改名而变化。
    </el-alert>

    <section v-for="group in tree" :key="group.id" class="type-section">
      <div class="type-section__head"><div><span class="section-mark">{{ group.label.slice(0, 1) }}</span><span class="section-title">{{ group.label }}</span><span class="section-sub">{{ group.children?.length || 0 }} 个子类型 · {{ usageText(group) }}</span></div><el-tag v-if="group.source === 'custom'" size="small" effect="plain">自定义</el-tag><el-tag v-else size="small" effect="plain" type="info">内置</el-tag></div>
      <div class="type-table">
        <div v-for="type in groupRows(group)" :key="type.id" class="type-row" :class="{ 'is-parent': !type.parentId }">
          <div class="type-name" :style="{ paddingLeft: `${type.depth * 18}px` }"><span v-if="type.parentId" class="branch-mark">└</span><span>{{ type.label }}</span><small v-if="type.description">{{ type.description }}</small></div>
          <div class="type-level">{{ type.parentId ? '子类型' : '一级分类' }}</div>
          <div class="type-source"><el-tag size="small" :type="isCustom(type) ? '' : 'info'" effect="plain">{{ isCustom(type) ? '自定义' : '内置' }}</el-tag></div>
          <div :class="['type-usage', { 'has-usage': Number(type.usage?.total || 0) > 0 }]">{{ usageText(type) }}<small v-if="Number(type.usage?.total || 0) > 0">{{ usageDetail(type) }}</small></div>
          <div class="type-status"><span :class="['status-dot', type.enabled === false ? 'is-off' : 'is-on']" />{{ type.enabled === false ? '已停用' : '启用中' }}</div>
          <div class="type-actions"><el-button v-if="isCustom(type)" link type="primary" @click="openEdit(type)">编辑</el-button><el-button v-if="isCustom(type)" link type="danger" :disabled="Number(type.usage?.total || 0) > 0 || (type.children || []).length > 0" @click="remove(type)">删除</el-button><span v-else class="locked-note">{{ String(type.id) === 'other' ? '兼容保留' : '底座内置' }}</span></div>
        </div>
      </div>
    </section>

    <el-empty v-if="!loading && !tree.length" description="暂无工作类型" />

    <el-dialog v-model="dialogVisible" :title="editing ? '编辑工作类型' : '新增工作类型'" width="480px" destroy-on-close>
      <el-form label-position="top" @submit.prevent="save">
        <el-form-item label="类型名称" required><el-input v-model="form.label" maxlength="30" show-word-limit placeholder="例如：客户成功" /></el-form-item>
        <el-form-item label="上级分类"><el-select v-model="form.parentId" clearable placeholder="不选择则作为一级分类" style="width:100%"><el-option v-for="type in parentOptions" :key="type.id" :label="`${type.parentId ? '　└ ' : ''}${type.label}`" :value="type.id" /></el-select></el-form-item>
        <el-form-item label="说明"><el-input v-model="form.description" maxlength="80" show-word-limit type="textarea" :rows="3" placeholder="描述这个分类适合放什么任务" /></el-form-item>
        <el-form-item label="状态"><el-switch v-model="form.enabled" active-text="启用" inactive-text="停用" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="dialogVisible = false">取消</el-button><el-button type="primary" :loading="saving" @click="save">保存</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.work-type-page{min-height:100%;color:var(--bh-ink)}.work-type-hero{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-bottom:20px;padding:4px 2px}.eyebrow{color:var(--bh-cyan-deep);font-size:11px;font-weight:750;letter-spacing:.12em}.work-type-hero h1{margin:5px 0 8px;font-size:30px;letter-spacing:-.05em}.work-type-hero p{margin:0;color:var(--bh-ink-soft);font-size:13px}.type-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.type-stat{min-height:88px;padding:16px 18px;border:1px solid var(--bh-line);border-radius:14px;background:rgba(255,255,255,.78);box-shadow:var(--bh-shadow-soft)}.type-stat span,.type-stat small{display:block;color:var(--bh-ink-soft);font-size:12px}.type-stat strong{display:block;margin:7px 0 3px;font-size:25px;letter-spacing:-.04em}.type-stat--accent{border-color:rgba(20,184,198,.28);background:linear-gradient(135deg,rgba(20,184,198,.12),rgba(124,131,247,.08))}.type-tip{margin-bottom:16px}.type-section{margin-bottom:16px;overflow:hidden;border:1px solid var(--bh-line);border-radius:16px;background:rgba(255,255,255,.68);box-shadow:var(--bh-shadow-soft)}.type-section__head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--bh-line)}.section-mark{display:inline-grid;place-items:center;width:27px;height:27px;margin-right:9px;border-radius:9px;background:var(--bh-cyan-soft);color:var(--bh-cyan-deep);font-size:12px;font-weight:750}.section-title{font-size:15px;font-weight:750}.section-sub{margin-left:10px;color:var(--bh-ink-soft);font-size:11px}.type-table{padding:4px 10px 9px}.type-row{display:grid;grid-template-columns:minmax(160px,1.4fr) 90px 78px minmax(120px,1fr) 90px minmax(118px,.8fr);align-items:center;gap:10px;min-height:52px;padding:4px 7px;border-bottom:1px solid rgba(28,36,52,.055);font-size:12px}.type-row:last-child{border-bottom:0}.type-row:hover{background:rgba(20,184,198,.035)}.type-row.is-parent{min-height:58px}.type-name{display:flex;align-items:center;gap:7px;font-weight:650}.type-name small{display:block;max-width:170px;overflow:hidden;color:var(--bh-ink-soft);font-size:11px;font-weight:450;text-overflow:ellipsis;white-space:nowrap}.branch-mark{color:var(--bh-cyan);font-size:16px}.type-level,.type-status{color:var(--bh-ink-soft)}.type-usage{color:var(--bh-ink-soft)}.type-usage.has-usage{color:var(--bh-warning);font-weight:650}.type-usage small{display:block;margin-top:2px;color:var(--bh-ink-soft);font-size:10px;font-weight:450}.type-actions{display:flex;justify-content:flex-end;align-items:center;gap:2px}.locked-note{color:var(--bh-ink-soft);font-size:11px}.status-dot{display:inline-block;width:7px;height:7px;margin-right:5px;border-radius:50%;background:var(--bh-success)}.status-dot.is-off{background:#a5adbb}.type-actions :deep(.is-disabled){opacity:.45}@media(max-width:900px){.type-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.type-row{grid-template-columns:minmax(150px,1fr) 76px minmax(110px,1fr) minmax(105px,.8fr);}.type-level,.type-source{display:none}}@media(max-width:620px){.work-type-hero{align-items:stretch;flex-direction:column}.work-type-hero .el-button{width:100%}.type-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.type-section{overflow:auto}.type-section__head{min-width:580px}.type-table{min-width:680px}.type-tip{font-size:12px}}
</style>
