# AA · BH 动态流程编排总设计（定稿，开始实施）

> 2026-12-15 · 汇总 A–Z 全部调研后的最终方案
> 目标：在 BH 内部落地「动态流程编排」，Pack 为节点执行者；用户简单易用、流程通畅、异常可控；用 test-blend-heart 真实模拟一个跨系统需求并跑通。

---

## 0. 一页纸结论

1. **引擎 = 自研薄引擎**（确定性 tick + events.jsonl + checkpoint，状态落 `control/superagent/`），复用 BH scheduler 触发；对外暴露 `MissionEngine` 接口，Mastra/Temporal/OpenWorkflow 是接口后面的可换实现（先不引入依赖）。
2. **管家 agent = 融融管家**：只做「需求拆解、模板匹配、异常归因、复盘、策略建议」，全部提案-提交，**不直接派工、不改状态**；确定性层守边界（模型想、代码算、人拍板）。
3. **两种流程，同一种落盘结构**：固定流程（团队模板 YAML，git 管理）与动态生成（管家拆解）最终都变成同一份 `mission-plan.json`——动态只发生在「生成」阶段，运行阶段永远确定性。
4. **页面 = 已验证交互的合并体**：Mission Studio（画布/任务清单/时间线/审批）+ Mastra 式（图视图 + inputSchema 表单 + step-by-step + 悬浮 run 面板 + 节点浮层 inspector + 时间线视图 + 代码对照）+ git 跳转按钮。
5. **节点高级语义全部落 schema**：执行时间段、人工跳过、卡点自动跳过、回退、循环、跨节点记忆、验收、准入条件、进入/出口提示词、提问权限。
6. **落地顺序**：模块骨架 → 引擎 → 节点语义 → 模板 → 测试 Pack → 页面 → 真实跨系统模拟 → 多轮测试与提示词优化 → 管家。

---

## 1. 需求清单 → 设计映射

| 你的要求 | 设计落点 |
|---|---|
| 晚上 Token 免费 | 节点 `timeWindow`（可执行时间段，按北京时间）；窗口外只排队不执行 |
| 人工跳过 | 节点「跳过」动作 → `skipped_manual` + 必填理由；下游照常 |
| 卡点自动跳过 | `autoSkipOnStuck: { afterMin, maxSkip }`，到时间自动 `skipped_stuck` 并通知 |
| 流程回退 | `rewind(nodeId)`：重置该节点及下游、保留上游、attempt++；整流程 rollback |
| 循环 | `loop` 节点（`while` 条件 + `maxLoops` + 每轮摘要）；批处理循环用 dynamic steps |
| 跨节点记忆 | Mission 级 `memory`（mem.get/mem.set 白名单），落 `mission-memory.md`；节点声明 `memoryRead/memoryWrite` |
| 节点验收 | `acceptance`（验收口径）+ `exitPrompt`（出点提示词自检）+ 评审节点/融融监看 |
| 准入标准 | `admission`（前置条件，如“必须已有调研产物”“必须 lint 通过”）+ `entryPrompt`（进点提示词） |
| 进入/出口提示词卡点 | `entryPrompt` / `exitPrompt`，节点执行前后各灌一次；出点不满足 → 重试/人工 |
| 节点能否提问 | `canAsk: always/once/never`；never → 复用 BH `question_blocked`，按策略跳过/失败/转人 |
| 动态生成 + 固定 | 管家拆解（动态）→ 人预览确认 → 落成固定 `mission-plan.json`；模板=固定 |
| git 启动查看运行过程 | 节点详情「查看运行过程」deep link：题目录 / run 详情 / git commit |
| 卡节点 / 中断询问 / 禁提问 | 卡点五种处理（已设计）+ Attention 分级 + `canAsk` 策略 |
| 统一团队流程模板 | `superagent/templates/missions/*.yaml`，git 管理，项目负责人合并 |
| 测试丰富度 | 新增 Pack `qa-e2e`（契约检查/回归脚本/报告） |
| 提示词循环优化 | 测试跑 3 遍，失败归因 → 改 entry/exit/pack prompt → 重跑，记录版本 |

---

## 2. 架构改动（在 V-模块边界 基础上细化）

