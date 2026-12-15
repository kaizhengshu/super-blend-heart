# bh-dev-assist 总纲（跨系统交付）

> **目的**：把跨系统需求从「说清楚」推进到「可验收交付」。  
> **主路径**：意图闸门 → 澄清/规格 → 计划落盘 → 人批准 → `/bh-dev-assist-start-work` 执行 → 验收收口。

编排入口：`@bh-dev-assist`（薄壳）→ 对内 **`bh-plan`（规划）/ `bh-build`（执行）** 按阶段切换。  
运行时插件：`bh-dev-runtime`（门禁 / start-work；弱续跑按配置）。  
产物根：`../design-docs/bh-dev-assist/<topic>/`（相对 blend-heart）。  
开题：`node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic <题名> [--system-ids a,b]`。系统可留空，只用于启动阶段帮助收敛；实际范围以本题目录最终规格/计划产物为准，空系统不阻塞开工。明确填写系统时仍须落对应分规格与分计划。

---

## SDD：规格 vs 计划

| 真源 | 文件 | 管什么 |
|------|------|--------|
| **编码与验收** | `spec.md` + `specs/<系统ID>.md` | 行为、边界、跨系统契约、可测验收 |
| **推进与备忘** | `plan.md` + `plans/<系统ID>.md` | 待办勾选、依赖顺序、验收波指针、必读路径 |

行为看规格；执行备忘看 plans。不另起平行流程 SSOT——本 outline 是人读流程真源；**stage id 以本节阶段表为准**，`dispatch.yaml` 的 `stages` 须 ⊆ 此表。

---

## 怎么选路径

| 复杂度 | 怎么干 | 何时 |
|--------|--------|------|
| **简单** | 直接在 `@bh-dev-assist` 对话改 | 单仓、几处改动、当场能完 |
| **复杂 + 要可控** | **对齐意图 → 澄清/规格 → 写计划 → 人批 → `/bh-dev-assist-start-work`** | 跨系统、要交接、要可验收（**默认推荐**） |

跨系统研发默认走 **可控路径**。

---

## 主路径（可控）

```text
意图对齐 → researcher 主聊澄清 → clarify.md
  → analysis 写规格 → spec.md + specs/*
  → 薄 plan 落盘 → 人批准 → /bh-dev-assist-start-work → 按系统执行 → 验收波 → 交付/交接
```

| 阶段 id | 人话 | 做什么 | 产物 / 门禁 |
|---------|------|--------|-------------|
| `align` | 对齐要干什么 | 问题、做到哪算完、**非目标**、系统 ID、依赖、红线 | 口头对齐；**未点头不改业务代码** |
| `plan` | 澄清 → 规格 → 薄计划 | researcher 主聊 → `clarify.md`；analysis → `spec.md` / `specs/`；再落可勾选待办 | `clarify.md`、`spec.md`、`specs/`、`plan.md`、`plans/` |
| `approved` | 等人批 | 人明确说批了 / 可以开工（计划 **且** 规格） | 门禁：人批准 |
| `execute` | 按系统干 | `/bh-dev-assist-start-work` 后进入；**一工一系统**；允许 **backend∥frontend**；工人禁再开 task 树 | 对照规格实现；勾掉 `plan.md` 待办；维护 `agent_status.json` |
| `verify` | 验收波 | 对照总/分规格 + 验收波；失败可重试（默认 ≤2） | 清单全勾或记清缺口 |
| `deliver` | 收口 | **由 `bh-build`** 写短交付说明、反馈、`/bh-update-topic-progress`（记进度；无独立 report 工人） | `feedback.md`（进度进 `topic-progress.md`） |
| `done` | 完 | 停自动续跑 | stage=`done` |

`agent_status.json` 记：`stage`、`active_system`、`verify_retry`、下一手。

---

## 计划与规格长什么样

**总规格 `spec.md`：** 范围/非目标、跨系统契约、分规格索引、可测验收。  
**分规格 `specs/<系统ID>.md`：** 本仓行为与边界（编码真源）。  
**澄清 `clarify.md`：** 问题/目标、非目标、现状/历史要点、开放问题、人确认。

**总计划 `plan.md`（薄）必须能回答：**

- 目标 / 非目标  
- 系统列表 + 依赖顺序（分规格 + 分计划链接）  
- 跨系统契约要点 + 规格路径  
- **`## 待办`**：`- [ ] 1. …`（可勾选；执行时改 `- [x]`）  
- **`## 验收波`**：`- [ ] V1. …`  
- 当前指针（stage / active_system）

**分计划 `plans/<系统ID>.md`：** 改动面、接口、必读路径、单系统验收——**不与规格抢行为定义权威**。  
一次深读一个系统；别把所有分计划灌进一轮对话。

可选（非强制阶段）：大需求待办很多时可编号 `FP-<领域>-<序号>`（如 `FP-api-001`），写入 `plan.md` / 分计划；小改不必。

---

## 执行纪律

1. **只有** `/bh-dev-assist-start-work`（或人明确「按计划开工」）后才进入 `execute`。  
2. **澄清硬门**：`clarify.md` 的「人确认」必须由人在对话中点头后才能勾选；未确认不得写规格、不得进入批准。  
3. **分规格 / 分计划硬门**：涉及几个系统，就落几份 `specs/<系统ID>.md` 与 `plans/<系统ID>.md`；禁止只写总 `spec.md`/`plan.md` 塞满多仓细节。执行时 **一 task 一系统**，对照该系统分规格。  
4. 主编排读 `plan.md` 待办，按依赖派活；自己一般不写业务实现。  
5. 派活带：目标、系统 ID、必读（总/分规格 + 分计划 + 仓根 `AGENTS.md`）、禁止项。  
6. 工人只回**短结论**；细节落盘。  
7. 工人 **禁止再开 task 树**；**一 task 一系统**。  
8. **FE∥BE**：`dispatch.yaml` `defaults.parallel_allowed` 允许 backend∥frontend；实例顺序仍以本题 `plan.md` 为准。  
9. 跨仓影响：按需 `bh-hourly-cross-impact` / 地图，不默认灌全文。  
10. **已删** `analysis-history-agent`（历史摸底并入 researcher）、`report-agent`（deliver 由 build）。

派活菜单 / 工人契约：[`dispatch.yaml`](./dispatch.yaml)。
---

## 简单路径

- **简单**：意图对齐后可直接改；仍建议落最小 `plan.md` 待办（方便交接）。  
- **交接 / 记进度**：`/bh-update-topic-progress`（命令常在，无 yaml 开关）。  
- **弱续跑**：`packs/*/system-capabilities.yaml` 的 `weak_continuation` + `control/continuation/`（默认关）；停催用工具 `bh_continuation_stop` / `bh_runtime_stop`。  

---

## 角色一览

| 角色 | 职责 |
|------|------|
| `@bh-welcome` | 开题选 Pack / 续跑 |
| `@bh-dev-assist` | 薄壳入口，按 stage 切到 plan/build |
| `@bh-plan` | 意图闸门；派 researcher → clarify → analysis → spec；落薄 plan；催批准 |
| `@bh-build` | `/bh-dev-assist-start-work` 后按待办执行；verify / deliver / 记进度 |
| `bh-worker-researcher` | 主聊澄清（含历史摸底）→ `clarify.md` |
| `bh-worker-analysis` | 写总/分规格 |
| `bh-worker-backend` / `frontend` / `gateway` / `unittest` / `validation` | 对照规格干活；短结论；禁递归 task |
| `bh-dev-runtime` | 门禁、开工、弱续跑、压缩保全 |
