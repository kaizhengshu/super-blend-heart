# bh-dev-assist OmO plan-build 切片③ Implementation Plan（Background）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 在 `bh-dev-runtime` 增加 **BackgroundManager**（子会话 launch→poll→parent-wake）及「有后台任务时禁止纯 sleep」守卫；默认 `runtime.background.enabled: false`。

**Architecture:** 对齐 OmO STARTUP-FLOW managers 层：BackgroundManager 持有子会话账本；tools 暴露 `bh_runtime_bg_launch` / `bh_runtime_bg_status`（命名可微调）；hooks 在 `tool.execute.before` 拦截 bash 纯 sleep；`event`/poll 完成后唤醒父会话。不实现 Team/tmux。

**Tech Stack:** OpenCode `client.session` API（与 welcome / switchPrimaryAgent 同源）、现有 runtime 装配序。

**Depends on:** 切片①；建议切片②先完成（stop 与 dispose 共用）。

**Spec:** [`../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md`](../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md) 切片③

## Global Constraints

- 不引入 OmO npm；不实现 `team_*` / tmux。
- background 默认关。
- dispose 必须停 poll，防泄漏。
- 子会话失败须唤醒父会话并报告错误，禁止静默丢。

---

### Task 1: BackgroundManager

**Files:**
- Create: `blend-heart/.opencode/lib/bh-dev-runtime/background-manager.js`
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/create-runtime.js`

**Interfaces:**
- Produces: `createBackgroundManager({ root, client })` → `{ launch, list, hasActive, dispose }`
- launch({ parentSessionID, agent, prompt }) → childSessionID
- poll：定时查子会话完成 → parent-wake（system reminder / prompt）

- [x] **Step 1:** 最小账本（Map）；launch 建子会话。
- [x] **Step 2:** poll + wake；失败路径写 status。
- [x] **Step 3:** dispose 清定时器。

---

### Task 2: Tools + sleep guard

**Files:**
- Modify: `create-runtime.js` / `bh-dev-runtime.js`
- Create: `blend-heart/verification/scripts/test-bh-dev-runtime-slice3.mjs`

- [x] **Step 1:** tools：`bh_runtime_bg_launch`、`bh_runtime_bg_status`（仅 background.enabled）。
- [x] **Step 2:** `tool.execute.before`：若 hasActive 且 bash 参数匹配纯 `sleep N`，throw。
- [x] **Step 3:** 单测：sleep 守卫正则；manager dispose；enabled=false 时工具不注册。

---

### Task 3: Docs + config

**Files:**
- Modify: `workflow-outline.md`、howto、example yaml
- Modify: design spec Acceptance 勾选切片③

- [x] **Step 1:** 文档说明何时开 background、与薄委托关系。
- [x] **Step 2:** doctor/测试全绿。
