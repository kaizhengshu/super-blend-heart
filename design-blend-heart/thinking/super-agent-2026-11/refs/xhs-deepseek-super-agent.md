# 最新！DeepSeek超智能体解析(super-agent) - 小红书

> 来源：http://www.xiaohongshu.com/discovery/item/6ae6a1e10000000023012c41?app_platform=ios&app_version=9.55&share_from_user_hidden=true&xsec_source=app_share&type=normal&xsec_token=CB2YqXFeEd8WEr4Nx3DaP4zQ3eUVX_9cKYgb9hT9SZnNk=&author_share=1&xhsshare=CopyLink&shareRedId=N0dIQklLNjs6TEZFSko2PTY1O0lGSDtL&apptime=1795350067&share_id=2a1b3a04c69943cda7aa630dd0fed2de&track_code=5DvADpJ20Zo&exSource=null
> 抓取：2026-11-22T12:32:30.723Z · 方式：xiaohongshu · HTTP 200
> htmlLen：102998

## 正文

Super-agent，是一个能持续接收环境变化、同时推进多项工作，并保持任务连续性的 Agent 系统。用户面对的是一个持续协作的实体，内部可以有多个执行会话。 DeepSeek Harness 团队把它的目标概括为四个词：连续、高效、主动、持久。 最关键的结构是把全局协调与具体执行分开： 1️⃣Router：协调层。理解新要求，寻找已有任务，分派工作，汇总关键结果，与用户沟通。 2️⃣Worker：执行层。在独立上下文中专注完成具体任务，就是传统的Agent。 	 原文用五个模块把这套结构组织起来。 1️⃣双层架构：让统一交互与并行工作同时成立。你可以一直和同一个入口交流，后台则运行多个隔离的 Worker。Router 把具体工作委派出去，保留协调能力，避免被长时间执行占住。 2️⃣事件驱动：让工作随着环境变化继续推进。输入可以来自用户消息，也可以来自代码评审、CI、日程或实验状态。系统会处理两个问题：这条事件值得处理吗？它属于哪个worker？ 3️⃣面向人的交互：后台执行时，人仍然能够介入。 4️⃣Agent的调用模型（计算）、持久状态（目标、会话、任务进度等等）与环境（文件、代码、依赖）分离：让工作不依附某个进程。 5️⃣外部 Watchdog：检查系统是否还在有效工作。 	 还有几个概念的辨析： 1️⃣Thread 是围绕同一话题的一串消息。Worker 是负责执行具体任务的 Agent。Worker Session是这个执行 Agent 的工作记录。 #人工智能 #大模型 #科研 #DeepSeek #Agent #howto入门codex #智能体 #算法 #大厂

---
原始快照：xhs-deepseek-super-agent.html
