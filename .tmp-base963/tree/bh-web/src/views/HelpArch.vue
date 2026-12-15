<template>
  <div class="help-arch">
    <h2>架构图</h2>
    <p class="help-arch-intro">
      <strong>blend-heart 控制面分层 · CURRENT 2026-08-17</strong>
      — 读法：每层一行职责 · 框内第三行=现仓路径 · 全表见下方「层→目录」· 时序见流程图。透镜见
      <code>AGENTS.md</code> §3；术语见
      <el-button link type="primary" @click="$router.push('/help/usage')">使用说明</el-button>。
    </p>

    <div class="arch-svg-wrap">
      <img
        class="arch-svg"
        src="/help/control-plane-layers.svg"
        alt="blend-heart 控制面分层"
      />
    </div>

    <h3 class="arch-h3">层 → 目录（路径相对 blend-heart/）</h3>
    <table class="arch-layers-table">
      <thead>
        <tr>
          <th>层</th>
          <th>模块</th>
          <th>现仓落点</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>L1</td>
          <td>选择</td>
          <td><code>control/pack-load.yaml</code> · <code>registry/packs.yaml</code> · <code>@bh-welcome</code></td>
        </tr>
        <tr>
          <td>L1</td>
          <td>本机策略</td>
          <td><code>control/continuation/</code> · <code>control/compaction-preserve/</code></td>
        </tr>
        <tr>
          <td>L1</td>
          <td>跑批控制面</td>
          <td><code>control/batch/</code>（jobs · templates · runs · deliveries · trigger-queue）</td>
        </tr>
        <tr>
          <td>L2</td>
          <td>登记册</td>
          <td><code>registry/</code> · <code>skills/{global,pack,hourly,local}</code></td>
        </tr>
        <tr>
          <td>L2</td>
          <td>装载器</td>
          <td><code>.opencode/lib/bh-load-result-lib.js</code>（唯一出口）</td>
        </tr>
        <tr>
          <td>L2</td>
          <td>跑批执行</td>
          <td><code>tools/bh-scheduler</code> · <code>tools/bh-batch-runner</code></td>
        </tr>
        <tr>
          <td>L2</td>
          <td>横切 / 题账本</td>
          <td>plugins×3 · continuation · compaction · <code>topic-progress.md</code></td>
        </tr>
        <tr>
          <td>L3</td>
          <td>规范 / 地图 / 透镜</td>
          <td><code>standards/</code> · <code>config/project_map.md</code> · <code>AGENTS.md</code> · <code>docs/stacks/</code></td>
        </tr>
        <tr>
          <td>L4</td>
          <td>宿主 / 观测</td>
          <td><code>.opencode/</code> · <code>bh-web/</code> · <code>bh-agent/</code> · <code>bh-console-api</code></td>
        </tr>
        <tr>
          <td>L5</td>
          <td>产物 / 业务</td>
          <td><code>../design-docs/&lt;pack-output&gt;/</code>（task-topic · topic-progress）· project_map 业务仓</td>
        </tr>
      </tbody>
    </table>

    <h3 class="arch-h3">运行时路径（摘要）</h3>
    <ol class="arch-flow">
      <li>
        <strong>交互</strong> —
        <code>@bh-welcome</code> → <code>pack-load</code> → <code>resolveLoadResult</code> →
        plugins×3 → Pack agent → <code>topic-progress</code> ⊕
        <code>../design-docs/</code>
      </li>
      <li>
        <strong>跑批</strong> —
        <code>control/batch</code> jobs|trigger → <code>bh-scheduler</code> → LoadResult(job.packId)
        → <code>bh-batch-runner</code> → runs/deliveries（可经 <code>bh-agent</code> 监工）
      </li>
      <li>
        <strong>回流</strong> — 个人沉淀 → 待审/人审 → 写入官方登记册 → 下次装载可见
      </li>
    </ol>

    <p class="arch-note">
      Maintainer Canvas 真源：
      <code>canvases/blend-heart-maintainer-overview.canvas.tsx</code>
      。本页为控制面分层投影；改 yaml 请在仓库提交。
    </p>
  </div>
</template>

<style scoped>
.help-arch {
  max-width: 1100px;
}
.help-arch-intro {
  font-size: 13px;
  line-height: 1.65;
  color: var(--el-text-color-secondary);
  margin: 0 0 14px;
}
.help-arch-intro code {
  font-size: 12px;
}
.arch-svg-wrap {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: #f4f7fb;
  overflow: auto;
  max-height: min(78vh, 820px);
}
.arch-svg {
  display: block;
  width: 100%;
  min-width: 720px;
  height: auto;
}
.arch-h3 {
  margin: 18px 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.arch-layers-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.arch-layers-table th,
.arch-layers-table td {
  border: 1px solid var(--el-border-color);
  padding: 8px 10px;
  text-align: left;
  vertical-align: top;
}
.arch-layers-table th {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-weight: 600;
  font-size: 11px;
}
.arch-flow {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.75;
  color: var(--el-text-color-secondary);
}
.arch-flow code {
  font-size: 11px;
}
.arch-note {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin: 14px 0 0;
  line-height: 1.6;
}
</style>
