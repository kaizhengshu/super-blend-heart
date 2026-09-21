<script setup>
import { nextTick, onMounted, reactive, ref } from "vue";
import {
  createSystem,
  deleteSystem,
  getSystemsConfig,
  importSystemsDirectory,
  previewSystemsDirectory,
  updateSystem,
} from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import FieldHint from "../components/console/FieldHint.vue";
import MarkdownBody from "../components/MarkdownBody.vue";

const loading = ref(true);
const saving = ref(false);
const data = ref(null);
const rows = ref([]);
const dialogVisible = ref(false);
const importVisible = ref(false);
const analyzing = ref(false);
const importing = ref(false);
const previewResult = ref(null);
const selectedProjects = ref([]);
const previewTable = ref(null);
const editing = ref(false);
const form = reactive({ id: "", originalId: "", path: "", guide: "" });
const importForm = reactive({ sourcePath: "" });

function openImport() {
  importForm.sourcePath = "";
  previewResult.value = null;
  selectedProjects.value = [];
  importVisible.value = true;
}

function resetPreview() {
  previewResult.value = null;
  selectedProjects.value = [];
}

function onProjectSelectionChange(selection) {
  selectedProjects.value = selection;
}

function normalizePreviewId(name) {
  return String(name || "").normalize("NFKD").replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^[^a-z]+/, "");
}

function updateProjectId(row, id) {
  row.id = normalizePreviewId(id);
  row.status = !row.id ? "invalid" : previewResult.value.existingIds.includes(row.id) ? "existing" : "new";
}

async function load() {
  loading.value = true;
  try {
    data.value = await getSystemsConfig();
    rows.value = (data.value.rows || []).map((r) => ({ ...r }));
  } finally {
    loading.value = false;
  }
}

function openAdd() {
  editing.value = false;
  form.id = "";
  form.originalId = "";
  form.path = "";
  form.guide = "";
  dialogVisible.value = true;
}

function openEdit(row) {
  editing.value = true;
  form.originalId = row.id;
  form.id = row.id;
  form.path = row.path === "-" ? "" : row.path;
  form.guide = row.guide === "-" ? "" : row.guide;
  dialogVisible.value = true;
}

function validateForm() {
  if (!form.id.trim()) {
    ElMessage.warning("请填写系统 ID");
    return false;
  }
  if (!/^[a-z][a-z0-9-]*$/.test(form.id.trim())) {
    ElMessage.warning(config.systems.idHint);
    return false;
  }
  if (!form.path.trim()) {
    ElMessage.warning("请填写路径");
    return false;
  }
  return true;
}

