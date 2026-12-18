<script setup>
import { computed } from 'vue'
import { returnSteps, stepName } from './editing.js'
import { loopModes } from '../present.js'
const node = defineModel({ type: Object, required: true })
const props = defineProps({ steps: Array, index: Number, pair: Boolean })
const options = computed(() => returnSteps(props.steps, props.index))
const start = computed(() => props.steps.findIndex((s) => s.nodes[0].id === node.value.loop?.target))
const blocked = computed(() => !node.value.loop && !options.value.length)
function change(event) {
  if (event.target.checked) node.value.loop = { target: options.value.at(-1).id, limit: 3, mode: 'all' }
  else delete node.value.loop
}
</script>
<template>
  <div class="wf-stack loop-settings">
    <label class="wf-check">
      <input type="checkbox" :checked="!!node.loop" :disabled="pair || blocked" @change="change" />
      {{ pair ? '验收失败时定向修复' : '验收不通过时返回前面的步骤' }}
    </label>
    <small v-if="blocked">{{
      index === 0 ? '请先在该节点前添加步骤。' : '当前范围已有验收循环，请避免重叠。'
    }}</small>
    <template v-if="node.loop">
      <label class="wf-field">循环判断
        <select class="wf-input" :value="node.loop.judge || ''" @change="node.loop.judge = $event.target.value || undefined">
          <option value="">沿用节点结论</option>
          <option v-if="node.kind==='prompt'" value="program">程序 · 统计不同用例编号</option>
          <option value="ai">独立 AI 判断</option>
          <option value="manual">人工判断</option>
        </select>
      </label>
      <label v-if="node.loop.judge==='program'" class="wf-field">循环通过所需用例数
        <input class="wf-input" type="number" min="1" max="10000" v-model.number="node.loop.minimum">
      </label>
      <label v-else-if="node.loop.judge" class="wf-field">循环通过条件
        <textarea class="wf-input" maxlength="2000" v-model="node.loop.condition" placeholder="例如，所有接口均已通过回归测试" />
      </label>
      <label v-if="!pair" class="wf-field"
        >返回步骤
        <select class="wf-input" v-model="node.loop.target" aria-label="返回步骤">
          <option v-for="opt in options" :key="opt.id" :value="opt.id">
            {{ opt.index + 1 }} · {{ opt.label }}
          </option>
        </select>
      </label>
      <div class="wf-row two">
        <label class="wf-field"
          >最多验收轮数<input
            type="number"
            min="1"
            max="20"
            step="1"
            class="wf-input"
            v-model.number="node.loop.limit"
            aria-label="最多验收轮数"
        /></label>
        <label class="wf-field"
          >重跑方式<select class="wf-input" v-model="node.loop.mode" aria-label="重跑方式">
            <option v-for="(label, key) in loopModes" :key="key" :value="key">{{ label }}</option>
          </select></label
        >
      </div>
      <div class="wf-note info" v-if="start >= 0">
        <b>影响范围</b>
        <p v-for="(step, i) in steps.slice(start, index + 1)" :key="step.nodes[0].id">
          {{ start + i + 1 }} · {{ step.nodes.length > 1 ? '并行 · ' : '' }}{{ stepName(step) }}
        </p>
      </div>
      <small>初验计为第 1 轮。返工会带上失败意见，原验收必须重做，达到上限后交给人处理。</small>
      <small v-if="node.loop.mode !== 'all'">未核实的旧结果需人工确认沿用或补跑。</small>
    </template>
  </div>
</template>
<style scoped>
.loop-settings {
  gap: 8px;
}
.two {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr);
}
</style>
