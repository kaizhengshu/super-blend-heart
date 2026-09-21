# LLM-Wiki：让知识库复利而不是囤积

- 收录：2026-09-02（W36）
- 标签：#知识库 #llm-wiki #方法论 #evergreen
- 相关来源：[[knowledge/sources/article-karpathy-llm-wiki]] · [[knowledge/sources/project-obsidian-llm-wiki-kit]]
- 相关计划：[[plans/知识库建立与学习计划-v2]]

## 核心结论

知识库的正确姿势不是「让 AI 每次去原始文件现找」（无积累的一次性 RAG），而是**先让 AI 把资料编译成结构化 Markdown wiki**：摘要、交叉引用、概念连接、显式矛盾标记，全部由 AI 维护。人的工作是筛选来源、引导分析、提出好问题；LLM 做除此之外的一切。问答与探索的结论必须「写回」库内，知识才复利。

## 关键机制

- Schema/库规：告诉 AI 库是关于什么的、怎么组织、何时做什么（对应我们 knowledge/README + AGENTS.md + 模板）。
- INGEST 单源：一次一个来源，交叉链接 3–5 个既有页面，先读摘要再改库。
- QUERY 反问：最大空白 / 来源矛盾 / 概念连接 / 简报，是最值钱的问题。
- LINT 月度：防错误复利（断言带来源、找孤儿断链、手工核关键结论）。
- git 版本控制：AI 误改可回滚。

## 对 blend-heart 知识库的启示

已在 `plans/知识库建立与学习计划-v2.md` 落地：命令集、提示词库、月度 Lint、分库边界。规模上限记住两条：单主题 ~100 来源内可用；超限分库不硬撑。

## 待办 / 疑问

- 本笔记已 #evergreen：实施 W37 后用真实 INGEST/LINT 验证并回流实证。