async function saveRow() {
  if (!validateForm()) return;
  saving.value = true;
  try {
    const payload = {
      id: form.id.trim(),
      path: form.path.trim(),
      guide: form.guide.trim() || "-",
    };
    if (editing.value) {
      await updateSystem(form.originalId, payload);
    } else {
      await createSystem(payload);
    }
    ElMessage.success(config.systems.saved);
    dialogVisible.value = false;
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

function importErrorMessage(e) {
  const messages = {
    source_path_required: "请填写绝对目录",
    absolute_path_required: "必须填写本机绝对目录，如 D:/work/all-projects",
    directory_not_found: "目录不存在，请检查路径",
    not_a_directory: "填写的路径不是目录",
    directory_unreadable: "目录无法读取，请检查访问权限",
    no_projects_found: "该目录下没有可导入的一级子文件夹",
    no_projects_selected: "请至少勾选一个项目",
    unknown_project_ids: "目录内容已变化，请重新分析后再导入",
    unknown_project_folders: "目录内容已变化，请重新分析后再导入",
    invalid_system_id: "存在无效系统 ID，请修改后再导入",
    duplicate_selected_ids: "所选项目生成了相同的系统 ID，请修改名称后再导入",
  };
  return messages[e.body?.error] || e.message;
}

async function analyzeDirectory() {
  const sourcePath = importForm.sourcePath.trim();
  if (!sourcePath) {
    ElMessage.warning("请填写绝对目录");
    return;
  }
  analyzing.value = true;
  previewResult.value = null;
  selectedProjects.value = [];
  try {
    previewResult.value = await previewSystemsDirectory(sourcePath);
    await nextTick();
    previewTable.value?.toggleAllSelection();
  } catch (e) {
    ElMessage.error(importErrorMessage(e));
  } finally {
    analyzing.value = false;
  }
}

async function confirmImport() {
  if (!selectedProjects.value.length) {
    ElMessage.warning("请至少勾选一个项目");
    return;
  }
  if (selectedProjects.value.some((project) => !project.id)) {
    ElMessage.warning("所选项目中有无效名称，请修改后再导入");
    return;
  }
  const ids = selectedProjects.value.map((project) => project.id);
  if (new Set(ids).size !== ids.length) {
    ElMessage.warning("所选项目存在相同系统 ID，请修改名称后再导入");
    return;
  }
  importing.value = true;
  try {
    const result = await importSystemsDirectory(
      importForm.sourcePath.trim(),
      selectedProjects.value.map((project) => ({ folderName: project.folderName, id: project.id })),
    );
    ElMessage.success(`导入完成：新增 ${result.added.length}，合并 ${result.merged.length}`);
    importVisible.value = false;
    await load();
  } catch (e) {
    ElMessage.error(importErrorMessage(e));
    if (e.body?.error === "unknown_project_ids") resetPreview();
  } finally {
    importing.value = false;
  }
}

async function removeRow(row) {
  try {
    await ElMessageBox.confirm(
      config.systems.deleteConfirmMessage(row.id),
      config.systems.deleteConfirmTitle,
      {
        type: "warning",
        confirmButtonText: config.systems.deleteOk,
        cancelButtonText: config.systems.deleteCancel,
      },
    );
  } catch {
    return;
  }
  try {
    await deleteSystem(row.id);
    ElMessage.success(config.systems.deleted);
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.systems.title">
      <p>{{ config.systems.intro }}</p>
      <p>{{ config.systems.fileHint }}</p>
    </ExplainFold>

    <template v-if="data">
      <div class="systems-toolbar">
        <el-button type="success" @click="openImport">{{ config.systems.importButton }}</el-button>
        <el-button type="primary" @click="openAdd">{{ config.systems.addButton }}</el-button>
        <span class="systems-count">已登记 {{ rows.length }} 个系统</span>
      </div>

      <el-table :data="rows" border stripe>
        <el-table-column :label="config.systems.colId" prop="id" min-width="150" />
        <el-table-column
          :label="config.systems.colPath"
          prop="path"
          min-width="340"
          show-overflow-tooltip
        />
        <el-table-column
          :label="config.systems.colGuide"
          prop="guide"
          min-width="180"
          show-overflow-tooltip
        />
        <el-table-column :label="config.systems.colActions" width="140" align="center">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">{{ config.systems.actionEdit }}</el-button>
            <el-button link type="danger" @click="removeRow(row)">{{ config.systems.actionDelete }}</el-button>
          </template>
        </el-table-column>
        <template #empty>{{ config.systems.empty }}</template>
      </el-table>

      <el-card v-if="data.markdown" class="systems-preview" shadow="never">
        <template #header>project_map.md 当前表格</template>
        <MarkdownBody :text="data.markdown" />
      </el-card>

      <el-dialog
        v-model="dialogVisible"
        :title="editing ? config.systems.editTitle : config.systems.addTitle"
        width="560px"
      >
        <el-form label-width="110px">
          <el-form-item :label="config.systems.idLabel" required>
            <el-input
              v-model="form.id"
              :placeholder="editing ? '' : config.systems.idPlaceholder"
            />
            <FieldHint :html="config.systems.idHint" />
          </el-form-item>
          <el-form-item :label="config.systems.pathLabel" required>
            <el-input v-model="form.path" :placeholder="config.systems.pathPlaceholder" />
            <FieldHint :html="config.systems.pathHint" />
          </el-form-item>
          <el-form-item :label="config.systems.guideLabel">
            <el-input v-model="form.guide" :placeholder="config.systems.guidePlaceholder" />
            <FieldHint :html="config.systems.guideHint" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="dialogVisible = false">{{ config.systems.cancelButton }}</el-button>
          <el-button type="primary" :loading="saving" @click="saveRow">{{ config.systems.saveButton }}</el-button>
        </template>
      </el-dialog>

      <el-dialog v-model="importVisible" :title="config.systems.importTitle" width="900px">
        <p class="import-intro">{{ config.systems.importIntro }}</p>
        <el-form label-width="100px">
          <el-form-item :label="config.systems.sourcePathLabel" required>
            <el-input
              v-model="importForm.sourcePath"
              :placeholder="config.systems.sourcePathPlaceholder"
              clearable
              @input="resetPreview"
              @keyup.enter="analyzeDirectory"
            />
            <FieldHint :html="config.systems.sourcePathHint" />
          </el-form-item>
        </el-form>
        <template v-if="previewResult">
          <el-alert
            type="info"
            :closable="false"
            show-icon
            :title="`已识别 ${previewResult.discovered} 个项目，请勾选确认；另有 ${previewResult.skipped.length} 项跳过`"
          />
          <el-table
            ref="previewTable"
            class="import-preview-table"
            :data="previewResult.projects"
            border
            max-height="360"
            @selection-change="onProjectSelectionChange"
          >
            <el-table-column type="selection" width="48" />
            <el-table-column label="系统 ID（可修改）" min-width="190">
              <template #default="{ row }">
                <el-input :model-value="row.id" @update:model-value="updateProjectId(row, $event)" />
              </template>
            </el-table-column>
            <el-table-column label="状态" width="90">
              <template #default="{ row }">
                <el-tag :type="row.status === 'new' ? 'success' : row.status === 'invalid' ? 'danger' : 'info'">
                  {{ row.status === "new" ? "新增" : row.status === "invalid" ? "需改名" : "已存在" }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="项目路径" prop="path" min-width="260" show-overflow-tooltip />
          </el-table>
          <div class="selection-summary">已选择 {{ selectedProjects.length }} / {{ previewResult.projects.length }} 个项目</div>
        </template>
        <template #footer>
          <el-button @click="importVisible = false">{{ config.systems.cancelButton }}</el-button>
          <el-button :loading="analyzing" @click="analyzeDirectory">分析目录</el-button>
          <el-button
            v-if="previewResult"
            type="success"
            :loading="importing"
            :disabled="selectedProjects.length === 0"
            @click="confirmImport"
          >确认导入所选项目</el-button>
        </template>
      </el-dialog>
    </template>
  </div>
</template>

<style scoped>
.systems-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
}
.systems-count {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.systems-preview {
  margin-top: 12px;
}
.import-intro {
  margin: 0 0 18px;
  color: var(--el-text-color-regular);
  line-height: 1.6;
}
.import-preview-table {
  margin-top: 12px;
}
.selection-summary {
  margin-top: 8px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: right;
}
</style>
