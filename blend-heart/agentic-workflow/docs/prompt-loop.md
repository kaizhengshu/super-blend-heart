# prompt-loop · 提示词循环优化记录

> 原则：每次真实跑完后记录失败归因 → 改 entry/exit/pack prompt → 重跑 → 记录版本。跑 3 遍起。

## 迭代 1（2026-12-15 · rd-5step v1.0.0）

- 场景：mall-admin ↔ mall-goods 商品规格同步（--auto --fast，夜间窗口）
- 结果：succeeded；impl failOnce → 自动重试成功；chaos=stuck 时 sync-doc 卡点自动跳过。
- 归因与修正（本轮为代码问题，记录为 prompt 规则）：

| # | 现象 | 根因 | 修正 |
|---|---|---|---|
| 1 | research 一直 waiting_window | 模板 days 被解析成字符串数组，`days.includes(2)` 失败 | time.js days 统一 `map(Number)`（代码） |
| 2 | impl 准入「检查未通过 l;i;n;t」 | `check: lint` 字符串被按字符遍历 | port 把 check 归一为数组（代码） |
| 3 | retro 写未声明记忆键被 warn | 出口 agent 写了 verify 的记忆键 | **prompt 规则 v1.1**：出口自检增加「只写本节点 memoryWrite 声明键」 |
| 4 | admission 事件每 tick 刷屏 | 无节流 | 事件按签名去重（代码） |

- prompt 版本 v1.1（下一次迭代用）：
  - exitPrompt 追加：「只写本节点声明的记忆键；未声明键忽略」；
  - verify 节点 entryPrompt 追加：「先加载 qa-run 清单，逐项留证据」；
  - research entryPrompt 追加：「把系统 ID 从 project_map.md 解析成本机路径」。

## 迭代 2（2026-12-15 · rd-5step v1.1）

- 2a 夜间完整跑：succeeded · 58k tokens（v1.1 提示词无回归；retry/验收/记忆全绿）。
- 2b 白天窗口外：research 正确落 `waiting_window`，不派工——符合「晚间 Token 免费」语义。
- 归因与修正：

| # | 现象 | 根因 | 修正 |
|---|---|---|---|
| 1 | 白天跑完 exit 1 像「失败」 | 挂起等待窗口与失败混淆 | run-mission 区分 `EXIT_WAIT`（exit 2，正常挂起）与 `EXIT_FAIL`（exit 1） |
| 2 | 会话反馈缺失 | 节点只有审计无会话 | **能力新增（非 prompt）**：RunnerChannel + `nodeCommand` 内置命令/补充指令 + BH 侧 transcript |

- prompt 版本 v1.2（下一次迭代用）：
  - research exitPrompt 追加：「若项目不存在相关接口，先写『差异为空』结论，不要臆造」；
  - verify entryPrompt 追加：「报告必须列证据路径，无证据不得写 pass」；
  - retro entryPrompt 追加：「把『可复用模板变更』列为一节，供人审后发布」。

## 迭代 3（2026-12-15 · 注入异常验证卡点）

- 注入「调研节点臆造结论」（diff.md 声称存在 specV9、缺回滚策略）：
  1. qa-e2e verify 按验收口径拦截 → 节点失败、Mission failed（**修复：sim 模式端口回报 failed 不再被引擎掩盖为 done**——这正是卡点的意义）；
  2. 融融管家确定性归因：`[verify] 执行失败 → 重试/跳过/转人工`；
  3. 人工处置：变更 research `exitPrompt`（v1.2「无差异不得臆造；必须明确回滚策略」）→ 回退重跑 research 及下游；
  4. 重跑后 research 产出正确结论 → verify 通过 → Mission succeeded（research attempt=2）。
- 结论：**「出点提示词 + 验收口径 + 归因 + 变更 + 回退」闭环成立**；v1.2 提示词进入模板。

## 待办迭代

- 迭代 4（后续）：真实 OpenCode/融融实连跑一轮，把 report.checks 与证据路径接进准入事实；按失败样例继续收紧 prompt。
