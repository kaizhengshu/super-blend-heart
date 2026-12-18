# agentic-workflow · BH 动态流程编排模块

> 相对独立模块，特性开关 `SUPERAGENT_ENABLED=1` 才启用。老功能零影响。

**维护实际工作流 UI / API？** 先读[现行工作流三层架构与代码索引](docs/workflow-architecture-index.md)，了解调度、节点产出与外层验收的分工。以下为早期 Mission 模块及其控制台合作方式。

- `lib/engine.js` 确定性 Mission 引擎（自研薄引擎，sim/console 双模式）
- `lib/state.js` 状态持久化（context/events/checkpoint，原子写）
- `lib/time.js` 北京时间与可执行时间段判断
- `lib/memory.js` 跨节点记忆（白名单读写）
- `lib/port.js` 端口抽象（stub 实现 + 进出提示词组装）
- `lib/bh.js` **与 BH 控制台的合作层（唯一接缝，纯 HTTP，零 BH 内部 import）**
- `lib/templates.js` 团队流程模板（自带零依赖 YAML 子集解析器）
- `lib/butler.js` 融融管家（拆解/匹配/归因/复盘，提案-提交）
- `templates/missions/` 团队模板（git 管理）
- `cli/register-mission.mjs` 注册 Mission：入口定时 job + 节点一次性 job（经控制台 HTTP）
- `cli/mission-tick.mjs` Mission 的 cron 入口：派工（PATCH 启用→run）→ 回读 → 收口禁用
- `cli/run-mission.mjs` 本地模拟跑（无控制台，fs 端口）
- `cli/stub-node.mjs` 脚本节点占位
- `tests/` node:test：引擎单测 + 模板/管家 + **控制台集成（真实起 console-api 走 HTTP）**

## 与 BH 的合作方式（解耦边界）
| 层 | 归属 | 说明 |
|---|---|---|
| Mission 状态 | superagent 自己 | `control/superagent/missions/<id>/` |
| 入口触发 | BH 定时任务 | 一条 `kind:script` job（cron 归调度器）跑 `mission-tick.mjs` |
| 节点执行 | BH 研发任务 | 普通 job（workflow/prompt/script，Pack 照常）；创建即禁用，触发权归 Mission |
| 界面 | bh-web | SuperAgent 视图（读 engine state + 控制台 API） |

解耦约束：`lib/` 除 `bh.js` 外不 import 任何 `.opencode/lib` 内部实现；`bh.js` 只走控制台 HTTP。

