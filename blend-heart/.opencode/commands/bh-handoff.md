---
description: 换人/换会话交接摘要
agent: bh-dev-assist
---

# /bh-handoff

生成一份给同事（或下一会话）能接着干的交接说明。

## 必写

- topic、产物根路径  
- 当前 `stage` / `active_system`（align|plan|approved|execute|verify|deliver|done）  
- `plan.md` 待办进度（未勾项）与正在看的 `plans/<系统>.md`  
- 已完成 / 未决 / 阻塞  
- `verify_retry`、下一建议动作  
- 相关能力开关（全力干 / Team 等）

落盘建议：`../design-docs/bh-dev-assist/<topic>/handoff.md`，聊天里给短摘要。

说人话，别写成公文。
