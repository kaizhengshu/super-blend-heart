# Design: bh-dev-assist 抄 OmO plan-build（机制移植）

**Status:** Accepted  
**Date:** 2026-07-20  
**Principles:** 学机制不挂包 · Pack 隔离 · SSOT · 同壳分期 · YAGNI  

**Related:** [`STARTUP-FLOW.md`](../omo-study/STARTUP-FLOW.md) · [`18-bh-crosswalk.md`](../omo-study/modules/18-bh-crosswalk.md) · [`2026-07-20-dual-plugin-onboarding-design.md`](./2026-07-20-dual-plugin-onboarding-design.md) · `modules/bh-dev-assist/workflow-outline.md`

## Problem

`bh-dev-assist` 已在文档层对齐 OmO「意图 → 计划 → 批准 → start-work → 执行」，但仍是**单 Agent 兼任**规划与指挥；缺少 OmO 式的：

- plan / build **角色隔离**（防上下文漂移）
- 宿主侧 **managers → tools → hooks** 装配与门禁
- 可分期增强的续跑 / Background

同时对标明确：**不**整仓依赖 `oh-my-openagent` npm，不合成单入口巨石。

## Goal

1. 对外仍是 `@bh-dev-assist`（新人少记名字）。  
2. 对内自动切 `bh-plan` / `bh-build`，纪律对齐 OmO Prometheus → Atlas。  
3. 新增生产插件 `bh-dev-runtime`，按 OmO 依赖方向自研装配；能力目标含弱续跑与 Background（分期）。  
4. 产物路径与 Pack SSOT 不变。

## Decisions（已锁定）

| 代号 | 选择 |
|------|------|
| 依赖 | **B**：不挂 OmO 包，机制自研移植 |
| 角色 | **3**：薄壳 `@bh-dev-assist` + 内角色 `bh-plan` / `bh-build` 自动切换 |
| 能力 | **L**：目标含 Background + 装配序；Team/tmux 后置 |
| 插件面 | **P2+1**：保留 pack-skills + welcome，**新增** `bh-dev-runtime` |
| 落地 | **A**：同壳分期 ①门禁+内切 → ②弱续跑 → ③Background |

### 修订双插件设计

[`2026-07-20-dual-plugin-onboarding-design.md`](./2026-07-20-dual-plugin-onboarding-design.md) 原「禁止第三生产插件」对本设计**让步**：生产改为三插件。叙事仍是「挂载 + 欢迎 +（可选对用户透明的）开发运行时」；welcome 不教 runtime。

## Architecture

```mermaid
flowchart TB
  subgraph host [生产三插件]
    PS[bh-pack-skills]
    SW[bh-session-welcome]
    RT[bh-dev-runtime]
  end
  subgraph pack [bh-dev-assist Pack]
    Shell["@bh-dev-assist 薄壳"]
    PlanA[bh-plan]
    BuildA[bh-build]
    Workers[default-dev-agents]
  end
  subgraph runtime [bh-dev-runtime 装配]
    Cfg[load bh-dev-assist.yaml]
    Mgr[Managers]
    Tools[Tools]
    Hooks[Hooks]
  end
  PS -->|skills.paths| pack
  SW -->|开题| Shell
  Shell -->|stage intent/plan| PlanA
  Shell -->|/bh-start-work| BuildA
  BuildA --> Workers
  RT --> Cfg --> Mgr --> Tools --> Hooks
  Hooks -.-> PlanA
  Hooks -.-> BuildA
```

**硬规则**

- 不依赖 OmO npm。  
- 产物根：`../design-docs/bh-dev-assist/<topic>/`（相对 blend-heart）；不另起 `.omo/`。  
- 依赖方向：`config → managers → tools → hooks`，禁止反装。  
- 重逻辑仅当 `active_pack === bh-dev-assist`；其它 Pack 插件加载但 no-op。

## Roles / commands / stage machine

