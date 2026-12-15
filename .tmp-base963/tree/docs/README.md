# docs/ — 知识库

Day-1：[`howto/上手.md`](./howto/上手.md)

开会稿落在 `../design-docs/`（勿在本树再建开会专用目录）。

| 类型 | 放什么 |
|------|--------|
| `howto/` | **使用说明书**（上手 / 开题 / 切 Pack / 登记 / 维护者接入） |
| `maintainers/` | 底座维护入口 |
| `stacks/` | 技术栈约定（索引 + 按需单文件） |

**沉淀类（有正文再建目录）：** `cases/` · `pitfalls/` · `domain/` · `decisions/`（ADR）。

本树放可复用知识；Pack 产物落在 `../design-docs/<pack>/`。

相关代码：[`../.opencode/lib/bh-dev-runtime/`](../.opencode/lib/bh-dev-runtime/)（Pack 独有）· 共用引擎在 [`../.opencode/lib/`](../.opencode/lib/)（`bh-agents-proximity` 等）· 插件 [`../.opencode/plugins/README.md`](../.opencode/plugins/README.md) · 工作流 [`howto/工作流-bh-dev-assist.md`](./howto/工作流-bh-dev-assist.md)。

---

## 运行时各文件（流程大白话）

**共用能力引擎**在 `.opencode/lib/` 顶层；**Pack 独有**（题/阶段/开工）在 `bh-dev-runtime/`。插件 `bh-dev-runtime` 只做装配。

### 整条流程

1. 插件加载 → `create-runtime` 看配置和当前 Pack，决定挂哪些共用引擎、是否挂 topic tools。
2. 开题后盘上有 `agent_status.json` + `plan.md` → **题本与阶段** 由 `topic-stage-manager` 管（仅 assist）。
3. 规划纪律靠提示词；工人仍禁止再开子任务。
4. 人批准后开工 → 切到 `bh-build`，按 `plan.md` 勾待办往下做。
5. （可选）闲着还有未勾待办 → **弱续跑** 轻轻催一句（默认关）；人喊停就真停。
6. 摸某个目录的文件时 → 顺手塞附近的 **AGENTS.md** 约定。
7. 上下文要被压缩时 → **先存指针**；压完 → **提醒先读盘**，别装记得旧聊天。

### 每个文件干啥

#### `bh-dev-runtime/create-runtime.js` — 总装车间

**作用：**装好共用引擎 +（assist 时）topic tools，挂上 OpenCode 的工具和钩子。

#### `bh-dev-runtime/topic-stage-manager.js` — 题本与进度条（仅 assist）

**作用：**认「现在做哪一题」、读/写 `agent_status.json`、看 `plan.md` 待办、按阶段映射 `bh-plan` / `bh-build`、`ensureStartWork`。

#### `bh-continuation-manager.js` — 轻催办引擎（共用）

**作用：**会话闲下来时，若仍有未完成 todo，隔一会儿 nudge。策略在 `control/continuation/` + `bh-continuation-lib`。

#### `bh-agents-proximity.js` — 就近贴条（共用）

**作用：**读写文件后向上找最近 `AGENTS.md`，塞进工具结果（每会话每文件一次）。

#### `bh-compaction-preserve-runtime.js` — 压缩防失忆（共用）

**作用：**压缩前注入配置指针；压缩后发恢复提示。配置在 `bh-compaction-preserve-lib` + `control/compaction-preserve/`。

### 谁听谁

```text
人 / 模型
    │
    ▼
create-runtime（接线）
    ├── tools / hooks
    ├── topic-stage-manager     ← Pack 独有：题、阶段、开工
    ├── bh-continuation-manager ← idle 轻催（可选）
    ├── bh-agents-proximity     ← 摸文件后贴邻近 AGENTS
    └── bh-compaction-preserve-runtime ← 压缩前存、压缩后捞
```

改某一块行为：改对应零件；挂不挂 hook 由 `create-runtime` + `packs/*/system-capabilities.yaml`（及 continuation / compaction-preserve 策略）决定。
