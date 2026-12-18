# bh-agent · 融融

长期陪伴的个人助手：日常对话、可编辑记忆、持续委托与提醒、主动消息、晨晚回顾。底座导引与**跑批监工**（`batch_supervisor`）是其中的工作能力。

控制台入口为 `/agent/companion`。个人领域独立在 [`personal/`](./personal/)，通过 `/api/v1/agent/personal` 提供服务；不写跑批任务真源。数据位于 `control/agents/personal/`，不入库、不进入升级包。默认北京时间18:00—次日09:00处理后台模型事项，23:00—07:00免打扰，每日后台模型调用上限8次；页面「陪伴节奏」可修改或暂停。提醒到期检查不消耗模型。

融融随主控制台统一启动，入口为 `http://127.0.0.1:8787/agent/companion`。聊天、个人API和后台循环由 `tools/bh-console-api/index.mjs` 挂载；不需要额外启动脚本或独立代理服务。

可以直接说“记住：我喜欢简短回复”“明天早上9点提醒我交材料”“委托：整理一份下周的学习计划”。明确指令会真正保存；复杂/周期事项在「委托」编辑。聊天页和浮窗共用流式会话，取消可保留已生成正文。个人记忆/提醒的保存不要求模型在线。

后台由控制台进程运行，关闭网页仍可工作；关机、休眠或停止控制台时不运行。模型工作依赖已连接的 OpenCode，以独立只读会话执行，结果进入「主动消息」；无法访问的来源与模型错误如实展示。免打扰期间提醒延后，研究结果静默留存。

在「陪伴节奏」可导出或清除个人数据，清除后停止后台，旧的在途结果不会重新写回。聊天历史单独清空；OpenCode自身保留的历史会话不因清除个人数据自动删除。

| 路径 | 作用 |
|------|------|
| [`agents/bh-rongrong.md`](./agents/bh-rongrong.md) | 人格 SSOT |
| [`control/companion.yaml`](./control/companion.yaml) | `functions.batch_supervisor`（提示词 `instruction`） |
| `reports/{runId}.md` | L2 验收报告（运行时生成，不入库） |
| `dialogues/{runId}.md` | 融融 ↔ 执行 Agent 留痕（运行时生成，不入库） |

逻辑在 [`.opencode/lib/bh-agent-lib.js`](../.opencode/lib/bh-agent-lib.js)：`classifyDecision` · `clarifyForWorker` · `agentTick` · `chatWithRongrong`。

OpenCode 要能对话，须加载 [`.opencode/agents/bh-rongrong.md`](../.opencode/agents/bh-rongrong.md)，且控制台为实连（`BH_BATCH_STUB=0`）并已开启 OpenCode 链接。

盯场提示词与次数上限在 Console「定时任务 → 融融监看」改。
