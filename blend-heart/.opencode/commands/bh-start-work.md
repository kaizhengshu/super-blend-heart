---
description: 计划已批准后开工；执行老师按 plan 待办一步步带
agent: bh-build
---

# /bh-start-work

人已经把事说清楚、计划也点头了。现在换执行老师上场，按待办一步步带——不着急，先把地图念一遍再动笔。

## 你要做的

1. 优先调 `bh_runtime_start_work`（校验澄清已确认、总/分规格与分计划、plan 待办；写 `stage=execute`、切到 `bh-build`）。若拒绝，把缺什么念给人听，回规划补齐再开。  
2. 确认本题目录：`../design-docs/bh-dev-assist/<topic>/`  
3. `read` `plan.md` 与 `agent_status.json`  
4. 写明 `active_system`（依赖顺序里第一个还没做完的系统）  
5. **用人话安顿一下**，再动手（像老师开课前的「今天学什么」）：

```text
好，我们开工。

这题：{topic}
现在：按计划执行（bh-build）
进度：待办还剩 {open}/{total} 条未勾
先做系统：{active_system}
第一条待办：{first_open_todo}

做完一项就勾一项。想停随时 /bh-stop。
```

6. **按 `plan.md` 待办勾选推进**；一工一系统；工人禁再开 task 树  
7. 待办做完进验收（`verify`），再交付 / `/bh-handoff`

流程真源：`modules/bh-dev-assist/workflow-outline.md`。

## 不要做的

- 计划没批准就狂改代码  
- 把所有分系统计划一次性灌进对话  
- 忽略已关闭的能力开关（弱续跑 / Background 等）  
- 复述完不说「从哪条待办开干」就埋头改  
- 语气像命令行日志——要像带学生的老师

说人话，短句推进，做完一小步就交代清楚。
