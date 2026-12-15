# 自媒体 / 博主怎么总结 Agent：五套框架、三个话术陷阱

> 抓取：2026-11-22 · 来源：公众号、技术社区、个人博客、X
> 说明：这些是**二手总结**，我按「可复现性」而不是「传播量」排序。标注了可信度和「该不该进 BH」。

---

## 0. 结论

1. 热门博主的内容，最后收敛成 **5 套框架**；真正能落到工程里的只有 3 套：
   - **12-Factor Agents**（工程守则）
   - **17 种控制流 + 六问**（架构选型）
   - **Orchestrator-Worker 六条生产实践**（协作纪律）
   另外 2 套（8 Levels、三视角范式地图）是**认知包装**，帮你定位，不帮你实现。
2. **最值得 BH 借的一份**是 Addy Osmani 的 **Factory Model 六步**：
   `Plan → Spawn → Monitor → Verify → Integrate → Retro`。
   它几乎就是 Mission 生命周期的外部验证——而且它把「Retro」写进了流程，这恰好是 BH 的 `AGENTS.md` 能承接的。
3. 中文自媒体最强的不是「新架构」，而是两件事：
   - **控制流选型**：「你缺哪种控制能力，就上哪种架构」——比「哪个框架好」有用得多。
   - **翻车复盘**：多 Agent 上生产后的误差传播、循环委派、账单翻倍。
4. 要警惕三类话术：**把协议当能力**、**把 demo 当生产**、**把 star 当成熟**。

---

## 1. 五套框架

### 1.1 12-Factor Agents（Dex Horthy / HumanLayer，中文版 by 云中江树）

最像「工程守则」的一套，也是中文圈传播最广的。12 条里，有 6 条和 BH 直接相关：

| Factor | 一句话 | BH 对应 |
|---|---|---|
| 1 自然语言 → 工具调用 | 别让模型直接拼 JSON | OpenCode 工具层已有 |
| 2 掌控你的提示词 | Prompt 是代码，要进版本库 | `composeExecutionSystem` / agent md |
| 3 掌控上下文窗口 | 上下文是有限资源，要主动管理 | `compaction-preserve` / 会话压缩 |
| 4 工具就是结构化输出 | 工具调用=一次 schema 约束的输出 | 已有 |
| **5 统一执行状态与业务状态** | 别让「跑到哪」和「业务到哪」分家 | **BH 缺**：run 状态 ≠ mission 状态 |
| **6 简单的启动/暂停/恢复 API** | 长任务必须能停、能续 | **BH 缺**：`needs_user` 是终态 |
| **7 用工具调用与人交互** | 人也是一个「工具」 | 我们的闸门可以按这个建模 |
| **8 掌控你的控制流** | 别把编排交给模型 | 确定性 orchestrator |
| 9 错误压缩进上下文 | 失败信息要短、要能指导重试 | `result.blocked_reason` |
| 10 小而专的 agent | 一个 agent 只干一类事 | 已有 7 个 worker |
| 11 在哪都能触发 | 从 Slack/邮件/CLI 都能发起 | 控制台 + 定时任务 |
| **12 stateless reducer** | 每次执行 = 状态 + 事件 → 新状态 | `sessionMode: new` + 产物 |

> 一句话：BH 缺的正好是 5/6/7，也就是我们在方案里补的「任务组状态 + 可恢复闸门 + 事件流」。这条外部验证很硬。

### 1.2 17 种控制流 + 六问（公众号《周末程序猿》，腾讯技术工程转载）

这是中文圈**最系统**的一篇。它的核心不是列 17 种架构，而是给了一套拆解方法：

> **Agent architecture 的本质不是 prompt engineering，也不是框架 DSL，而是控制流设计。**

**六问**（对每一种架构都问）：

1. 它要解决什么问题？上一代哪里不够？
2. 它的 State 是什么？新增了哪些字段、为什么必须存在？
3. 它的拓扑是什么？线性、循环、分叉汇聚、共享黑板、树搜索、网格？
4. 它的 Router 怎么工作？固定边、条件边、动态调度、验证回路、人工审批？
5. 它的失败模式是什么？最容易在哪个环节坏？
6. 什么时候该升级到下一种？

