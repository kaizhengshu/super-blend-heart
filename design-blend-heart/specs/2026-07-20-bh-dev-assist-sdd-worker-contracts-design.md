# Design: bh-dev-assist SDD 规格真源 + 工人契约层

**Status:** Accepted  
**Date:** 2026-07-20  
**Principles:** 兼容已有 Pack · SDD 规格为编码真源 · 契约可扩展 · 不硬路由 · YAGNI  

**Related:**  
- [`modules/bh-dev-assist/workflow-outline.md`](../../blend-heart/modules/bh-dev-assist/workflow-outline.md)（人读流程真源）  
- [`modules/bh-dev-assist/module.yaml`](../../blend-heart/modules/bh-dev-assist/module.yaml)（stage id SSOT）  
- [`modules/bh-dev-assist/capabilities.yaml`](../../blend-heart/modules/bh-dev-assist/capabilities.yaml)（派活菜单，本设计扩展之）  
- [`2026-07-20-bh-dev-assist-omo-plan-build-design.md`](./2026-07-20-bh-dev-assist-omo-plan-build-design.md)（plan/build 薄壳与 runtime）

## Problem

派活目前只有「意图类 → 工人」菜单 + Agent 提示词：

- 没有机器可读的工人 **inputs / outputs**，后期加节点成本高、纪律靠自觉。  
- 工人职责与 SDD（Spec-Driven Development）不对齐：缺「澄清 → 规格 → 按规格实现 → 对照规格验收」的清晰产物链。  
- `report-agent` / `analysis-history-agent` 与编排职责重叠或过碎。  
- 顺序靠 `plan.md` 待办（可保留），但缺「阶段可派哪些类、FE∥BE」的配置表达；**不要**另起一套与 `module.yaml` stages 冲突的流程真源。

## Goal

1. 采用 **Spec-Driven Development**：`spec.md` + `specs/<系统ID>.md` 为编码与验收真源；`plan.md` 仍管推进、依赖与验收波指针。  
2. 在 **现有** `capabilities.yaml` 上扩展契约（stages / inputs / outputs / parallel），不新建平行菜单；**不**新建覆盖 outline 的 `process.md` 真源（若日后拆 `process.yaml`，stage id 必须 ∈ `module.yaml`）。  
3. 明确工人去留与 I/O；`bh-plan` / `bh-build` 只编排，填契约、过门禁。  
4. 后期加节点：加 agent + 白名单 + capabilities 一条即可。  
5. 前后端编码 **允许并行**；一 task 仍一系统。

## Non-Goals

- 代码硬路由（按 stage 自动选工人并填 prompt）。  
- 废掉 `plan.md` / `plans/` 或改名既有 stage id。  
- 第一期强制 runtime 全量校验（可后置；工人禁递归 task 已有）。  
- 把 `cross-impact` 做成工人（保持 hourly skill + consult 注记）。

## Decisions（已锁定）

| 项 | 选择 |
|----|------|
| 抽象层 | **契约层**：机器可读 I/O；编排填齐；可选轻校验；非硬路由 |
| 方法论 | **Spec-Driven Development**：规格为编码/验收真源 |
| 规格落盘 | **总规格 + 分系统规格**：`spec.md` + `specs/<系统ID>.md` |
| 开工门禁 | 人批准计划 **且** 规格后才 `/bh-start-work`（并入现有 `approved` / `human_approve_plan`，不新 stage id） |
| 历史摸底 | **并入** `requirement-researcher`；删除独立 `analysis-history-agent` |
| 澄清主聊 | **researcher 主聊**（含 Superpowers brainstorm 纪律）；`bh-plan` 只收产物、派写规格、落计划、催批准 |
| 交付报告 | **删除** `report-agent`；`deliver` 由 `bh-build` + `/bh-handoff` 写 `feedback.md` / `handoff.md` |
| 并行 | **允许** backend ∥ frontend；实例顺序仍以本题 `plan.md` 为准 |
| 配置落点 | **优先扩 `capabilities.yaml`**；兼容 `workflow-outline.md` + `module.yaml.stages` |
| plan vs build | **保持二分**；共享契约，category 按阶段白名单不同 |

## Architecture

```text
人
 └─ @bh-dev-assist（薄壳，按 stage 切）
      ├─ bh-plan（规划编排）
      └─ bh-build（执行编排）
            │
            ▼
      capabilities.yaml（菜单 + 契约 + parallel_allowed）
            │
            ▼
      工人（禁再开 task）
```

### 与已有设计的关系

| 已有 | 本设计 |
|------|--------|
| `workflow-outline.md` | 仍为人读流程真源；补 SDD / 契约 / FE∥BE / 角色去留 |
| `module.yaml` stages | **id 不动**；`outputs` / `provides.workers` / `artifact_map` 追加 |
| `capabilities.yaml` | **扩展**，不另起第二菜单 |
| `plan.md` 待办 | 仍定本题实例顺序与依赖 |
| 「一工一系统」 | 保留：一次 task 一个系统 ID；FE∥BE = 两个 task 可同时飞 |
| 简单路径 / FP 可选 | 语义不变 |

### 宏观顺序：配置 vs 实例

- **配置（capabilities）**：阶段可派哪些 category、默认可并行边、工人 I/O。  
- **实例（plan.md）**：本系统依赖、待办编号、哪几条实际并行。  
二者互补，不是二选一。

## 产物树（追加，不删旧）

```text
../design-docs/bh-dev-assist/<topic>/
  task-topic.md
  plan.md
  plans/<系统ID>.md
  agent_status.json
  clarify.md                 # 新：澄清 + 现状/历史要点
  spec.md                    # 新：总规格（跨系统契约）
  specs/<系统ID>.md          # 新：分系统规格（编码真源）
  feedback.md / handoff.md   # 已有 deliver
```