```text
blend-heart/
  superagent/                     # 新模块（相对独立，feature flag 默认关）
    lib/
      index.js                    # MissionEngine 接口导出
      engine.js                   # 确定性 tick / 状态机（自研薄引擎）
      state.js                    # context.json / events.jsonl / checkpoint（原子写）
      port.js                     # BhPort：只通过它碰 BH（upsertJob/run/读 run/topic）
      time.js                     # 北京时间 + 时间段窗口判断
      memory.js                   # 跨节点记忆读写
      templates.js                # 模板解析/校验/预览/应用
      butler.js                   # 融融管家：拆解/匹配/归因/复盘（提案-提交）
    templates/
      missions/rd-5step.yaml      # 通用研发五段式模板
    README.md
  control/superagent/             # 运行时状态（gitignore）
    missions/<id>/context.json
    missions/<id>/events.jsonl
    missions/<id>/checkpoint.json
    missions/<id>/links.json      # missionId ↔ jobId/topicId/runId
  bh-web/src/views/SuperAgentView.vue   # 新路由页面（开关控制）
```

约束（沿用已定决策）：
- 老模块不 import superagent；superagent 只经 BhPort 碰 BH；
- 不改 jobs.yaml / templates.yaml / 题目录；
- **BH 控制台现实（实测确认）**：每个 job 必须有 cron（J05）。因此合作方式定为——
  - 节点 job = 普通 job，`schedule` 取节点「可执行时间段」的 cron 表达（语义 = 不早于），**创建即 `enabled:false`**；
  - **触发权归 Mission**：mission-tick 派工时 PATCH 启用 → 手动 run → 完成后 PATCH 禁用；收口时统一禁用全部节点 job，杜绝 cron 冗余触发；
  - 入口 = 一条 `kind:script` 定时 job（cron 归调度器，scriptPath=mission-tick.mjs）；
- 单写者：Mission 状态只有 engine 写；BH scheduler 不变；
- 特性开关 `SUPERAGENT_ENABLED=0` 默认，灰度打开。

### MissionEngine 接口（实现可换）

```ts
interface MissionEngine {
  create(plan, { requestId }): missionId     // 幂等：同 requestId 只建一次
  start(missionId)
  tick(missionId)                            // scheduler 触发；幂等
  skip(nodeId, reason)                       // 人工跳过
  rewind(nodeId)                             // 回退：重置节点及下游
  retry(nodeId)
  approve(nodeId, decision) / reject(nodeId, reason)
  resume(missionId)
  cancel(missionId)
  state(missionId): snapshot                 // 供页面渲染
}
```

---

## 3. 节点模型（plan 里的 node schema）

```yaml
- id: impl
  name: 兼容层实现
  kind: workflow            # workflow / prompt / script / gate / loop
  pack: mattpocock
  prompt: "按设计实现兼容层"
  entryPrompt: |            # 进点提示词（准入+产物+验收口径灌入）
    "先读 ../design.md 与调研结论。"
  exitPrompt: |             # 出点提示词（自检卡点）
    "对照验收口径逐项自检，输出 pass/fail 与证据路径。"
  admission:                # 准入标准：条件不满足不派工，转为等待
    requires:
      - artifacts: ["design.md"]
      - check: "lint"
      - status: "m-design=done"
  acceptance:               # 验收口径（评审节点/融融监看对照）
    - "单元测试通过"
    - "compat.ts 覆盖 v1/v2 双向"
  timeWindow:               # 可执行时间段（北京时间）
    days: [1,2,3,4,5,6,0]
    from: "20:00"
    to: "08:00"
  canAsk: once              # always / once / never
  maxAttempts: 3
  timeoutMin: 30
  autoSkipOnStuck: { afterMin: 20, maxSkip: 1 }   # 卡点自动跳过
  manualSkip: true          # 允许人工跳过
  memoryRead: ["调研结论", "验收口径"]
  memoryWrite: ["实现摘要", "compat 决策"]
  depends: [design]
  writeScope: ["src/**"]
  evidence: ["src/pay/compat.ts"]
```

**loop 节点**：`kind: loop`，`while: "mem.get('done') !== true"`，`maxLoops: 5`，`body` 是子节点列表；每轮写 `loop#n` 摘要进 memory。

---

## 4. 关键机制设计

### 4.1 时间段窗口（晚上免费 Token）

