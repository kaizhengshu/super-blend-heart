# Token Meter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task with verification checkpoints.

**Goal:** 在 blend-heart 中落地可插拔的 token 健康观测、OpenCode 适配、40M 白天预算窗口、控制台配置/查询，并用跑批与真实 Pack 任务验证效果。

**Architecture:** L0 宿主适配器只把 OpenCode/未来宿主事件转换为标准 observation；L1 底座负责上下文关联、幂等和 JSONL 事实落盘；L2 负责 token 口径/估算/聚合；L3 负责预算、告警和控制台 API/UI。统计失败 fail-open，不阻塞正常调用。

**Tech Stack:** Node.js ESM、现有 bh-console-api、Vue/Vite bh-web、JSONL/JSON 本地存储、现有 batch runner、Node 内置测试脚本。

**Spec:** `design-blend-heart/specs/2026-09-08-token-meter-设计.md`

## Global Constraints

- 不修改 `blend-heart/vendor/`、`config/project_map.md`、密钥或 `.env`。
- 事件默认不保存 prompt/response 原文，只保存 hash、长度、来源和 token 元数据。
- `token_observation` 与计算/预算分层；OpenCode 只存在于 L0 adapter。
- 09:00–18:00 Asia/Shanghai 团队共享硬上限 40,000,000 tokens；18:00–09:00 团队内部不限量但继续监控 provider quota 和异常速率。
- 统计失败不能阻塞模型调用、Pack 装载或跑批。
- 所有新逻辑必须有 focused test；runtime 变更后跑 `bh-doctor`，console 变更后重建并重启 console。

### Task 1: Create standard observation kernel

**Files:**
- Create: `blend-heart/.opencode/lib/bh-token-observation-lib.js`
- Create: `blend-heart/.opencode/lib/bh-token-usage-lib.js`
- Create: `blend-heart/.opencode/lib/bh-token-observation-test.mjs`
- Create: `blend-heart/control/token-meter/budget.yaml`

**Interfaces:**
- `createObservation(input) -> observation`
- `appendObservation(root, observation) -> { ok, duplicate }`
- `normalizeUsage(input) -> { usage, source, confidence }`
- `readBudget(root) -> budget`
- `evaluateBudget(snapshot, budget, now) -> decision`

- [ ] Define schema fields for base/pack/task/session/run/observation/model/usage/result/correlation.
- [ ] Implement append-only daily JSONL under `.bh-base/token-meter/events/` with idempotency by event/request/logical-call key.
- [ ] Implement measured vs estimated vs unknown accounting and fail-open behavior.
- [ ] Implement windowed budget parser for team-daytime 09:00–18:00 40M and off-peak unlimited.
- [ ] Add focused tests for duplicate events, provider usage, heuristic fallback, window boundaries, and hard-limit decisions.

### Task 2: Add OpenCode adapter and runner integration

**Files:**
- Create: `blend-heart/tools/bh-token-meter/opencode-adapter.mjs`
- Create: `blend-heart/tools/bh-token-meter/reconcile.mjs`
- Modify: `blend-heart/tools/bh-batch-runner/opencode-message-lib.mjs`
- Modify: `blend-heart/tools/bh-batch-runner/index.mjs`
- Create: `blend-heart/tools/bh-token-meter/test-opencode-adapter.mjs`

**Interfaces:**
- `normalizeOpenCodeAssistantMessage(info, meta) -> observation`
- `reconcileSessionMessages(messages, priorIndex) -> observations`
- `recordRunObservation(root, runContext, observation) -> void`

- [ ] Normalize `AssistantMessage.tokens/cost/providerID/modelID` without reimplementing provider pricing.
- [ ] Track OpenCode version, API surface, sessionID/messageID and raw usage shape.
- [ ] Use message API reconciliation as durable source; treat SSE as optional low-latency discovery.
- [ ] Integrate runner run/session/pack/topic metadata without blocking run completion.
- [ ] Add fixtures for success, auth failure, retry, multi-step, missing usage and duplicate reconciliation.

### Task 3: Add console API for overview, budget and events

**Files:**
- Create: `blend-heart/tools/bh-console-api/token-meter-api.mjs`
- Modify: `blend-heart/tools/bh-console-api/index.mjs`
- Create: `blend-heart/tools/bh-console-api/test-token-meter-api.mjs`
- Modify: `blend-heart/tools/bh-console-api/README.md`

- [ ] Add GET overview/timeseries/events/alerts and GET+PUT budget endpoints.
- [ ] Add server-side validation for overlapping windows, timezone, limits and policy enums.
- [ ] Return consumed/in-flight/reserved/forecast and next effective time.
- [ ] Record config audit version and changedBy without credentials.
- [ ] Add API smoke tests against temporary data root or isolated fixture.

### Task 4: Add bh-web budget and health views

**Files:**
- Create: `blend-heart/bh-web/src/views/TokenMeterView.vue`
- Create: `blend-heart/bh-web/src/components/token-meter/TokenBudgetTimeline.vue`
- Create: `blend-heart/bh-web/src/components/token-meter/TokenHealthCards.vue`
- Modify: `blend-heart/bh-web/src/router/index.js`
- Modify: `blend-heart/bh-web/src/App.vue`
- Modify: `blend-heart/bh-web/src/api.js`

- [ ] Add Token 观测 navigation entry.
- [ ] Render 09:00–18:00 40M and 18:00–09:00 unlimited timeline.
- [ ] Render health cards for host/provider/context/retry/compaction/ledger/budget.
- [ ] Add editable budget window form with validation, preview and save effectiveAt.
- [ ] Build with Vite and perform browser/API smoke flow.

### Task 5: Platform capability registration and docs

**Files:**
- Modify: `blend-heart/registry/system-capabilities.yaml`
- Create: `blend-heart/registry/token-meter.yaml`
- Modify: `blend-heart/docs/howto/上手.md`
- Modify: `design-blend-heart/CURRENT.md`
- Modify: `design-blend-heart/show_docs/diagrams/01-base-architecture.html`

- [ ] Register `token_observation` and `token_meter` as platform capabilities with fail-open/degrade semantics.
- [ ] Keep Pack override disabled for the observation kernel.
- [ ] Document configuration, privacy, adapter extension and 40M window.
- [ ] Update architecture snapshot and diagram only for the new platform capability boundary.

### Task 6: End-to-end verification and simulation

**Files:**
- Create: `blend-heart/verification/scripts/test-token-meter-e2e.mjs`
- Create: `test-blend-heart/fixtures/token-meter/README.md`
- Modify: `test-blend-heart/run.mjs` only if a stable acceptance hook is needed

- [ ] Run focused kernel, adapter and API tests.
- [ ] Run multiple scheduled-task shapes: prompt, batch/研发 topic, cron-like repeated run, retry/failure case.
- [ ] Run at least one real Pack development task and one responsible-task simulation with explicit no-destructive/no-secret constraints.
- [ ] Verify measured/estimated split, per-run attribution, 40M daytime decision, nighttime unlimited decision, alert de-duplication and health cards.
- [ ] Run `node tools/bh-doctor/index.mjs`, `node run.mjs` where applicable, rebuild/restart console, and capture exact outcomes.