- **推进真源：** `plan.md`（待办 / 验收波 / 指针）。  
- **编码与验收真源：** `spec.md` + `specs/<系统ID>.md`。  
- `plans/<系统ID>.md`：保留为执行备忘 / 必读路径；不与规格抢「行为定义」权威。

## 工人契约

### 规划期（`bh-plan` 可派）

| Category | Agent | Inputs | Outputs |
|----------|-------|--------|---------|
| `research` | `requirement-researcher` | topic 路径、已知系统线索、是否改已有能力 | 主聊澄清完成；`clarify.md`；短结论 |
| `design` | `analysis-agent` | `clarify.md`、系统列表、约定/地图入口 | `spec.md`、`specs/<系统ID>.md`；短结论 |
| `consult` | （无工人） | — | 读 stacks / 按需 `bh-hourly-cross-impact` |

### 执行期（`bh-build` 可派）

| Category | Agent | Inputs | Outputs | Notes |
|----------|-------|--------|---------|-------|
| `backend` | `backend-coding-agent` | 总/分规格、`plans/<id>`、仓 `AGENTS.md`、系统 ID | 业务代码 + 变更说明；短结论 | ∥ frontend |
| `frontend` | `frontend-coding-agent` | 同上 | 同上 | ∥ backend |
| `gateway_test` | `gateway-agent` | 规格契约段、系统 ID | 假处理/桩；短结论 | optional |
| `gateway_test` | `unit-test-agent` | 后端规格 + 实现线索 | JUnit（或仓约定）；短结论 | 待办驱动，通常后端后 |
| `validate` | `validation-agent` | 规格、验收波、改动摘要 | 对照规格的验收记录；短结论 | verify 阶段 |

### 删除

- `analysis-history-agent`（并入 researcher）  
- `report-agent`（deliver 由 build 完成）  
- capabilities 中 `history`、`deliver`（指向 report）类别移除或改注记

### `capabilities.yaml` 扩展示意

```yaml
version: 2
defaults:
  one_task_one_system: true
  parallel_allowed:
    - [backend, frontend]

categories:
  - id: research
    stages: [intent, plan]
    agents: [requirement-researcher]
    inputs: [topic_dir, system_hints, modifying_existing]
    outputs: [clarify.md]
  # … design / backend / frontend / gateway_test / validate / consult
```

`stages` 取值必须属于 `module.yaml.workflow.stages[].id`。

## 编排纪律

### `bh-plan`

1. 派 researcher 主聊澄清（brainstorm 纪律；含历史/现状）。  
2. 派 analysis 写规格。  
3. 落/更新薄 `plan.md` + `plans/`（引用规格路径）。  
4. 人批准 → `agent_status.stage=approved`；提醒 `/bh-start-work`。  
5. 禁止改业务仓实现。

### `bh-build`

1. 确认 `approved`（或等价开工）且规格在盘。  
2. 按 `plan.md` 待办派工；填契约 inputs；FE∥BE 在允许时并行。  
3. 验收对照规格；deliver 自写反馈/交接。  
4. 禁止大改规格/范围（打回 plan 重批）。  
5. 一般不自己写大段业务实现。

### Runtime

| 做 | 不做 |
|----|------|
| 工人再开 task → 拒（已有） | 自动选工人 / 硬编码流水线 |
| （可选后置）缺必填产物路径 → 拒或警告 | 解析短结论语义是否合格 |
| （可选后置）stage∉category.stages → 警告 | 替代 `plan.md` 排队 |

第一期实现以 **yaml + agent 文案 + 模板 + outline/module 同步** 为主；校验可另 slice。

## 规划期 → 执行期主路径

```text
researcher 主聊 → clarify.md
  → analysis → spec.md + specs/*
  → bh-plan 落 plan.md → 人批准
  → /bh-start-work
  →（按待办）backend ∥ frontend → gateway? → unit-test → …
  → validation（对照规格）
  → bh-build deliver / handoff
```

## 加新节点（扩展性）

1. 新增 `.opencode/agents/...` + plan/build `permission.task`  
2. `capabilities.yaml` 增加 category（stages / inputs / outputs / parallel）  
3. `workflow-outline.md` 补一行人话  
4. 如需：`module.yaml` `provides.workers` 追加  

编排代码不写死工人名分支（校验若做，只读契约表）。

## 实现范围建议（后续 plan 再拆）

**Slice A — 契约与角色文案（无强制校验）**  
扩 capabilities；改/删工人 agent.md；同步 plan/build permission 与派活表；researcher brainstorm；analysis=规格作者；码农/validation 认规格；删 report/history；模板加 clarify/spec；outline + module.yaml 同步。

**Slice B —（可选）轻校验**  
派活前检查 outputs 路径约定；stage 与 category 一致性警告。

## Risks

| 风险 | 缓解 |
|------|------|
| researcher 主聊在子会话 UX 差 | 契约写明多轮问人、澄清完成才交回；若实践差可改回 plan 主聊（契约仍成立） |
| `plans/` 与 `specs/` 双写漂移 | outline 写明权威：行为看规格；plans 只备忘 |
| capabilities 字段膨胀 | 过挤再拆 `workers/*.yaml` 并由 capabilities 引用，菜单仍一份 |

## Spec self-review

- 无 TBD 占位；规格路径与门禁已显式。  
- stage id 与 module 一致；不与 outline 抢 SSOT。  
- 范围可单独立项；硬路由与第一期强制校验已划出 Non-Goals。  
- 「一工一系统」与 FE∥BE 已消歧：一 task 一系统，两 task 可并行。