- 用北京时间判断；`timeWindow` 内才派工，窗口外节点停在 `waiting_window`，事件记「等待窗口 20:00」；
- 全局兜底：Mission 级 `defaultWindow`；
- 展示：节点卡上显示「夜间 20:00–08:00」，计划线加夜间色带。

### 4.2 人工跳过 / 卡点自动跳过

- 人工跳过：`skipped_manual` + reason 必填，写事件，下游照常（依赖视为满足）；
- 卡点自动跳过：节点 stuck 超 `afterMin` → 按 `maxSkip` 自动 `skipped_stuck` 并通知；默认策略 `ask`，模板可改 `autoSkip`；
- 跳过不删除记录：报告里有 `skipped` + 原因，收口里标注。

### 4.3 回退

- `rewind(nodeId)`：该节点及下游重置、上游保留、attempt++；
- 回退写事件 + checkpoint；人可「回到某个节点重跑」；
- 与 retry 的区别：retry 单节点+下游，rewind 明确指定回退点并可选择「是否保留当前产物」。

### 4.4 循环

- 固定循环：`loop` 节点（while 条件 + maxLoops + 每轮摘要），防死循环由 maxLoops 兜底；
- 动态循环：dynamic steps（同名字段 `:1/:2` 或稳定 ID）天然支持列表扇出；
- 循环状态可视化：第 N 轮 badge、每轮产物路径。

### 4.5 跨节点记忆

- Mission 级 `mission-memory.md`（structured：key/value + 来源节点）；
- 节点声明 `memoryRead/memoryWrite`；engine 校验白名单；
- 写冲突：同 key 多节点写 → 后写覆盖 + 事件记录（v1 不并写同一 key）。

### 4.6 验收 / 准入 / 进出提示词

- 派工前：engine 检查 `admission`（产物存在、依赖状态、检查命令）；不满足 → 等待并提示缺什么；
- 派工时：`entryPrompt` 拼进 prompt（把依赖产物路径与验收口径灌入）；
- 完成后：`exitPrompt` 让节点自检，输出 pass/fail + 证据；
- 验收：评审节点或融融监看对照 `acceptance` 逐项；fail → 重试/人工；通过才解锁下游。

### 4.7 提问权限

- `canAsk: always/once/never`；
- never → 复用 BH `question_blocked`，按策略处理：转人 / 跳过 / 失败；
- 中断询问：Attention 分级（P0 必答、P1 可延后、P2 汇总）；禁提问节点卡住时自动走 `autoSkipOnStuck` 或转人。

### 4.8 节点级人工操作（聊天 / 变更 / 恢复）

保证「流程与产出正确性」的三条人工通道，全部留审计（node.audit + 事件）：

1. **聊天** `noteChat(nodeId, {message, reply})`：与该节点上下文对话；融融管家只给归因与建议，不改状态（提案-提交）；
2. **变更** `changeNode(nodeId, patch, {by, reason})`：
   - 白名单字段：name/pack/prompt/entryPrompt/exitPrompt/acceptance/admission/timeWindow/canAsk/maxAttempts/autoSkipOnStuck/memoryRead/memoryWrite/approval/schedule/depends；
   - `depends` 变更重校验 DAG（环/缺依赖拒绝）；
   - 每次变更 `configRev++` 并写审计；
   - **执行类字段**（prompt/进出提示词/验收/准入/pack/approval）在节点已有产物时返回 `needsRewind:true`，界面引导「回退重跑」，保证产出与新口径一致；
3. **恢复** `recover(nodeId, action, meta)`：`retry / rewind / skip / fail / nudge / ask(转人工)`，另有 `approve/reject` 处理审批；动作写审计，异常节点在节点列表红色高亮、可一键恢复。

### 4.9 产出聚合（交付台）

- `Mission.aggregateOutputs()`：按节点/Pack 汇总证据产物 + run 深链 + 记忆 + Token；
- console 模式收口时 `collectConsoleOutputs` 经 `/api/v1/pack/topics/:taskId/files` 收集各 Pack 题目录产物；
- 结果写 `final.outputs`，交付台/交付报告直接渲染。

### 4.10 RunnerChannel：OpenCode 只是一层可替换接口

**设计目的：BH 不只绑定 OpenCode；OpenCode 是接口层，可替换、可扩展。** BH 保有自己的会话层：