**演化路径**（17 种里挑对我们有用的）：

`单次生成 → Reflection → Tool Use → ReAct → Planning → PEV → Multi-Agent → Blackboard → Meta-Controller → Ensemble → Memory → Graph Memory → ToT → Mental Loop → Dry-Run → Metacognitive → Self-Improve → Cellular Automata`

**选型表**（原文的精髓：不要问「哪个架构好」，问「我缺哪种控制能力」）：

| 你缺什么 | 该上什么 |
|---|---|
| 输出质量不稳 | Reflection |
| 多步工具推理 | ReAct |
| 全局步骤控制 | Planning |
| 工具容错 | **PEV（Plan-Execute-Verify）** |
| 角色分工 | Multi-Agent |
| 请求分诊 | Meta-Controller |
| 高可靠结论 | Ensemble |
| 副作用审批 | **Dry-Run + 人工闸门** |
| 边界感知 | Metacognitive |

还有一条被反复强调、但最容易被忽略的：**评估器有五类**——LLM-as-Judge、内置 critic、程序化验证（`is_valid()`）、人工闸门、多场景演示。**没有 evaluator 的 agent，只是一个会循环的 prompt。**

> 对 BH 的用法：这套「六问」可以直接写进 planner 的提示词，让它每拆一个节点就自检一遍；而 BH 真正需要的只有 **Planning + PEV + Dry-Run + HITL** 这四样，ToT / Cellular Automata 那些离我们的场景太远。

### 1.3 Orchestrator-Worker 六条生产实践（华为云社区，2026-10）

这篇是「翻车复盘型」，六条都很实：

1. **协议层不要自己造**：MCP 管 Agent↔工具，A2A 管 Agent↔Agent，两者是分层不是竞争。
2. **编排者-工作者仍是主角**：规划归编排者、执行归专家、汇总归编排者。
3. **复杂性要靠「挣」**：默认单 Agent，只有撞到具体天花板（塞不进上下文、需要不同专业能力、能真并行、需要审计边界）才加第二个。
4. **契约四件套**：输入、输出（schema 强约束）、工具边界、失败路径。
5. **可观测三件**：trace ID 贯穿、按 Agent/任务/工作流核算成本、LLM-as-judge 质量评分；外加循环委派的深度上限和熔断。
6. **人机边界**：只在**后果不可逆**或**置信度低**的地方设人工确认。

它还给了三个真实失败场景，几乎就是给我们写的：
- 研究 Agent 偏差 10%，写作 Agent 放大到 30%，第四个 Agent 面目全非，账单翻 8 倍；
- 两个 Agent 互相谦让，把任务踢成死循环；
- 单个测试都过，连起来失败率指数上升。

> 对 BH：第 3 条就是我们 v1「只做三种骨架」的依据；第 4 条就是 `result.md`；第 5 条我们只有 runId，**缺一个贯穿 Mission 的 traceId**；第 6 条就是「风险闸门」而不是「每节点审批」。

### 1.4 8 Levels + 3 Patterns + Factory Model（Addy Osmani，2026-03）

英文圈传播最广的一篇，作者现在在 Anthropic 做 Claude Code。它的价值是把「多 agent」讲成了**管理问题**，不是技术问题。

**核心转变**：conductor（一个 agent、同步、上下文是天花板）→ orchestrator（多个 agent、异步、你负责计划和抽查）。

