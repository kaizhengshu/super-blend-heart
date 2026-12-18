<script setup>
import { ref,watch } from 'vue'
import { ArrowLeft, ArrowRight, Search, Finished, Link } from '@element-plus/icons-vue'
import { kindOf, sourceOf, dateOf } from '../present.js'
import NodeIcon from '../shared/NodeIcon.vue'
import NodeReview from './NodeReview.vue'
import DiscardDialog from './DiscardDialog.vue'
import { useLibrary } from './useLibrary.js'
const props = defineProps({ catalog: { type: Object, required: true } })
const emit = defineEmits(['changed', 'cancel'])
const {
  list,
  allowed,
  query,
  original,
  patch,
  restore,
  error,
  success,
  busy,
  review,
  detail,
  current,
  stale,
  filtered,
  references,
  edited,
  dirty,
  canLeave,
  confirmLeave,
  settle,
  canCheck,
  setBase,
  choose,
  cancel,
  check,
  publish,
} = useLibrary(props, emit)
const editing=ref(false)
watch(original,()=>{editing.value=false})
function unlock(){if(allowed.value)editing.value=true}
defineExpose({ dirty, canLeave })
const fields = { prompt: '节点指令', expected: '预期产物', acceptance: '验收条件' }
function clearFeedback() {
  error.value = ''
  success.value = ''
}
</script>
<template>
  <section class="wf-stack public">
    <header class="wf-head">
      <div class="wf-row">
        <button
          type="button"
          class="wf-btn icon"
          aria-label="返回模板库"
          title="返回模板库"
          :disabled="busy"
          @click="cancel"
        >
          <ArrowLeft />
        </button>
        <h1>公共节点</h1>
        <small>{{ list.length }} 个已发布</small>
      </div>
      <small>{{
        allowed ? '双击节点标题编辑，验证通过后发布。已发起的流程仍用原版本。' : '当前为只读，可在模板设计器中引用。'
      }}</small>
    </header>
    <div v-if="!original" class="wf-card wf-blank">
      <Link class="wf-icon" />
      <h3>还没有可用的公共节点</h3>
      <p>可先在个人模板中添加自定义节点。</p>
      <button class="wf-btn" type="button" @click="cancel">返回模板库</button>
    </div>
    <div v-else class="columns">
      <aside class="wf-card wf-stack library" aria-label="公共节点列表">
        <label class="wf-search">
          <Search class="wf-icon" /><input
            type="search"
            aria-label="查找公共节点"
            placeholder="查找公共节点"
            v-model="query"
          />
        </label>
        <div class="list">
          <small v-if="!filtered.length">没有匹配的公共节点</small>
          <button
            v-for="item in filtered"
            :key="item.id"
            type="button"
            class="wf-row option"
            :aria-pressed="original.id === item.id"
            :disabled="busy"
            @click="choose(item)"
          >
            <NodeIcon :node="item" />
            <span class="wf-flex">
              <b @dblclick="original.id === item.id && unlock()">{{ item.name }}</b>
              <small>{{ kindOf(item) }} · v{{ item.version }}</small>
            </span>
            <ArrowRight class="wf-icon" />
          </button>
        </div>
      </aside>
      <div class="wf-card wf-stack detail" ref="detail">
        <div class="wf-row">
          <NodeIcon :node="original" />
          <h2 :tabindex="allowed?0:undefined" :title="allowed?'双击编辑，或按 Enter 键':'公共节点只读'" @dblclick="unlock" @keydown.enter="unlock">{{ original.name }}</h2>
          <small>v{{ original.version }}</small>
          <span v-if="dirty" class="wf-right">待验证</span>
        </div>
        <p v-if="success" class="wf-note good" role="status">{{ success }}</p>
        <p v-if="stale && !success" class="wf-note warn" role="alert">
          公共节点版本有变化，请重新核对。
          <button type="button" class="wf-btn small" v-if="current" @click="choose(current)">
            重新载入
          </button>
        </p>
        <details class="wf-fold wf-note references">
          <summary>引用此节点的模板 · {{ references.length }}</summary>
          <div v-if="references.length" class="wf-row tags">
            <span v-for="t in references" :key="t.source + t.id"
              >{{ t.name }} <small>{{ sourceOf(t) }}</small></span
            >
          </div>
          <small v-else>当前没有模板引用此节点。</small>
        </details>
        <details class="wf-fold" v-if="original.releases?.length || original.versions?.length">
          <summary>发布记录</summary>
          <div class="wf-stack history">
            <div
              class="wf-row"
              v-for="release in original.releases?.length
                ? original.releases
                : [original.version, ...original.versions].map((version) => ({ version }))"
              :key="release.version"
            >
              <b>v{{ release.version }}</b
              ><small v-if="release.version === original.version">当前</small>
              <span v-if="release.restore">恢复 v{{ release.restore }} 的内容</span>
              <small v-if="release.releasedAt" class="wf-right">{{ dateOf(release.releasedAt) }}</small>
            </div>
          </div>
        </details>
        <template v-if="allowed&&editing">
          <label v-if="original.versions?.length" class="wf-field version"
            >发布方式
            <select
              class="wf-input"
              v-model="restore"
              aria-label="发布方式"
              :disabled="busy || edited"
              @change="clearFeedback"
            >
              <option value="">修改当前版本</option>
              <option v-for="version in original.versions" :key="version" :value="version">
                恢复 v{{ version }} 的内容
              </option>
            </select>
          </label>
          <p v-if="restore" class="wf-note info">
            验证后预览 v{{ restore }} 与当前版本的差异。确认恢复将发布一个新版本。
          </p>
          <template v-else>
            <label v-for="(label, key) in fields" :key="key" class="wf-field"
              >{{ label }}
              <textarea
                class="wf-input"
                v-model="patch[key]"
                :aria-label="label"
                :rows="key === 'prompt' ? 5 : 2"
                :maxlength="key === 'prompt' ? 16000 : 4000"
                :disabled="busy"
                @input="clearFeedback"
              />
            </label>
          </template>
          <div v-if="error && !review" class="wf-note bad" role="alert">{{ error }}</div>
          <div class="wf-row toolbar">
            <small class="wf-flex">{{
              edited && !canCheck && !busy
                ? '请补齐指令、产物和验收条件。'
                : '先校验执行结果，再核对引用范围。'
            }}</small>
            <button v-if="dirty" type="button" class="wf-btn" :disabled="busy" @click="setBase(current)">
              还原
            </button>
            <button type="button" class="wf-btn primary" :disabled="!canCheck" @click="check">
              <Finished />{{ busy && !review ? '验证中…' : '验证并预览' }}
            </button>
          </div>
        </template>
        <div v-else v-for="(label, key) in fields" :key="key" class="readonly">
          <h4>{{ label }}</h4>
          <p class="wf-prose">{{ original[key] || '未填写' }}</p>
        </div>
      </div>
    </div>
  </section>
  <NodeReview
    v-if="review"
    :original="original"
    :report="review.report"
    :restore="restore"
    :error="error"
    :allowed="allowed && !stale"
    :busy="busy"
    @cancel="review = null"
    @publish="publish"
  />
  <DiscardDialog v-if="confirmLeave" @decide="settle" />
