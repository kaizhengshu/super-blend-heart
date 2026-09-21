# Token 观测旁路与 OpenCode 实际用量隔离 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 token 监测改为不阻塞 OpenCode 主链路的异步旁路，并把实际 host usage 与底座提示词参考值分离。

**Architecture:** L0 OpenCode adapter 只负责读取和标注宿主返回的最终 usage；L1 observation kernel 负责纯归一化、幂等和兼容落盘；新增有界异步 queue 负责旁路写入与健康状态。API/UI 以 scope 归属实际 usage，底座注入 token 独立展示。

**Tech Stack:** Node.js ESM、`node:fs/promises`、现有 JSONL ledger、Vue 3/Vite 控制台、Node assert 测试。

**Spec:** `design-blend-heart/specs/2026-09-09-token-observation-sidecar-design.md`

## Global Constraints

- 监测默认 fail-open；不得阻塞模型调用、Pack 装载、跑批或交付。
- 不新增模型请求、不把公司额度接口放入任务请求路径。
- OpenCode 最终 `AssistantMessage.tokens` 是实际 usage；`basePromptReference` 不计入实际 usage。
- 不修改 `blend-heart/vendor/`，不覆盖用户已有未提交改动。
- 运行时事件只写 `.bh-base/token-meter/`，不进入 Git 或发布包。

### Task 1: Extend observation schema and stats

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-token-observation-lib.js`
- Test: `blend-heart/.opencode/lib/bh-token-observation-test.mjs`

- [x] Add `basePromptReference` normalization without changing `usage.totalTokens`.
- [x] Add attribution `mode` (`owner`, `scope-only`, `fallback`) and ensure host-total without explicit segments is not split into base/pack/task owners.
- [x] Add stats for `basePromptReferenceTokens`, `unattributedTokens`, and observation source counts.
- [x] Add tests proving host usage remains measured and base reference is separate.
- [x] Run `node .opencode/lib/bh-token-observation-test.mjs`.

### Task 2: Add bounded asynchronous observation queue

**Files:**
- Create: `blend-heart/.opencode/lib/bh-token-observation-queue.js`
- Modify: `blend-heart/.opencode/lib/bh-token-observation-lib.js`
- Test: `blend-heart/.opencode/lib/bh-token-observation-queue-test.mjs`

- [x] Add async JSONL append helper using `fs/promises` while preserving sync `appendObservation` compatibility.
- [x] Implement `createObservationQueue(root, options)` with `enqueue`, `flush`, `close`, `health`.
- [x] Coalesce same `sessionId + messageId` key and keep latest observation; bound item/byte queue size.
- [x] On writer failure or overflow, return health state and increment counters without throwing from enqueue.
- [x] Test no synchronous append is required by enqueue, overflow is fail-open, flush persists once, duplicate is idempotent.
- [x] Run queue and kernel tests.

### Task 3: Make OpenCode reconciliation sidecar-safe

**Files:**
- Modify: `blend-heart/tools/bh-token-meter/opencode-adapter.mjs`
- Modify: `blend-heart/tools/bh-token-meter/reconcile.mjs`
- Modify: `blend-heart/tools/bh-batch-runner/index.mjs`
- Test: `blend-heart/tools/bh-token-meter/test-opencode-adapter.mjs`

- [x] Deduplicate fetched messages by session/message and keep the last/final usage.
- [x] Stop applying ratio attribution to OpenCode host usage; pass optional `basePromptReference` only.
- [x] Enqueue reconciled observations to the sidecar queue and return queued/written/health metadata.
- [x] Keep reconciliation errors non-fatal and preserve existing runner warning behavior.
- [x] Add tests for intermediate/final update coalescing and fail-open queue errors.
- [x] Run adapter and batch-runner focused tests.

### Task 4: Expose actual-vs-reference API semantics

**Files:**
- Modify: `blend-heart/tools/bh-token-meter/token-meter-api.mjs`
- Modify: `blend-heart/bh-web/src/views/TokenMeterView.vue`
- Test: `blend-heart/tools/bh-token-meter/test-token-meter-api.mjs`

- [x] Return `actualTokens`, `basePromptReferenceTokens`, `unattributedTokens`, and monitor health separately.
- [x] Keep Pack/task/node/module tables based on actual host usage and show owner attribution only when explicit.
- [x] Change labels to clarify “底座提示词参考（不计入实际）”.
- [x] Add a monitor-health card showing queue, dropped events, errors, circuit state, and last flush.
- [x] Run API test and build the frontend.

### Task 5: Documentation and verification

**Files:**
- Modify: `design-blend-heart/CURRENT.md`
- Modify: `design-blend-heart/show_docs/diagrams/01-base-architecture.html`
- Modify: `blend-heart/registry/token-meter.yaml`
- Create: `blend-heart/verification/scripts/test-token-observation-sidecar.mjs`

- [x] Register the fail-open observation capability and sidecar health fields.
- [x] Add a focused integration rehearsal for queue failure, final message deduplication, and normal task continuation.
- [x] Run all token-meter tests, `node tools/bh-doctor/index.mjs`, relevant token-meter E2E, and frontend rebuild.
- [x] Record skipped full acceptance checks if pre-existing fixture gaps remain.
