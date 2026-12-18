# 验收清单 · BH 动态流程编排（superagent）· 最终核对版

> 全部要求逐条核对。状态：✅ 闭环验证 / ⚠️ 部分（已实现，未端到端验证）/ ❌ 未做。
> 验证方式：单测 39/39 + CLI 四场景 + 真实控制台集成测试 + **浏览器 CDP 闭环巡检**（2026-12-15）。

## A. 原始任务要求

| # | 要求 | 状态 | 证据 |
|---|---|---|---|
| 1 | 调研 GitHub 成熟项目参考 | ✅ | Z-动态流程编排调研（OpenWorkflow/Mastra/Temporal/trigger.dev 实测数据）；Y-ClaudeCode |
| 2 | 架构改造：独立模块、解耦、特性开关 | ✅ | blend-heart/superagent（lib 除 bh.js 外零 BH import）；SUPERAGENT_ENABLED 默认关 |
| 3 | 页面简单易用、流程通畅、无报错 | ✅ | 浏览器巡检：模板/实例/详情三页 console 报错=0；创建→tick→会话→删除全链路点击通过 |
| 4 | 管家 agent 全局统筹 | ⚠️ | 拆解/匹配/归因/复盘 + `/superagent/butler/ask`（stub 离线归因已验）；**实连融融会话的 LLM 文本未端到端验证** |
| 5 | 夜间 Token 免费 → 节点可执行时间段 | ✅ | timeWindow 跨天；白天 waiting_window → 夜间派工（迭代2b EXIT_WAIT + 集成测试夜间注入） |
| 6 | 框架优先 + 统一团队流程模板 | ✅ | rd-5step（五段式）；页面「用此模板创建」一键建 Mission |
| 7 | 人工跳过 | ✅ | 节点跳过按钮（含理由审计）+ 引擎测试 |
| 8 | 卡点自动跳过 | ✅ | autoSkipOnStuck + canAsk:never；CLI chaos=stuck 全链路 |
| 9 | 流程回退 | ✅ | 节点「回退」按钮（重置节点及下游，attempt++）+ 引擎测试 |
| 10 | 循环 | ⚠️ | 引擎 loop（while+maxLoops）有测试；**console 模式 loop 未跑真实 run** |
| 11 | 跨节点记忆 | ✅ | 页面记忆卡实时展示；白名单读写有测试 |
| 12 | 节点验收 | ✅ | approval 人工审批卡（页面通过/驳回）+ exitPrompt 自检 |
| 13 | 准入标准 | ✅ | admission.requires 产物依赖；runner 从证据自动推导 facts；缺产物不派工（测试） |
| 14 | 进入/出口提示词卡点 | ✅ | buildPrompt 注入；迭代3 实测「臆造结论被卡点拦截→变更→回退→正确」 |
| 15 | 动态生成 + 固定两种流程 | ⚠️ | 固定=模板实例化 ✅；动态=管家 proposePlan 为确定性骨架，**真 LLM 拆解未接** |
| 16 | test-blend-heart 真实模拟跨系统需求 | ✅ | mall-admin↔mall-goods 规格同步：真 console 集成测试 + CLI 四场景 |
| 17 | 创建通用研发流程 | ✅ | rd-5step 模板（调研→设计→实现→验证→归档）+ qa-e2e 验证节点 |
| 18 | 自主决定安装 skill/软件 | ✅ | 新增 qa-e2e Pack+agent+SKILL（未装第三方软件，沿用现有栈） |
| 19 | 测试多走几遍 | ✅ | 单测 39/39 多轮回归；CLI 夜间/白天/卡点/臆造四场景反复跑 |
| 20 | 循环优化提示词 | ✅ | prompt-loop.md 迭代 1–3（v1.1 记忆白名单、v1.2 防臆造卡点，均验证） |
| 21 | Pack 增加测试丰富度 | ✅ | qa-e2e（契约/回归/端到端/报告）注册进 registry |
| 22 | 节点运行可视化人机体验 | ✅ | 四份单文件预览（办公室拟人化/时间线/交付台/节点操作）+ bh-web 真实视图 |
| 23 | 节点点击 git 查看运行过程 | ⚠️ | run/job 深链（batch/runs）已实现；**未做 git commit 深链** |
| 24 | 异常：卡节点 / 中断询问 / 禁提问节点 | ✅ | 卡点自动跳过、Attention 分级、held+命令恢复、canAsk:never（均有测试） |

## B. 后续追加要求

| # | 要求 | 状态 | 证据 |
|---|---|---|---|
| 25 | 产出聚合可视化 | ✅ | 交付台预览 + 详情页「产出聚合」卡（final.outputs 含 Pack 题目录产物+run 深链） |
| 26 | 节点人工操作：聊天/变更/恢复 | ✅ | 页面命令直发/变更对话框（审计+回退提示）/恢复六动作/会话抽屉，浏览器点击通过 |
| 27 | 数据隔离：公用模板 BH、个人模板 ~/.config/blend-heart | ✅ | purity 测试 4 项（个人优先覆盖、路径隔离） |
| 28 | BH 纯净性：产出在 super-blend-heart design-docs | ✅ | purity 测试；交付状态在 control/superagent（gitignored） |
| 29 | 团队分发（非个人工具） | ✅ | bh-releases/superagent-0.1.0（37 文件 + MANIFEST SHA-256 + 合并说明） |
| 30 | OpenCode 仅接口层；BH 保有会话层；页面命令直发 | ✅ | RunnerChannel 抽象 + transcript + nodeCommand 内置命令（浏览器会话抽屉打开验证） |
| 31 | 真实操控 BH 控制台测试 | ✅ | 集成测试真实起 console-api 走 HTTP；浏览器 CDP 驱动真实页面 |
| 32 | 页面无报错、UI 美观、功能闭环 | ✅ | 三页 console 报错=0；创建→跳转→tick 反馈→会话→命令→删除确认 全点击通过；房屋风格对齐现有控制台 |

## C. 已知差距（诚实清单）

1. ⚠️ 管家「实连融融会话」的 LLM 回复未端到端验证（端点通，stub 归因验证过）；
2. ⚠️ 动态生成：LLM 需求拆解未接（现为确定性五段式骨架）；
3. ⚠️ console 模式 loop 节点未跑真实 run；
4. ⚠️ git 深链为 batch/runs 页链接，未直接跳 git commit；
5. ⚠️ 办公室/交付台等高档可视化仍为单文件预览，未并入 bh-web（功能视图已闭环）；
6. ❌ 提示词迭代 4（真实 OpenCode/融融实连跑一轮并按失败样例再收紧 prompt）未做。

## 一键复验

```bat
cd blend-heart\superagent
node --test "tests/*.test.mjs"                    :: 39/39
node tests\cdp-recon.mjs                          :: 浏览器闭环巡检（需控制台 8787 运行中）
cd ..\..
node superagent\cli\run-mission.mjs --auto --fast
node superagent\cli\run-mission.mjs --auto --fast --chaos fabricate
node superagent\cli\package-release.mjs
```