**三个模式**：
1. **Subagents**：父 agent 拆任务、开子 agent、手动管依赖图。成本中性（约 220k token）。
2. **Agent Teams**：共享任务表（pending/in_progress/completed/**blocked**）+ 依赖自动解锁 + 文件锁 + 点对点消息。
3. **Scale tiers**：Tier 1 进程内 subagents；Tier 2 本地编排器（Conductor / Vibe Kanban / Gastown）；Tier 3 云端异步（Claude Code Web / Copilot Coding Agent / Jules / Codex Web）。

**Factory Model 六步**（我认为最该抄的）：

```text
Plan → Spawn → Monitor → Verify → Integrate → Retro
```

配套的硬规则：
- **spec 是杠杆**：模糊需求会被几十个并行 agent 放大成几十种错误；
- **WIP 上限 3–5**：不要跑超过你能认真 review 的数量；
- **kill criteria**：同一错误卡 3 轮就杀掉重派；
- **one file, one owner**：永远不要让两个 agent 改同一个文件；
- **verification 是瓶颈**，不是 generation；
- **Retro 写进 AGENTS.md**：每个 session 读、每个 session 补，知识才复利。

> 对 BH：这六步可以直接当 Mission 的生命周期命名；「Retro」正好落到 BH 已有的**邻近 AGENTS.md** 机制上——这是我们之前没写进方案的一环，应该补。

### 1.5 三视角范式地图（公众号「月牙寂」，2026-10）

认知框架，不是实现方案：

- **工程视角**（怎么搭）：CoT → ReAct → Plan-and-Execute → Reflexion → Multi-Agent → Workflow 编排；主轴是**确定性 vs 灵活性**。
- **研究视角**（为什么对）：符号派（可验证、僵化）vs 神经派（泛化、幻觉）→ 2025–2026 共识是**神经符号混合**。
- **应用视角**（拿来干嘛）：对话助手 → Copilot → 自主 Agent → Autopilot；工作流 → Agent → **两者混合（2026 主流）**。

> 对 BH：我们选的「代码给骨架 + LLM 填肉」正好落在「混合」这个共识点上；「确定性 vs 灵活性」这条轴，也解释了为什么 Mission 要用确定性调度器而不是让 LLM 自己跑。

---

## 2. 中文博主生态速览

| 类型 | 代表 | 平台 | 内容特征 | 怎么用 |
|---|---|---|---|---|
| 硬核转译 | 宝玉 @dotey | X / 公众号 | 第一时间拆论文、访谈、官方博客，质量稳定 | 追一手信息的最快路径；但要注意「转译 ≠ 落地」 |
| 架构总结 | 周末程序猿、月牙寂、腾讯技术工程 | 公众号 / 网易号 / 华为云 | 成体系、有代码、有选型表 | **最值得读**，尤其 17 种控制流 |
| 工程落地 | 华为云 / 阿里云 / 字节 / 美团技术号 | 技术社区 | 生产翻车复盘、指标、治理 | 看「失败模式」比看「成功案例」有用 |
| 产品测评 | 歸藏 @op7418、数字生命卡兹克 | 公众号 / X | 新工具、新玩法、体验向 | 找产品灵感，不当架构依据 |
| 海外一手 | Addy Osmani、Simon Willison、Every.to、Latent Space | 博客 / Newsletter | 管理视角、工程哲学、工具横评 | Addy 这篇最贴 BH |
| 社区媒体 | InfoQ、机器之心、量子位 | 网站 | 企业案例、方法论包装 | 看趋势，细节要回一手 |

> 一个观察：**粉丝量和可复现性负相关**。转译型账号粉丝最多，但真正能照着做的，是那些带代码、带失败模式、带选型表的技术号。

---

## 3. 七条共同结论（与我们方案的对照）

| # | 博主们的共同结论 | 我们的方案 | 状态 |
|---|---|---|---|
| 1 | 默认单 agent，复杂度靠「挣」 | v1 只做三种骨架 | ✅ 一致 |
| 2 | 控制流必须显式 | `plan.yaml` + 确定性 orchestrator | ✅ 一致 |
| 3 | 契约/结构化输出是生命线 | `result.md`（batch_completion + decisions） | ✅ 一致 |
| 4 | 上下文靠文件/工件交接 | `brief.md` / `result.md` | ✅ 一致 |
| 5 | 人只在不可逆处介入 | 风险闸门，不是每节点 | ✅ 一致 |
| 6 | 可观测是一等公民（trace/成本/评分） | 有 runId 和 token-meter，**缺贯穿 Mission 的 traceId** | ⚠️ 要补 |
| 7 | 评估器是核心，不是附属 | acceptance + 验收节点 | ⚠️ 要更硬 |

结论：我们的方案在方向上和主流总结**高度重合**，差的是两件工程细节：**trace 贯穿** 和 **评估器显式化**。

---

## 4. 三个话术陷阱

1. **「接了 MCP / A2A 就能多 agent 协同」**
   协议只解决「能连上」，不解决「谁来拆任务、谁来兜错、谁来批」。BH 内部用 OpenCode 的工具层就够了，A2A 是跨组织才需要的东西。
2. **「多 agent 提效 X 倍」**
   Anthropic 自己的数字是 multi-agent ≈ 15× token；编码任务里真正可并行的部分比研究少。博主们展示的「3 个 agent 同时跑」，通常省略了 review 和合并的成本。
3. **「某平台已经实现数字员工」**
   多数是「RPA + 大模型 + 看板」的包装。判断标准很简单：**它能不能只重跑失败的那一步？能不能停下来等人三天再继续？** 不能，就还是 demo。

---

## 5. 对 BH 方案的三条具体修改建议

1. **planner 提示词里加「控制流六问」自检**
   每拆一个节点，强迫它回答：State 是什么、拓扑是什么、Router 是什么、失败模式是什么、什么时候该升级。这比让它「再想想」有用。
2. **Mission 生命周期改名为 Factory 六步**
   `Plan → Spawn → Monitor → Verify → Integrate → Retro`，其中 **Retro 落到 `AGENTS.md`**。BH 已经有「邻近 AGENTS.md 注入」，等于复利机制现成，只差把「复盘」写成流程的一步。
3. **加一个 `traceId`，贯穿 Mission → Node → Run**
   现在只有 `runId`，跨节点串不起来。补一个 mission 级 traceId（写进每个 run 的 meta + events.jsonl），可观测性就够用了，不用上 OpenTelemetry。

---

## 6. 来源与可信度

| 来源 | 作者 / 平台 | 日期 | 可信度 | 说明 |
|---|---|---|---|---|
| [从0开发大模型的17种Agent架构演进详细拆解](https://www.163.com/dy/article/KT7U19490518R7MO.html) | 周末程序猿 / 腾讯技术工程（网易号转载） | 2026-05-18 | 高 | 有代码、有六问、有选型表；基于 `all-agentic-architectures` + agno 重写 |
| [别再让 Agent 各自为战](https://bbs.huaweicloud.com/blogs/511913) | 华为云社区 | 2026-10-31 | 中高 | 生产复盘型；协议与协作纪律讲得清楚，细节需自行验证 |
| [Agent 范式全景：三种视角](https://bbs.huaweicloud.com/blogs/508971) | 月牙寂（公众号） | 2026-10-28 | 中 | 认知地图，不是实现方案；引用论文可追 |
| [The Code Agent Orchestra](https://addyosmani.com/blog/code-agent-orchestra/) | Addy Osmani | 2026-03-26 | 高 | 管理视角 + 工具横评 + Factory Model；作者在 Anthropic 做 Claude Code |
| [12-factor-agents](https://github.com/humanlayer/12-factor-agents) · [中文版](https://github.com/yzfly/12-factor-agents-zh) | Dex Horthy / 云中江树 | 2025–2026 | 高 | 工程守则；中文版传播极广 |
| [Compound Engineering](https://every.to/guides/compound-engineering) | Every.to | 2026 | 中高 | Plan → Work → Review → Compound；50/50 分配；已做成 Claude Code 插件 |
| [华语 AI-Native 博主名单](http://mp.weixin.qq.com/s?__biz=MzkxMjg4NDA4MA==&mid=2247485623&idx=1&sn=32629338b92e922ea074187b545f93d3) | 公众号盘点 | 2026 | 低（榜单类） | 只用来确认「谁在产出」，不作为技术依据 |

> 注意：自媒体文章里的数字（提效倍数、成本下降）基本不可复现，引用时只当「方向」不当「证据」。
