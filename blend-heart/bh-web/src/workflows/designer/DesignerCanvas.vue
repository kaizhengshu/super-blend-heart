<script setup>
import { computed } from 'vue'
import {
  Plus,
  ArrowDown,
  Refresh,
  Finished,
  Connection,
  MagicStick,
  Link,
} from '@element-plus/icons-vue'
import { kindOf, loopModes } from '../present.js'
import NodeIcon from '../shared/NodeIcon.vue'
import { detached, loopSpans } from './editing.js'
const props = defineProps({ readonly:Boolean, steps: Array, selected: String, catalog: Object })
defineEmits(['select', 'add', 'pair', 'assist'])
const library = computed(() => new Map((props.catalog.publicNodes || []).map((x) => [x.id, x])))
function isReference(node) {
  return node.ref && !detached(node, library.value.get(node.ref))
}
const sections = computed(() => {
  const spans = loopSpans(props.steps)
  const groups = []
  for (let index = 0; index < props.steps.length; index++) {
    const span = spans.find((x) => x.start === index && x.end > index)
    const rows = props.steps
      .slice(index, (span?.end ?? index) + 1)
      .map((s, i) => ({ index: index + i, nodes: s.nodes }))
    groups.push({ span, rows })
    if (span) index = span.end
  }
  return groups
})
function meta(n) {
  return [
    kindOf(n)===n.name ? (n.prompt||n.expected||'点击配置节点').slice(0,35) : kindOf(n),
    n.window?.replace('-', '–'),
    n.repairOnly ? '未通过才执行' : '',
    n.aiApproval ? 'AI 代批' : n.manual || n.designGate ? '需确认' : '',
  ].filter(Boolean)
}
</script>
<template>
  <div class="wf-stack designer-board">
    <div v-if="!steps.length" class="empty">
      <div class="illustration" aria-hidden="true">
        <NodeIcon :node="{ kind: 'human' }" /><span></span
        ><NodeIcon :node="{ kind: 'pack' }" /><span></span><NodeIcon :node="{ loop: true }" />
      </div>
      <h2>从第一个步骤开始</h2>
      <p>选择公共节点，或自己定义任务和确认环节。</p>
      <div class="wf-row">
        <button type="button" class="wf-btn primary" @click="$emit('add')"><Plus />添加步骤</button>
        <button
          v-if="catalog.capabilities?.aiPropose"
          type="button"
          class="wf-btn"
          @click="$emit('assist')"
        >
          <MagicStick />AI 起草
        </button>
      </div>
    </div>
    <template v-else>
      <div class="canvas" aria-label="步骤顺序">
        <section
          v-for="(block, i) in sections"
          :key="block.rows[0].nodes[0].id"
          class="block"
          :class="{
            loop: !!block.span,
            highlighted:
              block.span && block.rows.some((row) => row.nodes.some((n) => n.id === selected)),
          }"
        >
          <ArrowDown v-if="i" class="wf-icon connector" aria-hidden="true" />
          <template v-for="(row, j) in block.rows" :key="row.nodes[0].id">
            <ArrowDown v-if="j" class="wf-icon between" aria-hidden="true" />
            <div class="stage" :class="{ parallel: row.nodes.length > 1 }">
              <div v-if="row.nodes.length > 1" class="parallel-top wf-row">
                <Connection class="wf-icon" />并行 {{ row.nodes.length }} 路 · 全部完成后汇合
              </div>
              <div class="branch">
                <button
                  type="button"
                  v-for="n in row.nodes"
                  :key="n.id"
                  class="task"
                  :data-node="n.id"
                  :aria-pressed="selected === n.id"
                  @click="$emit('select', n.id)"
                >
                  <small class="order">{{ String(row.index + 1).padStart(2, '0') }}</small>
                  <NodeIcon :node="n" />
                  <span class="wf-flex">
                    <b>{{ n.name || '未命名节点' }}</b
                    ><small
                      ><span v-for="part in meta(n)" :key="part">{{ part }}</span></small
                    >
                  </span>
                  <Link
                    v-if="isReference(n)"
                    class="wf-icon source"
                    title="公共节点"
                    aria-label="公共节点"
                  />
                </button>
              </div>
            </div>
          </template>
          <button
            v-if="block.span"
            type="button"
            class="loop-label"
            @click="$emit('select', block.span.id)"
          >
            <Refresh class="wf-icon" />验收未通过返回第 {{ block.span.start + 1 }} 步 ·
            {{ loopModes[block.span.mode] }} · 最多 {{ block.span.limit }} 轮
          </button>
        </section>
      </div>
      <div v-if="!readonly" class="wf-row add">
        <button type="button" class="wf-btn small" @click="$emit('add')"><Plus />末尾添加步骤</button>
        <button
          type="button"
          class="wf-btn small"
          title="添加回归验收与专用修复两个节点"
          @click="$emit('pair')"
        >
          <Finished />验收与修复
        </button>
      </div>
    </template>
  </div>
