# 高影响实践者如何用 Codex 把个人成长变成可复用价值

> 调研日期：2026-09-03  
> 范围：本人博客、本人公开仓库、组织官方技术博客；只纳入有方法公开且能检查产物的人或团队。  
> 说明：这里的“高关注”不是粉丝数排行榜，而是“长期公开输出 + 产物可验证 + 方法被同行复用”。没有一手证据证明本人真正谈过或使用过 Codex 的候选，不进入核心样本。

## 一句话结论

真正用 Codex 持续产出价值的人，并不把它当“更快的代码生成器”，而是把自己的判断力编译成可复用的环境、测试、技能和发布流水线：**人选择值得解决的问题并承担最终责任，Agent 负责研究、实现、试错与整理，确定性证据负责验收，公开成果再反哺下一轮能力。**

对 bh-growth 最有价值的不是复制某个博主的工具栈，而是建立一条稳定飞轮：

`高质量来源 → 小型可执行研究 → blend-heart 实践 → 证据化复盘 → 提案/文章/分享 → 团队反馈 → 更新 Skill 与门禁`

## 核心样本

### 1. Simon Willison：把好奇心变成“可运行的研究资产”

**为何纳入**

Simon 长期维护 Datasette 和大量开源插件，并公开了 Codex CLI 的真实操作、提示词、测试工具和产物仓库。他不是只评论趋势，而是留下了可复核的代码、报告、提交记录与演示。

**一手证据**

