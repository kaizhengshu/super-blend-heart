# bh-dev-assist OmO plan-build 切片① Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地 `bh-dev-runtime` 空壳+装配序、`bh-plan`/`bh-build` 内角色、`/bh-start-work`→build、意图/批准门禁，生产改为三插件。

**Architecture:** 第三插件 `bh-dev-runtime` 按 `config → managers → tools → hooks` 装配；仅 `active_pack===bh-dev-assist` 启用。薄壳 `@bh-dev-assist` 路由；规划/执行落到 primary agents `bh-plan` / `bh-build`。

**Tech Stack:** OpenCode plugin ESM（对齐 `bh-pack-skills.js`）、现有 `bh-dev-assist-config.mjs` / `bh-topic-contract-lib.js` / `bh-route-lib.js`。

**Spec:** [`../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md`](../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md)

## Global Constraints

- 不依赖 `oh-my-openagent` npm。
- 产物根仍为 `../design-docs/bh-dev-assist/<topic>/`。
- `goal` / `ultrawork` / `team` / `runtime.continuation` / `runtime.background` 默认 false；切片①不实现续跑与 Background。
- 非 `bh-dev-assist` Pack：插件加载但重逻辑 no-op。

---

### Task 1: Config SSOT + TopicStageManager

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-dev-assist-config.mjs`
- Modify: `blend-heart/config/bh-dev-assist.yaml`
- Modify: `blend-heart/config/bh-dev-assist.example.yaml`
- Create: `blend-heart/.opencode/lib/bh-dev-runtime/topic-stage-manager.js`
- Create: `blend-heart/verification/scripts/test-bh-dev-runtime-slice1.mjs`

**Interfaces:**
- Produces: `loadBhDevAssistConfig` 合并后含 `runtime.*`；`createTopicStageManager(root)` → `{ isPackActive, resolveTopic, readStatus, writeStatus, planHasTodos, ensureStartWork }`

- [x] **Step 1:** 扩展 DEFAULTS 与 yaml 的 `runtime` 块（见 design §Config）。
- [x] **Step 2:** 实现 TopicStageManager（最新 `bh-dev-assist` topic；读写 `agent_status.json`；检测 `plan.md` 的 `## 待办`）。
- [x] **Step 3:** 写/跑 `test-bh-dev-runtime-slice1.mjs` 覆盖 config merge + planHasTodos + stage 写入。

---

### Task 2: Runtime plugin（managers → tools → hooks）

**Files:**
- Create: `blend-heart/.opencode/lib/bh-dev-runtime/create-runtime.js`
- Create: `blend-heart/.opencode/plugins/bh-dev-runtime.js`

**Interfaces:**
- Consumes: TopicStageManager、`loadBhDevAssistConfig`、`readActivePack`、`switchPrimaryAgent`（从 route-lib）
- Produces: PluginModule `{ id: "bh.dev-runtime", server }`
- Tools: `bh_runtime_ensure_role`、`bh_runtime_start_work`
- Hooks: `tool.execute.before`（intent 拦非 design-docs 的 edit；工人禁 `task`）

- [x] **Step 1:** `createRuntime(ctx)` 按装配序返回 `{ tools, hooks, dispose }`。
- [x] **Step 2:** 插件入口接 OpenCode；pack 非 bh-dev-assist 时返回空 hooks/tools。
- [x] **Step 3:** 测试脚本断言插件模块可 import 且 `id` 正确。

---

### Task 3: Agents + commands + 文档三插件面

**Files:**
- Create: `blend-heart/.opencode/agents/bh-plan.md`
- Create: `blend-heart/.opencode/agents/bh-build.md`
- Modify: `blend-heart/.opencode/agents/bh-dev-assist.md`（薄壳）
- Modify: `blend-heart/.opencode/command/bh-start-work.md` → `agent: bh-build`
- Modify: `blend-heart/.opencode/lib/bh-route-lib.js` `HOST_PLUGINS`
- Modify: `blend-heart/.opencode/opencode.json`
- Modify: `blend-heart/plugin/tools/bh-doctor/index.mjs`
- Modify: `blend-heart/.opencode/plugins/README.md`
- Modify: `blend-heart/modules/bh-dev-assist/workflow-outline.md`
- Modify: `design-blend-heart/specs/2026-07-20-dual-plugin-onboarding-design.md`（修订为三插件让步说明）
- Modify: `blend-heart/modules/bh-dev-assist/_template/agent_status.json`（next_agent 提示）

- [x] **Step 1:** 新增 plan/build agents；瘦身壳。
- [x] **Step 2:** HOST_PLUGINS / opencode.json / doctor 三插件。
- [x] **Step 3:** 跑 `node plugin/tools/bh-doctor/index.mjs` 期望绿。
- [x] **Step 4:** 跑 slice1 测试脚本期望 PASS。

---

## Spec coverage (self-review)

| Spec 切片①项 | Task |
|--------------|------|
| runtime 空壳+装配序 | 2 |
| bh-plan / bh-build + 壳 | 3 |
| /bh-start-work→build | 2+3 |
| 门禁 | 2 |
| HOST_PLUGINS/doctor/文档 | 3 |
| 无 OmO npm / 产物路径不变 | Global |
