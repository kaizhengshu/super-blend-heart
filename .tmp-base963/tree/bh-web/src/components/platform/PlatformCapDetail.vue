<script setup>
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { config } from "../../copy/consoleHelp.js";
import PlatformCapDetailExtra from "./PlatformCapDetailExtra.vue";
import PlatformSourcePanel from "./PlatformSourcePanel.vue";
import { resolvePlatformSourcePanel } from "../../utils/platformSource.js";

const props = defineProps({
  selectedId: { type: String, default: "overview" },
  data: { type: Object, default: null },
});

const router = useRouter();
const sourceOpen = ref(true);

const cap = computed(() =>
  (props.data?.capabilities || []).find((c) => c.id === props.selectedId),
);

const detailTitle = computed(() => {
  if (props.selectedId === "overview") return "登记中枢 · 能力目录";
  return cap.value?.title || props.selectedId;
});

const sourcePanel = computed(() => {
  if (!props.data) return { rel: "", content: "", missing: true };
  return resolvePlatformSourcePanel(props.selectedId, cap.value, props.data.catalogFile);
});

function openSource() {
  sourceOpen.value = true;
}

defineExpose({ openSource });

const genericPackHint = computed(() => {
  const id = cap.value?.id;
  if (!id) return "";
  return `Pack 是否挂载写 <code>packs/&lt;id&gt;/system-capabilities.yaml</code> → capabilities.${id}`;
});

function goPacks() {
  router.push("/config/packs");
}
</script>

<template>
  <div v-if="data" ref="detailRoot" class="platform-detail">
    <div class="platform-detail-head">
      <h3>{{ detailTitle }}</h3>
      <el-button link type="primary" @click="sourceOpen = !sourceOpen">
        {{ sourceOpen ? "收起源文件" : "查看源文件" }}
      </el-button>
    </div>

    <template v-if="selectedId === 'overview'">
      <p class="platform-detail-intro">{{ config.platform.hubDetailIntro }}</p>
      <p class="platform-detail-hint">上表「分 · 能力项」列出 registry 登记的全部能力；点行看说明，点「查看源文件」看 yaml / 实现。</p>
    </template>

    <template v-else-if="cap">
      <p class="platform-detail-intro">
        {{ cap.detailIntro || cap.registrySummary || cap.summary }}
      </p>
      <p class="platform-meta">
        registry 平台 default：
        <el-tag size="small" :type="cap.default ? 'success' : 'info'">
          {{ cap.default ? "开" : "关" }}
        </el-tag>
      </p>
      <PlatformCapDetailExtra v-if="cap.detailKey" :detail-key="cap.detailKey" :cap="cap" />
      <p v-if="cap.paramFile" class="platform-file">
        参数文件：<code>{{ cap.paramFile }}</code>
      </p>
      <p v-if="cap.implFile" class="platform-file">
        实现：<code>{{ cap.implFile }}</code>
      </p>
      <p v-if="!cap.detailKey && genericPackHint" class="platform-pack-hint" v-html="genericPackHint" />
    </template>

    <div class="platform-pack-link">
      <el-button link type="primary" @click="goPacks">工作方式配置 › 能力详情 →</el-button>
    </div>

    <PlatformSourcePanel
      v-show="sourceOpen"
      :rel="sourcePanel.rel"
      :content="sourcePanel.content"
      :missing="sourcePanel.missing"
    />
  </div>
</template>

<style scoped>
.platform-detail {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.platform-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.platform-detail-head h3 {
  margin: 0;
  font-size: 15px;
}

.platform-detail-intro {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.65;
  color: var(--el-text-color-secondary);
}

.platform-detail-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-placeholder);
}

.platform-meta {
  margin: 0 0 12px;
  font-size: 13px;
}

.platform-file,
.platform-pack-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin: 8px 0 0;
}

.platform-pack-link {
  margin: 12px 0;
}

.dim {
  color: var(--el-text-color-secondary);
}
</style>
