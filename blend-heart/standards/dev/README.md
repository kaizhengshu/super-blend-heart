# standards/dev/ — 日常开发约定

给人和 Agent 在「怎么协作、怎么落盘、怎么开题」时查阅的规范。  
底座怎么扩展、门禁、命名等在上一级 [`../platform/`](../platform/)。

| 文件 | 干什么用 |
|------|----------|
| [pack-routing.md](./pack-routing.md) | **开题怎么选**：0 闲聊 / 1 日常交付 / 2 BMAD / 3 Superpowers |
| [pack-isolation.md](./pack-isolation.md) | Pack 技能隔离；同一话题中途不能换 Pack |
| [task-frontmatter.md](./task-frontmatter.md) | `task-topic.md` 契约：续跑读本、环境对齐、脚本 init/check |
| [paths.md](./paths.md) | 路径约定：产物根、overrides、相对 blend-heart 怎么写 |
| [conventions.md](./conventions.md) | 编码 / 评审 / Git 的薄约定 |
| [collaboration.md](./collaboration.md) | 多人怎么交接、别踩彼此脚 |
| [delivery-audit.md](./delivery-audit.md) | 结案前要过的交付审计项 |
| [lessons-reflux.md](./lessons-reflux.md) | 结案反馈怎么回流成 docs / 规范 |
| [ai-usage.md](./ai-usage.md) | 用 AI 时别越界：先读哪、产物落哪 |
| [biz-repo-agents.md](./biz-repo-agents.md) | 业务仓根 `AGENTS.md` 必读；探索指南是可选补充 |
| [biz-agents-template.md](./biz-agents-template.md) | 新建业务仓时抄的 `AGENTS.md` 模板 |
| [exploration-guide-template.md](./exploration-guide-template.md) | 探索指南模板（非标，仓里有再挂） |
| [systems-graph.md](./systems-graph.md) | 系统间调用边怎么配（配合 `config/systems-graph.md`） |

阶段怎么跑不在这里，在 [`../../modules/`](../../modules/)（如 `bh-dev-assist`）。  
开题挂载真源：[`../../config/packs.yaml`](../../config/packs.yaml)。
