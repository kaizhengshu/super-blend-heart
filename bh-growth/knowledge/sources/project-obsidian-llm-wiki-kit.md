# 来源卡 · Rituparno-Majumdar/obsidian-llm-wiki-kit

- 类型：项目（Obsidian LLM-Wiki 模板 kit）
- 热度：star 待核；MIT；Karpathy 方法参考实现
- URL：https://github.com/Rituparno-Majumdar/obsidian-llm-wiki-kit
- 收录：2026-09-02（W36）
- 标签：#知识库 #obsidian #技能生态
- 相关笔记：[[knowledge/notes/LLM-Wiki-知识库方法论]]
- 状态：已读（README 级）

## 一句话定位

把 Karpathy LLM-Wiki 做成可复制 vault 的 prompt-engineering kit：8 个内置命令 + raw/wiki 分层 + 领域 Agent。

## 为什么值得收

8 命令（Lookup/Ingest/Research/Query/Lint/Synthesize/Compare/Fetch）是我们命令集的直接参照；ingest 时交叉链接 3–5 个既有概念的做法被采纳进 INGEST 提示词。

## 可复用 / 可借鉴点

- raw/（articles/papers/research）与 wiki/（concepts/entities/sources/comparisons/index/log/overview）分层
- 每次 ingest 自动富化链接既有概念页
- Lint 检查孤儿/断链/缺 frontmatter
- 路线图含 AGENTS.md 变体（与我们方向一致）