| 内角色 | ≈ OmO | 阶段 | 职责 |
|--------|-------|------|------|
| `bh-plan` | Prometheus | intent / plan / approved | 意图闸门、写 `plan.md` / `plans/*`、等人批；默认不改业务代码 |
| `bh-build` | Atlas | execute / verify / deliver | 读待办、派工人、勾选、验收波、收口 |

`@bh-dev-assist`：开题/续跑路由 + 阶段映射；真正干活时切到内角色（复用 welcome 切 Agent 能力）。

阶段：`intent → plan → approved → execute → verify → deliver → done`（`agent_status.json`）。

| 门禁 | 规则 |
|------|------|
| 意图未点头 | hooks 拦/警告业务仓 `edit`（切片①可先强提示，再硬拦） |
| 未批准 | 禁止进入 `execute` |
| `/bh-start-work` | 校验 `plan.md` 含 `## 待办`；`stage=execute`；切 `bh-build` |
| `/bh-stop` | 停续跑；不强制改 stage |
| `/bh-handoff` | 交接摘要；可停续跑 |

命令绑定：`/bh-start-work` → agent `bh-build`。

## `bh-dev-runtime` layers

| 层 | 内容 | 不做 |
|----|------|------|
| Managers | `TopicStageManager`；切片③ `BackgroundManager` | Team / tmux / SkillMcp |
| Tools | start-work / stop / handoff 副作用；薄委托（一工一系统） | 完整 OmO `task_*` / `team_*` |
| Hooks | Intent/批准门禁；plan 待办格式；工人禁递归 `task`；切片② idle 弱续跑 | 56 hooks 丛林、默认强闭环 |

## Config SSOT

扩展 [`config/bh-dev-assist.yaml`](../../blend-heart/config/bh-dev-assist.yaml)（及 example）：

```yaml
runtime:
  enabled: true
  continuation:
    enabled: false
  background:
    enabled: false
  gates:
    intent_block_edits: true
    require_approval: true
```

现有 `goal` / `ultrawork` / `team` 默认保持 `false`；与 `runtime.continuation` 正交。

## Phased delivery

| 切片 | 交付 |
|------|------|
| **①** | runtime 空壳+装配序；`bh-plan`/`bh-build`；壳自动切；`/bh-start-work`→build；门禁；`HOST_PLUGINS`/doctor/文档三插件 |
| **②** | session.idle 弱续跑 + `/bh-stop`；continuation 默认关 |
| **③** | Background launch/poll/wake；有后台禁纯 sleep |

## Error handling

| 情况 | 行为 |
|------|------|
| 无 topic / status 坏 | 命令与续跑 no-op + 人话开题提示 |
| 缺 `## 待办` | `/bh-start-work` 拒绝切 build |
| hook/manager 创建失败 | safeCreate 跳过；不拖垮 welcome/挂载 |
| Background 失败 | 记状态、唤醒父会话报错 |
| dispose | 停 poll / 清续跑；防泄漏 |

## Non-goals

- 依赖或嵌挂 `oh-my-openagent`
- Team / tmux / 多 harness
- 用 `.omo/` 取代 design-docs
- 默认打开强 goal / ultrawork
- 欢迎 + 挂载 + runtime 合成单巨石

## Acceptance

- [x] 生产三插件；doctor 绿；非 bh-dev-assist Pack 不受 runtime 重逻辑影响（切片①）  
- [x] 开题壳 → bh-plan / `/bh-start-work` → bh-build；工人禁递归 hook；门禁（切片①）  
- [x] 切片②：开 continuation 后 idle 可 nudge；`/bh-stop` 立刻停（实现已落地；默认关，人工开 continuation 验）  
- [x] 切片③：Background 可 launch/poll/wake；有后台时纯 sleep 被拦（默认 `runtime.background.enabled: false`）  
- [x] 无 OmO npm；产物路径不变  

## Out of scope follow-ups

- Team Mode / tmux  
- 完整 OmO task 账本  
- 强 goal 闭环默认开启  