- `lib/channel.js`：`RunnerChannel` 抽象——`run(node, ctx)` / `sendCommand(nodeId, text)` / `transcript(nodeId)`；OpenCode 适配器只是其中一个实现（`sendToRunner` 钩子绑定会话），未来换执行后端不伤 BH；
- **BH 侧简要会话**：每个节点一份 transcript（`control/superagent/missions/<id>/sessions/<nodeId>.jsonl`），页面即时查看，**一定程度脱离 OpenCode TUI**；git/TUI 深链仍是二选一的「完整视图」入口；
- **简易命令直发节点**：`nodeCommand(nodeId, text)`——内置命令（继续/停止/重试/跳过/状态）由引擎确定性处理；其余文本作为补充指令并入下一次运行的【人工指令】区（`buildPrompt` 已支持），页面即时看到反馈（ack/队列条数）；
- `stop` 后节点进入 `held` 状态（挂起等待人工指令），`continue` 恢复排队；命令与反馈全部进审计 + 会话。

---

## 5. 页面交互设计（简单易用）

**已接入 bh-web 真实路由**（原「编排模板/编排实例」占位菜单点亮）：

| 路由 | 视图 | 内容 |
|---|---|---|
| `/flows/templates` | FlowTemplates.vue | 模板列表（团队/个人分层标记）+「用此模板创建」对话框（需求/cron/自动审批） |
| `/flows/instances` | FlowInstances.vue | Mission 实例列表（状态/Token/时钟）+ 手动 tick |
| `/flows/instances/:id` | FlowInstanceDetail.vue | 节点表（状态/进度/时间窗）+ **节点命令直发**（状态/继续/停止/重试/跳过/补充指令）+ 恢复 + 变更（审计）+ 审批卡 + 事件流 + 跨节点记忆 + 产出聚合 |

- 数据通路：`/api/v1/superagent/*`（特性开关）；交互预览（办公室/交付台/节点操作）已单文件验证，四视图逐步并入；
- 简洁/详细：默认简洁；技术细节进「详细」。

三段式 + 一个总览：

1. **工作台（总览）**：模板库（一键预览应用）+ Mission 列表（状态/进度/下一步）+ 夜间窗口色带。
2. **编辑（Plan）**：画布（阶段泳道/拖 Pack/连线/多选/右键/undo）+ 节点浮层（全部 schema 字段，高级折叠）+ 模板参数表单。
3. **运行（Run）**：Mastra 式——
   - 图视图：节点状态着色、高亮实际走过的路径、跳过分支灰显、循环 badge、夜间窗口图标；
   - 时间线视图：步骤 + 时长 + attempt 实时更新；
   - 悬浮 run 面板：Run next step / 继续 / 取消 / 回退；
   - 节点浮层：input/output JSON、记忆、证据、**「查看运行过程」→ git 跳转**（题目录/run 详情/commit）；
   - 右侧：审批卡（通过/驳回）、异常卡（跳过/重试/转人）、事件流。
4. **简洁/详细**：默认简洁；技术细节进「详细」。

交互红线（沿用已验证）：
- Pack 拖入画布、任务/Pack 双栏、缩放/缩略图、Ctrl 多选、右键菜单、undo/redo；
- 节点不单独 cron；计划线=「不早于」，窗口=「可执行时间段」。

---

## 6. 管家 agent（融融管家）

- 一个常驻 agent 会话（复用融融），职责：
  1. **拆解**：需求 → 5 段式 plan（调研/设计/实现/验证/归档）+ 每节点 pack/prompt/验收/时间窗；
  2. **模板匹配**：需求 → 推荐模板 → 预览；
  3. **异常归因**：失败/卡点 → 原因 + 建议（重试/跳过/回退/转人）；
  4. **复盘**：收口 → 模板候选（人审后发布）；
- 全部**提案-提交**：管家只产出 plan/建议，engine 校验（环/准入/预算/权限），人确认；
- 夜间静默：窗口外管家只做归因与排队，不打扰人；
- 管家不替代确定性层——这正是 L-调度控制权 的结论。

---

## 7. 统一团队流程模板（通用研发五段式）

`superagent/templates/missions/rd-5step.yaml`：

