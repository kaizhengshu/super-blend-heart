<script setup>
import { onMounted, ref } from "vue";
import { getEnvConfig, saveEnvConfig, probeEnvConfig } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import FieldHint from "../components/console/FieldHint.vue";

const loading = ref(true);
const saving = ref(false);
const probing = ref(false);
const data = ref(null);

const toolMeta = [
  {
    key: "mvn",
    label: "mvn",
    hint: "mvn.cmd / mvn 可执行文件路径",
    placeholder: "如：D:/super-blend-heart/tools/apache-maven-3.9.6/bin/mvn.cmd",
  },
  {
    key: "java_home",
    label: "JAVA_HOME",
    hint: "JDK 根目录（含 bin/java.exe）",
    placeholder: "如：C:/Users/11798/.jdks/openjdk-24",
  },
  { key: "mysql", label: "本地数据库连接", hint: "仅声明是否允许 Agent 连接本机数据库" },
];

function isAvailable(key) {
  return (data.value?.probe?.available || []).includes(key);
}

const toolLabels = { mvn: "mvn", java_home: "JAVA_HOME", mysql: "本地数据库连接" };

function probeReason(key) {
  return data.value?.probe?.details?.[key]?.reason || "";
}

function missingSummary(onlyEnabled) {
  const d = data.value?.probe?.details || {};
  return (data.value?.probe?.missing || [])
    .filter((k) => (onlyEnabled ? data.value?.config?.tools?.[k]?.enabled : true))
    .map((k) => `${toolLabels[k] || k}：${d[k]?.reason || "未通过探测"}`)
    .join("；");
}

async function load() {
  loading.value = true;
  try {
    data.value = await getEnvConfig();
  } finally {
    loading.value = false;
  }
}

async function probe() {
  probing.value = true;
  try {
    data.value = await probeEnvConfig();
    const miss = missingSummary(false);
    if (miss) ElMessage.warning(`探测完成，缺失项：${miss}`);
    else ElMessage.success("探测完成，工具全部可用");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    probing.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    data.value = await saveEnvConfig({
      env_version: data.value?.config?.env_version || 1,
      tools: data.value?.config?.tools || {},
      identity: data.value?.config?.identity || { userId: "" },
    });
    const fail = missingSummary(true);
    if (fail) {
      ElMessage.warning(
        `已保存并更新提示词，但已启用工具未通过探测：${fail}；提示词暂按缺失处理。`,
      );
    } else {
      ElMessage.success("已保存环境并更新提示词");
    }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.env.title">
      <p>{{ config.env.intro }}</p>
      <p>{{ config.env.saveHint }}</p>
      <p>{{ config.env.probeHint }}</p>
    </ExplainFold>

    <template v-if="data">
      <el-card class="env-card" shadow="never">
        <template #header>
          <div class="env-card-head"><span>用户编号</span></div>
        </template>
        <el-form label-width="120px">
          <el-form-item label="userId">
            <el-input
              v-model="data.config.identity.userId"
              placeholder="如：U0001；日报推送时用于标识来源"
              style="width: 320px"
            />
          </el-form-item>
        </el-form>
        <p class="env-mysql-hint">
          本机身份编号，会随使用情况日报推送到平台，用于区分不同用户/机器的数据；留空则推送里 userId 为空。
        </p>
      </el-card>

      <el-card
        v-for="m in toolMeta"
        :key="m.key"
        class="env-card"
        shadow="never"
      >
        <template #header>
          <div class="env-card-head">
            <span>{{ m.label }}</span>
            <el-tag
              :type="isAvailable(m.key) ? 'success' : 'danger'"
              effect="light"
              :title="probeReason(m.key)"
            >
              {{ isAvailable(m.key) ? "可用" : "未配置/不可用" }}
            </el-tag>
          </div>
        </template>

        <el-form label-width="120px">
          <el-form-item label="启用">
            <el-switch v-model="data.config.tools[m.key].enabled" />
          </el-form-item>

          <p v-if="m.key === 'mysql'" class="env-mysql-hint">
            这是环境声明与连接开关，不配置数据库。开启后 Agent 才可按业务系统已有的配置连接数据库；关闭后会注入禁止连接的提示，避免无本地环境时反复报错。地址、账号和连接方式均由业务系统负责。
          </p>

          <template v-else>
            <el-form-item :label="m.hint">
              <el-input
                v-model="data.config.tools[m.key].path"
                :placeholder="m.placeholder"
                style="width: 520px"
              />
            </el-form-item>
          </template>
        </el-form>

        <div v-if="probeReason(m.key)" class="env-reason" :class="isAvailable(m.key) ? 'ok' : 'bad'">
          {{ probeReason(m.key) }}
        </div>
      </el-card>

      <div class="env-actions">
        <el-button :loading="probing" @click="probe">重新探测</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </div>

      <el-card class="env-preview" shadow="never">
        <template #header>生成提示词</template>
        <div class="env-preview-grid">
          <div>
            <div class="env-preview-title">执行 Agent 版</div>
            <el-input type="textarea" :rows="8" :model-value="data.agentGate" readonly />
          </div>
          <div>
            <div class="env-preview-title">融融版</div>
            <el-input type="textarea" :rows="8" :model-value="data.supervisorGate" readonly />
          </div>
        </div>

        <div class="env-write-row">
          <span v-if="data.applied" class="env-applied">保存环境后会自动写入 system-nudge.md ✓</span>
        </div>
        <p v-if="!data.nudgeEnabled" class="env-off-hint">{{ config.env.nudgeOffHint }}</p>
        <p v-if="data.probe.missing.length" class="env-off-hint">
          提示词按探测结果生成：未通过的工具（含未启用项）会列入「缺失」；具体原因见上方工具卡片。
        </p>
        <FieldHint :html="config.env.saveHint" />
      </el-card>

      <el-card class="env-nudge" shadow="never">
        <template #header>system-nudge.md 当前内容</template>
        <el-input
          type="textarea"
          :rows="12"
          :model-value="data.nudgeContent || ''"
          readonly
        />
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.env-card {
  margin-bottom: 12px;
}
.env-card-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 600;
}
.env-actions {
  margin: 12px 0;
}
.env-preview {
  margin-top: 8px;
}
.env-reason {
  margin-top: 10px;
  font-size: 12px;
}
.env-reason.ok {
  color: var(--el-color-success);
}
.env-reason.bad {
  color: var(--el-color-danger);
}
.env-mysql-hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.65;
}
.env-nudge {
  margin-top: 12px;
}
.env-preview-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.env-preview-title {
  margin-bottom: 6px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.env-write-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 14px;
}
.env-applied {
  color: var(--el-color-success);
}
.env-off-hint {
  margin-top: 8px;
  color: var(--el-color-warning);
  font-size: 13px;
}
</style>
