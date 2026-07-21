# bh-dev-assist OmO plan-build 切片② Implementation Plan（弱续跑）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 在 `bh-dev-runtime` 上增加 session.idle **弱续跑**（todo/checkbox nudge）与可靠的 `/bh-stop`；默认 `runtime.continuation.enabled: false`。

**Architecture:** 扩展 createHooks 桶（continuation）；读 `plan.md` 未勾待办 + `agent_status.stage∈{execute,verify}` 时，idle 事件向会话注入短提醒。`/bh-stop` 与 tool `bh_runtime_stop` 写 session 级 stop 旗标，续跑钩子立即跳过。

**Tech Stack:** 现有 `bh-dev-runtime`、`bh-dev-assist.yaml`、`command/bh-stop.md`。

**Depends on:** 切片①已落地（[`2026-07-20-bh-dev-assist-omo-plan-build-slice1.md`](./2026-07-20-bh-dev-assist-omo-plan-build-slice1.md)）

**Spec:** [`../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md`](../specs/2026-07-20-bh-dev-assist-omo-plan-build-design.md) 切片②

## Global Constraints

- 不实现强 goal 闭环（`features.goal` 仍默认 false，与弱续跑正交）。
- continuation 默认关；开启后仍可用 `/bh-stop`。
- 仅 `active_pack===bh-dev-assist`。
- idle 去抖 ≥500ms（对齐 OmO event idle 去重思路）。

---

### Task 1: Stop flag + continuation manager

**Files:**
- Create: `blend-heart/.opencode/lib/bh-dev-runtime/continuation-manager.js`
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/create-runtime.js`
- Modify: `blend-heart/.opencode/command/bh-stop.md`

**Interfaces:**
- Produces: `createContinuationManager(root)` → `{ isStopped(sessionID), stop(sessionID), clear(sessionID), shouldNudge({ stage, planText }) }`

- [x] **Step 1:** 内存 Map（sessionID→stopped）；dispose 清空。
- [x] **Step 2:** `shouldNudge`：stage 为 execute/verify 且 plan 仍有 `- [ ]`。
- [x] **Step 3:** tool `bh_runtime_stop` + 更新 `/bh-stop` 命令文案要求调用该 tool。

---

### Task 2: event hook idle nudge

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/create-runtime.js`
- Modify: `blend-heart/.opencode/plugins/bh-dev-runtime.js`
- Create: `blend-heart/verification/scripts/test-bh-dev-runtime-slice2.mjs`

- [x] **Step 1:** 当 `runtime.continuation.enabled` 时注册 `event` 处理 `session.idle`（名称以宿主实测为准）。
- [x] **Step 2:** 去抖；未 stop 且 shouldNudge 时用 `client.session.prompt` 或等价注入一句「待办未完，继续推进」。
- [x] **Step 3:** 单测：shouldNudge / stop 旗标；插件在 continuation 关时不挂重逻辑。

---

### Task 3: Docs

**Files:**
- Modify: `blend-heart/docs/howto/工作流-bh-dev-assist.md`
- Modify: `blend-heart/config/bh-dev-assist.example.yaml`（注释说明切片②）

- [x] **Step 1:** 文档写清如何开 continuation 与如何 stop。
- [x] **Step 2:** 跑 slice1+slice2 测试与 doctor。