</template>
<style scoped>
.designer-board {
  background:
    radial-gradient(var(--wf-bd) 0.85px, transparent 1px) 0 0/16px 16px,
    var(--bh-paper);
  padding: 14px 16px;
  min-height: 360px;
  align-self: stretch;
  align-content: start;
}
.empty,
.illustration,
.add,
.between,
.connector {
  justify-self: center;
}
.empty {
  display: grid;
  gap: 11px;
  align-content: center;
  justify-items: center;
  min-height: 320px;
  text-align: center;
}
.empty p {
  font-size: 13px;
  color: var(--wf-muted);
}
.empty .wf-row,
.add {
  justify-content: center;
}
.illustration {
  display: flex;
  align-items: center;
  padding: 12px 20px;
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  border: 1px solid var(--bh-line);
  margin-bottom: 5px;
}
.illustration > span:empty {
  width: 24px;
  height: 1px;
  background: var(--wf-bd);
}
.canvas {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 28px;
  align-self: start;
}
.block,
.stage {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  position: relative;
}
.connector,
.between {
  color: var(--wf-muted);
}
.between {
  margin: 6px 0;
}
.connector {
  position: absolute;
  top: -23px;
}
.branch {
  display: grid;
  grid-template-columns: minmax(0, 430px);
  justify-content: center;
  gap: 9px;
}
.parallel {
  padding: 10px;
  background: var(--wf-sky);
  border: 1px dashed var(--wf-bd);
  border-radius: var(--bh-radius);
  gap: 9px;
}
.parallel-top {
  justify-content: center;
  color: var(--wf-accent);
  font-size: 12px;
  font-weight: 600;
}
.parallel .branch {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 168px), 1fr));
}
.task {
  display: flex;
  gap: 10px;
  align-items: center;
  min-width: 0;
  text-align: left;
  background: var(--bh-surface);
  border: 1px solid var(--wf-bd);
  border-radius: var(--bh-radius-sm);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--bh-ink) 4%, transparent);
  padding: 8px 12px;
}
.task b,
.task small {
  display: block;
}
.task b {
  font-size: 14px;
}
.task small {
  margin-top: 2px;
}
.task small span {
  display: inline-block;
  white-space: nowrap;
}
.task small span + span:before {
  content: '·';
  padding: 0 4px;
}
.task .order {
  font-variant-numeric: tabular-nums;
  margin: 0;
}
.parallel .order {
  display: none;
}
.task .source {
  color: var(--wf-muted);
}
.task:hover,
.task[aria-pressed='true'] {
  border-color: var(--wf-brand);
  color: var(--wf-accent);
}
.task[aria-pressed='true'] {
  box-shadow: 0 0 0 2px var(--bh-primary-soft);
}
.loop {
  border: 1px dashed var(--wf-bd);
  border-radius: var(--bh-radius);
  padding: 13px 14px 12px 30px;
  background: color-mix(in srgb, var(--wf-sky) 62%, transparent);
}
.loop:hover,
.loop:focus-within,
.highlighted {
  background: var(--bh-primary-soft);
  border-color: var(--wf-brand);
}
.loop::before {
  content: '';
  position: absolute;
  left: 14px;
  top: 42px;
  bottom: 25px;
  width: 22px;
  border: solid var(--wf-brand);
  border-width: 1.5px 0 1.5px 1.5px;
  border-radius: 9px 0 0 9px;
  pointer-events: none;
}
.loop::after {
  content: '';
  position: absolute;
  left: 22px;
  top: 39px;
  border: solid var(--wf-brand);
  border-width: 1.5px 1.5px 0 0;
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
}
.loop-label {
  margin-top: 10px;
  text-align: left;
  border: 0;
  font-size: 12px;
  color: var(--wf-accent);
  background: none;
  font-weight: 600;
  padding: 4px 8px;
}
.loop-label svg {
  margin-right: 5px;
}
.add {
  padding: 8px;
}
@media (max-width: 680px) {
  .designer-board {
    padding: 16px 10px;
  }
  .loop {
    padding-right: 8px;
  }
  .task {
    padding: 11px 9px;
    gap: 8px;
  }
  .parallel {
    padding: 7px;
  }
  .loop-label {
    padding-right: 0;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .task,
  .loop {
    transition:
      box-shadow 0.16s ease,
      border-color 0.16s ease,
      background 0.16s ease;
  }
}
</style>
