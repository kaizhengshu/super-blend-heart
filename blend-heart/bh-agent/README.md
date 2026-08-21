# bh-agent · 融融

底座核心智能体。导引 blend-heart 怎么用；**跑批监工**（`batch_supervisor`）是其中一项能力。

| 路径 | 作用 |
|------|------|
| [`agents/bh-rongrong.md`](./agents/bh-rongrong.md) | 人格 SSOT |
| [`control/companion.yaml`](./control/companion.yaml) | `functions.batch_supervisor`（提示词 `instruction`） |
| `reports/{runId}.md` | L2 验收报告（运行时生成，不入库） |
| `dialogues/{runId}.md` | 融融 ↔ 执行 Agent 留痕（运行时生成，不入库） |

逻辑在 [`.opencode/lib/bh-agent-lib.js`](../.opencode/lib/bh-agent-lib.js)：`classifyDecision` · `clarifyForWorker` · `agentTick` · `chatWithRongrong`。

OpenCode 要能对话，须加载 [`.opencode/agents/bh-rongrong.md`](../.opencode/agents/bh-rongrong.md)，且控制台为实连（`BH_BATCH_STUB=0`）并已开启 OpenCode 链接。

盯场提示词与次数上限在 Console「定时任务 → 融融监看」改。