```yaml
schemaVersion: 1
id: rd-5step
name: 通用研发流程
version: 1.0.0
params: [requirement, systemIds, deadline, budget]
defaults:
  maxParallel: 2
  timeWindow: { days: [1,2,3,4,5,6,0], from: "20:00", to: "08:00" }
  canAsk: once
  maxAttempts: 3
nodes:
  - id: research    # 调研（prompt）
  - id: design      # 设计（workflow · 人工验收）
  - id: impl        # 实现（workflow · 准入=design 产物 · 人工验收）
  - id: verify      # 验证（script · qa-e2e Pack）
  - id: retro       # 归档（script）
```

模板治理与数据隔离（多用户分发，非个人工具）：

- **公用模板**：`blend-heart/superagent/templates/missions/`（git 管理，负责人合并发布；应用内不审批、应用先预览——已定稿 U/V）；
- **个人模板**：`~/.config/blend-heart/superagent/templates/missions/`（个人优先，同名覆盖团队版；不进 BH）；
- **运行状态**：`control/superagent/`（gitignored，团队可见的调度状态）；
- **流程产出**：一律在工作区 `design-docs/`（super-blend-heart，按 Pack output 落盘），**blend-heart 保持纯净**；
- **交付分发**：`bh-releases/` 保留目录结构文件包 + MANIFEST(SHA-256) + 合并说明（根 AGENTS.md §0.3）；
- **产出聚合**：`mission.final.outputs` = 按节点/Pack 汇总的证据产物 + run 深链 + 记忆 + Token，供交付台展示（Pack 题目录产物由 console 模式 `collectConsoleOutputs` 收集）。

---

## 8. 真实跨系统模拟（test-blend-heart）

用 `test-blend-heart` 模拟一个跨系统需求：

> **需求**：mall-admin 与 mall-goods 两系统打通「商品规格同步」——admin 编辑规格后，goods 侧 5 分钟内可见；要求兼容老接口、可回滚。

- 节点：调研（两系统接口差异）→ 设计（同步方案+回滚）→ 实现（admin 发事件 + goods 消费）→ 验证（qa-e2e 契约/回归）→ 归档；
- 覆盖：跨节点记忆（调研结论→实现）、准入（实现要求 design.md 存在）、验收（qa-e2e 报告）、人工审批（设计）、夜间窗口、一次 failOnce 重试、一次卡点自动跳过、git 跳转；
- 产物落 `design-docs/`，run 走真实 scheduler（或 stub 模式先跑逻辑）。

---

## 9. 测试与提示词优化

- 引擎单测（node:test）：tick 幂等、窗口判断、跳过、回退、循环上限、记忆白名单、准入、进出提示词注入、canAsk 策略；
- 矩阵扩展：mission 异常用例（约 15 条）；
- UI 冒烟：图/时间线/浮层/git 跳转/审批；
- **跑 3 遍**：每次记录失败与归因，改 entry/exit/pack prompt 后重跑，版本化记录（prompt-loop.md）。

---

## 10. GitHub 参考清单（已调研）

| 用途 | 项目 |
|---|---|
| 引擎语义 | [openworkflow](https://github.com/openworkflowdev/openworkflow)（steps/signal/sleep/replay）、[Temporal](https://github.com/temporalio/temporal) |
| 框架备选 | [Mastra](https://github.com/mastra-ai/mastra)（workflow/suspend/Studio 交互） |
| 平台参考（不嵌入） | [n8n](https://github.com/n8n-io/n8n)、[trigger.dev](https://github.com/triggerdotdev/trigger.dev)、[Inngest](https://github.com/inngest/inngest) |
| 设计参照 | [Claude Code dynamic workflows](https://code.claude.com/docs/en/workflows.md)、[DSH Super-agent](https://github.com/deepseek-ai/dsh-superagent-prototype) |

---

## 11. 落地顺序

1. 模块骨架 + 特性开关；
2. MissionEngine 薄引擎 + BhPort（先 stub 模式）；
3. 节点高级语义（窗口/跳过/回退/循环/记忆/验收/准入/进出提示词/提问权限）；
4. 通用研发模板 + 模板应用；
5. 测试 Pack `qa-e2e`；
6. 页面（图+时间线+浮层+git 跳转）；
7. test-blend-heart 跨系统真实模拟；
8. 三遍测试 + 提示词循环优化；
9. 管家 agent；
10. 文档/交付包。
