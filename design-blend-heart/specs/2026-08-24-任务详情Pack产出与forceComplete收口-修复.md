# 任务详情 Pack 产出展示 与 forceComplete 环境阻塞收口 — 修复设计

> 日期：2026-08-24 · 状态：已落地 · 触发：run-20260824-140702-cc708e 复盘

## 背景

批跑 run-20260824-140702-cc708e（job-tmahyx · superpowers · forceComplete）复盘发现两个问题：

1. 控制台「研发任务详情」的 **Pack 产出为空**，且文案「与开题目录同路径 · 下列为 Pack 写入的规格 / 计划 / 文档」不准确。
2. 换性能较差的模型执行同类任务时，forceComplete 作业陷入「融融反复 confirm 不要转待用户 ↔ 执行 Agent 反复 completed=false」的死循环直到轮次用尽。

## 问题 1：Pack 产出展示

### 根因

- 题契约约定题目录在 pack output 下（`design-docs/<pack>/<task_id>/`），但部分 Pack（如 superpowers）把规格/计划写到 **pack output 根的兄弟目录**（`specs/`、`plans/`），题目录内只有 `task-topic.md` + `topic-progress.md` 两个 seed。
- `bh-topic-files-lib.js` 只按题目录扫树：题目录无 seed 外文件 → Pack 产出空；`sameAsTopic` 恒为 true → 展示错误文案。
- 实际产物路径已由 `topic-progress.md` 的 `native_hint` 记录（账本桥接语义成立），展示层未读取。

### 修复

`blend-heart/.opencode/lib/bh-topic-files-lib.js`：

- 读取题目录 `topic-progress.md` 的 `native_hint`，解析 pack output 根下、题目录之外且存在的文档/目录，构建 `outputTree`（相对 pack output 根）。
- 题目录自身非 seed 产物也并入同一视图（前缀为题目录名），避免切换后丢失。
- 存在题目录外产物时，`outputRoot` 切换为 pack output 根，`sameAsTopic=false`；否则维持原逻辑（`sameAsTopic=true`）。

`blend-heart/bh-web/src/components/TopicFileTree.vue`：

- `sameAsTopic=false` 时产出树改用 `outputTree`；`artifactPaths` 基址改用 `outputRoot.abs`。
- 文案改为「Pack 产出目录：<路径> · 与开题目录不同路径（记录于 topic-progress）」，不再虚构同路径。

## 问题 2：forceComplete + 环境阻塞收口

### 根因

- 完成确认系统提示词「若尚未完成，设 completed 为 false」没有区分「本机可执行步骤未做」与「因环境缺失工具无法执行」；弱模型把后者一律判 false。
- 融融判 needs_user 后 forceComplete 降级为 confirm，继续发同一套提示词 → 执行 Agent 依旧 false → 死循环。
- 已有「completed=true + blocked_reason → verified」握手，但依赖执行 Agent 先判 true，弱模型走不到。

### 修复

`blend-heart/tools/bh-batch-runner/opencode-completion-lib.mjs`：

- 重写完成口径：环境缺失工具/授权导致的不可执行步骤 ≠ 未完成；`completed=true` + `blocked_reason`/`open_question` 才是正解。
- 新增 `FORCE_COMPLETE_WORKER_BLOCK`：forceComplete 作业没有转待用户出口，环境阻塞直接 `completed=true`，禁止返回 false 等人再确认。
- `composeCompletionAskPrompt(user, { forceComplete })` 支持追加该段（默认不追加，L1 路径不变）。

`blend-heart/.opencode/lib/bh-agent-lib.js`：

- 结构化握手新增确定性收口：**forceComplete && completed=false && blocked_reason/open_question/summary 命中本机缺失工具（mvn/JAVA_HOME/MySQL）→ 直接 verified**（source=forceComplete_env_blocked），不依赖融融模型强弱，杜绝 confirm 死循环。
- confirm 回帖改走 `composeCompletionAskPrompt("", { forceComplete })`，把完成口径与强制完成段发给执行 Agent。
- 三处 `composeRongrongIdlePrompt` 调用透传 `forceComplete`。

`blend-heart/.opencode/lib/bh-local-env-lib.js`：

- 新增 `envMissingToolLabels(snapshot)` 供收口判据确定性匹配。
- 融融 envFacts 增加 forceComplete 环境阻塞直接 verified 的指引。

`blend-heart/.opencode/lib/bh-supervisor-prompt-lib.js`：

- 系统规则增加 forceComplete 特例（优先于 action 规则）：环境阻塞的部分完成即按完成验收，不转 needs_user、不反复 confirm。
- `composeRongrongIdlePrompt` 在 forceComplete 时追加固定说明段。

## 验收

- `verification/scripts/test-topic-files-api.mjs`：superpowers 题目录返回 `sameAsTopic=false` 且产出树含 `plans/...`；bh-dev-assist 题目录仍 `sameAsTopic=true`。
- `verification/scripts/test-companion-agent.mjs`：新增「forceComplete + 环境阻塞 completed=false → verified」用例；原有「completed=false 不 verified」用例不变。
- `verification/scripts/test-batch-runner-fixes.mjs`：forceComplete 追加 worker 块、默认不追加。
- `node tools/bh-doctor/index.mjs` 全绿；`bh-web` vite build 通过。