- 在[异步代码研究方法](https://simonwillison.net/2025/Nov/6/async-code-research/)中，他明确说明使用 Codex CLI 与 Codex Cloud 做 code research，并公开专用研究仓库、提示词和实验结果。他当时每天发起 2–3 个研究任务，自己的时间投入很少。
- [simonw/research](https://github.com/simonw/research)把每个问题放进独立目录，保留脚本、数据、报告，尽量在 PR 或 commit 中链接原始 prompt/transcript；到抓取时 README 已索引 93 个研究项目。这比“写一段 AI 总结”更接近可积累的实验室日志。
- 在[升级 Datasette 插件的完整演示](https://simonwillison.net/2025/Nov/6/upgrading-datasette-plugins/)中，他先用 `tadd` 复现失败、补充回归测试，再让 `codex exec` 阅读限定升级文档、修改代码并循环跑测试，最后人工手测、提交和发布。
- 在[六个 coding agents 并行工作](https://simonwillison.net/2025/Nov/11/six-coding-agents-at-once/)中，他把重复的插件升级并行交给 Codex CLI，证明横向扩展适合“边界一致、验收一致”的任务批次。

**可复制工作流**

1. 把模糊问题改写成能靠代码和实验回答的问题。
2. 在独立、非敏感仓库或目录中运行，明确允许写入的范围。
3. 给 Agent 可执行的工具与明确终态，例如“先运行失败测试，读指定文档，修复并让测试通过”。
4. 保存 prompt、transcript、脚本、原始数据和报告；不要只保存最终结论。
5. AI 产物先隔离，经过人工编辑和验证后再进入正式博客或产品。

**对用户目标的启示**

- 每周不应只是“读了什么”，而应至少把一个问题变成可运行的小实验。
- 文章的独特价值来自“我在 blend-heart 中怎么试、哪里失败、证据是什么”，不是对外部文章的二次摘要。
- 多 Agent 并行只用于可以独立验收的正交任务；总控负责汇总证据，而不是让 Agent 互相闲聊。

### 2. Addy Osmani：从写代码升级为分配注意力和设计质量门禁

**为何纳入**

Addy 的价值在于把个人实践系统化为工程写作。他公开说明在自己的项目和开源项目中用 Codex/Claude Code 进行 PR 分诊，并把“代码生成加速后，评审成为瓶颈”转化成一套可操作方法。

**一手证据**

- 在[Agentic Code Review](https://addyo.substack.com/p/agentic-code-review)中，他明确说会让 Claude Code 或 Codex 对一批 PR 做第一遍风险排序：可安全合并、需要完善、真正高风险。Agent 用来分配注意力，不负责自动合并；最终信任决策仍由人承担。
- 同文指出，他现在一周能交付过去同等时间不会尝试的项目，但新增产能把瓶颈推到了验证与评审，因而应优先投资 harness、环境和确定性检查。
- 在[Coding for the Future Agentic World](https://addyo.substack.com/p/coding-for-the-future-agentic-world)中，他强调先规划、提供充分上下文、用 mini-PRD 和项目规则约束任务，再让 Codex 等异步 Agent 在后台执行。
- 在[面向 2026 的个人 LLM 编码工作流](https://addyo.substack.com/p/my-llm-coding-workflow-going-into)中，他把设计、测试、版本控制、CI 和标准视为 AI 重度编码的必要条件，而非可省略流程。

**可复制工作流**

1. 先写 mini-PRD：目标、非目标、接口、验收和风险。
2. 让一个 Agent 产出，另一个 Agent 从不同轴评审，但不把 Agent 投票当真相。
3. 先跑静态检查、测试、构建、基准等确定性门禁，再把人的注意力集中到业务正确性、高风险改动和长期维护成本。
4. 用风险排序压缩评审队列，保留人工批准与发布权。
5. 将每次评审发现的重复错误写回规则、测试或 Skill，让系统以后自动避免。

**对用户目标的启示**

- 自我提升的核心能力应从“更会提示”转向：问题选择、规格表达、证据设计、风险判断和技术叙事。
- 影响公司不能只展示“我更快了”，而要把收益翻译成可复用门禁、评审清单和低风险采用路径。
- 文章可以围绕“Agent 让产能前移后，团队瓶颈如何变化”，这比介绍工具功能更贴近组织价值。

### 3. Ben Burtenshaw、Shaun Smith 等 Hugging Face 实践团队：把领域知识封装成 Agent 可执行能力

**为何纳入**

这是“个人技巧如何转成组织能力”的强样本。团队没有只写 prompt，而是把模型训练、评估、监控、发布等专业知识封装成开放 Skill，并用 Codex 跑真实端到端实验，公开教程、代码和成本边界。

**一手证据**

- 官方文章[Codex is Open Sourcing AI models](https://huggingface.co/blog/hf-skills-training-codex)由 Ben Burtenshaw、Shaun Smith 发布，记录 Codex 使用 HF Skills 完成数据验证、硬件选择、训练脚本、任务提交、监控、评估报告、模型上传与 GGUF 转换的全过程，并在昂贵任务提交前要求用户确认配置和成本。
- 对应的[博客源文件](https://github.com/huggingface/blog/blob/main/hf-skills-training-codex.md)公开了详细 prompt、训练报告格式、参数、任务状态和评估表，不只是营销演示。
- [huggingface/skills](https://github.com/huggingface/skills)提供 Codex 安装方式、`SKILL.md`、脚本、模板和发布校验；同一份领域能力兼容 Codex、Claude Code、Gemini CLI、Cursor，避免把知识锁死在某个模型。
- [自定义 CUDA kernel 实验](https://huggingface.co/blog/custom-cuda-kernels-agent-skills)进一步用 Codex 和 Claude 对真实 diffusers/transformers 目标生成可运行 kernel、PyTorch bindings 与 benchmark，体现“领域 Skill + 真实目标 + 确定性基准”的模式。
- Hugging Face 同时公开[Agentic contribution policy](https://huggingface.co/docs/transformers/contributing)：纯 Agent PR 不等于贡献；人要提供清晰诊断、最小 diff、真实复现、相关测试与 CI 结果。这是防止产能转化为维护负担的重要反例门禁。

**可复制工作流**

1. 找到专家反复执行、普通人容易出错的流程。
2. 把领域约束封装为 Skill：触发条件、步骤、辅助脚本、模板、故障排查、成本和权限边界。
3. 让 Codex 维护一份活的运行报告，而不是只在聊天中汇报。
4. 外部计算或高成本动作前展示配置、估时、费用和输出位置，由人批准。
5. 用真实任务、基线指标和端到端验证评估 Skill；发布后让反馈继续修正 Skill。

**对用户目标的启示**

- blend-heart 的最大长期价值不是收集更多提示词，而是把团队验证过的工程方法做成跨项目 Skill、工具和验收协议。
- 一篇文章最好同时附带一个能复用的模板/Skill 和一个匿名化实践案例；读者当天即可试用，影响力才会从观点变成效率。
- 对公司推广应同时提供“能做什么”和“什么时候不能让 Agent 自主做”，把权限、成本与责任设计在流程内。

## 参照样本：方法值得学，但不宣称是 Codex 实践者

### Mitchell Hashimoto：渐进采用与 Harness Engineering

[My AI Adoption Journey](https://mitchellh.com/writing/my-ai-adoption-journey)是很强的一手实践总结：从放弃低效复制粘贴式 chatbot、让 Agent 复现自己已经完成的工作，到下班前派发任务、外包高把握任务、工程化 harness、始终保持一个 Agent 运行。他还用并行 Agent 做 GitHub issue/PR 分诊，但不允许 Agent 自动回复，以便第二天获得“warm start”。

可借鉴的是渐进式训练：先拿已有正确答案的任务校准判断力，再逐步扩大自治范围；把每次失败变成环境、规则或测试。但原文没有足够证据表明这些任务使用的是 OpenAI Codex，因此不把他列为 Codex 核心样本，也不把工具归属写成事实。

## 明确剔除

- **Andrej Karpathy**：其“vibe coding”和 AI-assisted coding 观点影响广，但本轮未找到足以证明本人使用当前 Codex agent、并公开可验证 Codex 产物的一手材料。不纳入核心样本。
- **Steve Yegge**：本人文章公开了多 Agent、Beads、Gas Town 和“superengineer”方法，且外部访谈常称其使用 Codex、Claude、Gemini；但本轮找到的一手材料主要聚焦 coding agents/Claude，Codex 使用链条不如前三组清晰。可在多 Agent 编排专题研究，不在本报告中把他包装为明确 Codex 样本。
- 仅有“高粉丝量”、转述截图、课程营销或一次性 demo，但没有仓库、测试、报告、提交或可重复方法的人，全部排除。

## 为用户设计的价值产出飞轮

### 每周最小闭环

1. **选题**：从工作真实摩擦、社区热点和 blend-heart 缺口中，只选一个可被实践证伪的问题。
2. **研究**：两到三个 Agent 分别负责一手来源、反例/风险、可运行实验；所有断言保留来源。
3. **实践**：在 bh-growth 隔离区做小实验；需要进入底座时只形成提案，不直接改 blend-heart。
4. **验收**：运行测试/检查/基准，人工判断业务价值与风险；失败也保留证据。
5. **编译**：把稳定方法写成清单、模板、Skill 或协议；把不稳定发现留在研究与观察区。
6. **传播**：内部版强调团队痛点、使用边界和采用路径；外部文章采用半匿名方法叙事，附可复用资产。
7. **复盘**：记录“学到什么、实践改变什么、谁因此更高效、下一轮要修正什么”。

### 用户只看结果时的固定成果包

- 一句话结论与推荐决策
- 可打开的成果（提案、代码、Skill、文章或演示）
- 一手来源和运行证据
- 已通过/未通过的验证
- 仍需人工承担的风险
- blend-heart 适配结论与下一步

### 自我提升指标（避免陷入虚假产能）

- 每月完成的“来源 → 实验 → 方法资产 → 输出”闭环数，而非生成字数。
- 被测试或真实运行支持的结论比例。
- 重复问题被 Skill/工具/协议消除的次数。
- 同事无需本人陪同即可复用的资产数量。
- 文章带来的有效反馈、复现实例和内部采用，而非只看阅读量。
- Agent 产出经人工审查后的保留率、返工原因和风险漏检。

## 建议的首个实践选题

**《从“会用 Codex”到“团队可复用”：用一个真实任务把经验编译成 blend-heart Skill》**

最小实验：选择一个团队高频、低敏感、验收明确的开发任务；保留旧流程基线；由 Codex 执行两轮；把失败写入规则/测试；第三轮由另一位同事只根据 Skill 独立复现。文章只发布方法、匿名化过程、验证方式和边界，不公开内部路径、系统 ID 或量化敏感数据。

成功条件不是 Codex 生成了代码，而是：另一位同事能复用、验收确定、维护责任明确、失败可诊断。

## blend-heart 适配评估

**结论：建议加入（先进入提案与试点，不直接修改底座）。**

- **适配位置**：`bh-dev-assist` Pack 的研究/验证工作流；可复用 Skill；成果包协议；确定性验证与人工审批治理；运行轨迹和复盘观测面。
- **价值**：把个人学习转成跨项目可复用能力，让“研究—实践—传播”形成同一条证据链；既提升个人的问题定义和评审能力，也降低团队采用 Agent 的试错成本。
- **代价与风险**：多 Agent 会增加成本和注意力负担；公开内容可能产生未经审查的 AI slop；底座能力膨胀；敏感上下文泄露；测试通过被误当成业务正确。需要隔离研究区、预算/权限门禁、人工责任人、最小 diff 和发布审查。
- **建议进入底座的最小单元**：不是博主名单或固定工具，而是四个稳定接口——`可证伪问题模板`、`实验成果包`、`Skill 晋级门禁`、`文章发布前证据/隐私检查`。
- **下一步**：在 `base-proposals/` 形成“学习—实践—传播飞轮”提案；先用上述首个选题跑完一次闭环，并让一位同事独立复现。只有复现成功且维护成本可接受，才进入 design-blend-heart spec；否则留在 bh-growth 继续观察。