</template>
<style scoped>
.public {
  container-type: inline-size;
}
.columns {
  display: grid;
  grid-template-columns: minmax(235px, 25%) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
.library {
  min-width: 0;
  padding: 14px;
}
.library .wf-search {
  width: 100%;
  min-width: 0;
}
.list {
  display: grid;
  gap: 6px;
  grid-template-columns: minmax(0, 1fr);
  max-height: 64dvh;
  overflow: auto;
}
.option {
  border: 1px solid transparent;
  border-radius: var(--bh-radius-sm);
  background: none;
  padding: 10px;
  text-align: left;
  min-width: 0;
  flex-wrap: nowrap;
}
.option span {
  display: grid;
  gap: 4px;
}
.option:hover,
.option[aria-pressed='true'] {
  color: var(--wf-accent);
  background: var(--wf-sky);
}
.option[aria-pressed='true'] {
  border-color: var(--wf-bd);
}
.option b {
  font-size: 14px;
}
.detail {
  padding: 20px 23px 16px;
  min-width: 0;
}
.detail .wf-right {
  color: var(--bh-warning);
  font-size: 12px;
}
.version {
  grid-template-columns: auto minmax(0, 220px);
  align-items: center;
  justify-content: start;
}
.history {
  gap: 7px;
  font-size: 13px;
  padding: 8px 0;
}
.references .tags {
  padding: 11px 0 1px;
}
.references span {
  font-size: 13px;
  background: var(--bh-surface);
  padding: 4px 8px;
  border-radius: var(--bh-radius-sm);
}
.readonly h4 {
  margin-bottom: 5px;
}
.toolbar {
  padding-top: 12px;
  border-top: 1px solid var(--bh-line);
}
@container (max-width:750px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .list {
    max-height: 190px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 182px), 1fr));
  }
  .detail,
  .library {
    padding: 14px;
  }
  .toolbar small {
    flex-basis: 100%;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .option {
    transition:
      background 0.15s,
      border-color 0.15s;
  }
}
</style>
