# bh-growth — blend-heart 增长引擎（学习 → 讨论 → 补强 → 投稿）

> **日常唯一入口：[[START]]。** 不需要记目录或命令；从“学习 / 理解 / 决策 / 输出”四类自然语言动作开始。

> 定位：blend-heart 的长期增长项目，五段闭环：**学习 → 讨论 → 补强 → 投稿 + 复盘回流**，服务三层价值——**自己有进步、对公司有工具、对同事有榜样**。
> 更新：2026-09-02（v0.3：学习-讨论机制与进步台账落地）
> 边界：bh-growth 负责采集、沉淀、讨论、提案与写作；真正改底座代码前，先走 `design-blend-heart` 的 spec 流程（动手前读 `design-blend-heart/CURRENT.md`）。
> 📖 **新用户从这里开始：[使用教程](使用教程.md)**（首次配置清单 / 日常 / 周流程 / 月复盘 / 投稿 / FAQ）

## 五段增长闭环

| 段 | 做什么 | 落点 |
|---|---|---|
| 学习 | 采集 + 沉淀：每周雷达（GitHub 高星 / 网络文章 / 高星 Skill / 工具）→ 来源卡与常青笔记（成熟度 Seed→Bud→Evergreen） | `ai-radar/` · `knowledge/{inbox,sources,notes}` |
| 讨论 | 把笔记变成观点：5–10 个自问 / 费曼追问、立场与反方、与同事或社群讨论记录 → 决定是否提提案 | `knowledge/discussions/` |
| 补强 | 提案 → ROADMAP 候选 → design-blend-heart spec → 底座实现与实证 | `base-proposals/` · `roadmap/` |
| 投稿 | 知识 + 底座实证 → 技术文章（参考高关注打法）→ 平台投稿 → 反馈回流 | `articles/` |
| 复盘回流 | 每周进步台账 + 月度复盘：学了 / 讨论了 / 补强了什么；底座实证回流笔记 | `knowledge/进步日志.md` |

## 三层价值（为什么做）

- **自己有进步**：每周都有产出物（卡片 / 笔记 / 讨论卡 / 提案 / 日志），进步可追踪、可回顾。
- **对公司有工具**：讨论与提案最终变成 blend-heart 的真能力；底座实证让文章「有骨有肉」。
- **对同事有榜样**：常青笔记可整理成同事可读的分享（参考 lyz-code/blue-book 的个人 wiki 模式）；来源卡 / 讨论卡 / 提案模板可直接给同事复用。

## 目录地图

| 路径 | 职能 |
|---|---|
| `knowledge/` | AI 学习库（Obsidian 可直接打开本仓库根为 vault；含 sources / notes / discussions / mocs / templates） |
| `base-proposals/` | 知识 → 底座增强提案（变现层） |
| `ai-radar/` | 每周热点采集与融合评估（含 GitHub 高星动态） |
| `articles/` | 投稿作战室（台账 / 选题池 / 系列稿 / 评审记录） |
| `roadmap/` | 活的发展路线图（已完成 / 进行中 / 计划 / 候选 / 观察） |
| `research/` | 专项调研（GitHub 工具选型、高关注文章拆解、学习方法借鉴等） |
| `plans/` | 专题执行计划（如知识库建立与学习 v2） |

## 使用方式

- **快速收录**：看到值得存的东西，一句话 + 链接丢进 `knowledge/inbox/`，每周统一加工成卡片。
- **深读沉淀**：用 Obsidian 打开 `D:\super-blend-heart\bh-growth` 作为 vault，从 `knowledge/mocs/00-总览.md` 开始；笔记互链用 `[[wikilink]]`、`#标签`，成熟度标注 `#seed → #bud → #evergreen`。
- **讨论产出观点**：每周围绕 1 个主题写「讨论卡」——先自问 5–10 题（费曼式），再写立场与反方，有同事/社群反馈则记录；讨论有结论就落到「提提案 / 写文章 / 暂存」。
- **知识变现**：同向条目攒够 3–5 条 → 产出 `base-proposals/` 提案 → ROADMAP 候选 → design-blend-heart spec → 底座实证。让知识最终变成底座能力，而不是库里的剪报。
- **写作纪律（投稿阶段硬性）**：纯方法叙事、不引内部量化数据、半匿名（blend-heart 实名 / 外部宿主泛称）、不写业务仓路径与系统 ID。

## 运行节奏

- 每周一 09:30（Asia/Shanghai）自动化「bh-growth AI 热点每周雷达」：雷达简报 + GitHub 高星动态 → 归档来源卡 / 常青笔记 → 生成 1 张讨论卡 → 刷新 MOC 与提案草稿 → 同步 ROADMAP → 追加选题池 → 写进步日志。
- 月度复盘（人工或触发）：bud 升级 evergreen、合并同主题笔记、讨论卡结论批量落提案 / 文章 / 暂存。
- 底座 `design-blend-heart`（CURRENT.md / specs）有实际变更时：同步 ROADMAP「已完成 / 进行中」。

## 当前状态

- v0.3（2026-09-02）：学习-讨论机制与进步台账落地；知识库已播种 W36 种子（notes / sources / discussions / 提案 P-01~P-04）；每周自动化已创建。
- 系列第 1 篇成稿保留（`articles/01-personal-vs-org/`），待「知识 → 讨论 → 底座实证」沉淀后定投递节奏。
- 未来可开放给同事协作（届时补充角色与权限说明）。
