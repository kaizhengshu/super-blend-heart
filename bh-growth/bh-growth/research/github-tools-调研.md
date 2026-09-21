# GitHub 子辅助工具调研（写作 / 热点追踪等）

> 调研日期：2026-09-02 · 方法：GitHub / 官方仓库检索 + 打开 README 核实；个别条目仅见检索快照，标「待核」。
> 定位：只找**子辅助功能**（写文章、热点追踪、素材沉淀），不找整体底座/大框架。
> 用途：喂给 bh-growth 三大职能（文章、路线图、雷达）与工作工具集成决策。

## A. 热点追踪 / 信源聚合 / 简报生成（P0）

| 项目 | 定位 | 核心能力 | 许可证 | 对本项目用途 | 集成可行性 |
|---|---|---|---|---|---|
| [jaypetez/glean](https://github.com/jaypetez/glean) | 自托管、可插拔的「信号清扫 Agent」：RSS/抓取/搜索/API → LLM 管道 → 定时送达各 sink | YAML 定义 feed；管道 dedup→rank→summarize→apply_skill→digest；每源可配不同模型；8 种 sink（含 File/markdown、Dashboard、Slack…）；自带 Web UI 与 REST API；Docker/二进制跨平台 | 待核 | 与 ai-radar 形态几乎一一对应（源→LLM→简报→归档） | 自托管（Docker）；公司容器/网络策略待评估；也可只借鉴其 feed/pipeline 设计 |
| [rchardx/dailybrew](https://github.com/rchardx/dailybrew) | LLM 驱动的 RSS/Web digest CLI | 抓取多源 → OpenAI 兼容 LLM 摘要 → 输出按重要度排序的 Markdown digest | 待核（npm 可装） | 轻量版雷达：本地 CLI 每周跑一次出 md | 高（CLI，无服务常驻）；与每周自动化互补或替代 |
| [slurdge/goeland](https://github.com/slurdge/goeland) | RSS/Atom → 精美邮件 digest | 去重/过滤/抓全文/合并邮件；Go 单二进制 | MIT（待核） | 邮件形态的简报；若走邮件通道可用 | 中（自托管/二进制） |
| [draco-agent/tech-news-digest](https://github.com/draco-agent/tech-news-digest) | 自动化科技资讯汇总 | 213 内置源、6 层管道、一句话安装、Slack 等送达 | 待核 | 雷达 prompt/管道设计参考（213 源清单可借） | 参考借鉴为主（其安装面偏其自有生态） |
| [tangwz/follow-news](https://github.com/tangwz/follow-news) | 自动跟踪 AI 科技新闻 | 163 内置源、6 个默认报告主题、支持「每周 AI digest」类自然语言指令 | 待核 | 同上：选题主题化思路可借鉴 | 参考借鉴为主 |
| [ppiankov/noisepan](https://github.com/ppiankov/noisepan) | 本机「信号提取器」：噪声流（RSS/Telegram/HN）按关键词画像打分输出 ranked digest；随仓带 SKILL.md | 确定性打分、无 ML 依赖、可作 agent skill 挂载 | 待核 | 适合做雷达的「本地去噪前置」，或直接作为技能启发 | 高（仓库内自带 SKILL.md，可移植为 Codex skill） |

## B. 写作 / 投稿管理（P0）

| 项目 | 定位 | 核心能力 | 许可证 | 对本项目用途 | 集成可行性 |
|---|---|---|---|---|---|
| [glebis/claude-skills](https://github.com/glebis/claude-skills) | 轻量 Claude Code 技能集（写作/研究/发布向） | deep-research（OpenAI Deep Research API + 带来源 md 报告）、firecrawl-research（抓取富化笔记 + 引用写作）、elimination-research、写作/发布向技能 | 待核 | 文章 01~03 的调研/草稿/校对可挂技能 | 高（SKILL.md 形态，可移植 Codex/Claude；挑子集安装防膨胀） |
| [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) | 380+ 技能的巨型包（工程/研究/产品/生产力等 20 域） | 覆盖 Claude Code、Codex、Gemini CLI、Cursor 等；含 research orchestrator、写作、生产力技能 | 待核 | 按需挑「写作/研究」子集，勿整包挂载 | 中（体积大；按子目录挑选） |
| [academic-research-skills](https://github.com/EdwardChou0811/academic-research-skills)（名称/账号待核） | 学术向写作流水线技能包 | Deep Research / Academic Paper / Paper Reviewer / Pipeline：从选题到交稿的 10 阶段清单 | 待核 | 「阶段清单 + 审稿视角」模式可迁移到技术文章成稿与自审 | 中（学术语境，需改写为技术文章语境） |
| [openjournals/joss](https://github.com/openjournals/joss) | 开源期刊编辑部工作流（chatops 审稿） | issue 驱动投稿、审稿人指派、checklist、接受前步骤 | 其仓库许可 | 投稿台账/评审迭代流程的**模式参照**（非安装） | 借鉴模式：把「轮次/清单/意见」结构化 |
| [rOpenSci 编辑部自动化（Buffy 模式）](https://ropensci.org/blog/2022/05/31/chatops-review-system-github/) | 编辑部聊天机器人生成器 | 用 issue/评论驱动的审稿机器人模板 | 待核 | 同上，模式参照 | 借鉴模式 |
| [LibreBlogOrg/LibreBlog](https://github.com/LibreBlogOrg/LibreBlog) | 浏览器内静态站点生成器（Markdown + RIS 引用 + LaTeX） | 本地生成图文博客、引用管理 | 待核 | 若未来需要自建文章站（暂不需要） | 低优先参考 |

## C. 素材收集 / 知识沉淀（P1）

| 项目 | 定位 | 核心能力 | 许可证 | 对本项目用途 | 集成可行性 |
|---|---|---|---|---|---|
| [omnivore-app/omnivore](https://github.com/omnivore-app/omnivore)（自托管版见各 fork） | 开源「稍后读」 | 网页剪藏、标注、全文搜索、自托管 | AGPL（待核） | 收集文章素材/信源剪藏 | 中（需自托管；原项目状态待核） |
| [leafac/kill-the-newsletter](https://github.com/leafac/kill-the-newsletter) | 邮件通讯 → Atom feed 转换器 | 给订阅邮件生成唯一收件地址，转成 feed 供 RSS 工具消费 | 待核 | 把「邮件通讯」接入 radar 的 RSS 输入侧 | 高（轻量自托管） |
| firecrawl-research（glebis 技能内） | 网页抓取 + 富化笔记 + 引用 | 把网页素材转成带来源的写作笔记 | — | 写作调研素材采集 | 高（随 glebis 子集安装） |

## 发现索引（持续逛用）

- [seb1n/awesome-ai-agent-skills](https://github.com/seb1n/awesome-ai-agent-skills)：按场景分组的 agent skills 目录。
- [VoltAgent/awesome-agent-skills](https://github.com/VoltAgent/awesome-agent-skills)：组织级（Anthropic/Vercel/Trail of Bits/HF 等）技能合集目录。
- [thienanblog/awesome-ai-agent-skills](https://github.com/thienanblog/awesome-ai-agent-skills)：另一份技能/工具精选清单。

## 高星项目补充（重点）

> 按用户要求补：优先社区验证过的高星项目。star 为 2026-08 左右快照（来源见各条），数量级可靠、精确值以仓库实时为准。

| 项目 | 领域 | 高星佐证 | 对本项目用途 | 集成建议 |
|---|---|---|---|---|
| [DIYgod/RSSHub](https://github.com/DIYgod/RSSHub) | RSS 生成基建 | ≈46k（star-history/railway/deps.dev，2026-08） | 把官方博客、账号、论坛、GitHub 动态等「万物转 RSS」，是雷达输入侧的底座 | 自托管或公共服务实例；watchlist 信源可先经它归一 |
| [anthropics/skills](https://github.com/anthropics/skills) | 官方 Agent 技能 | ≈168–171k（toolai/star-history/wind8ai，2026-08） | 官方技能标准与文档类技能（docx/pdf/slides、skill-creator 等），写作/文档子集可直接借鉴或挂载 | 挑子集按 SKILL.md 移植；关注其规范演进 |
| [wind8ai/skills-top-stars](https://github.com/wind8ai/skills-top-stars) | 高星 Skills 精选目录 | 自身即「GitHub 高星 Skills 项目精选」 | 与你的诉求最贴合：每周技能/工具选型入口 | 加入 radar watchlist 常驻扫描 |
| [FreshRSS/FreshRSS](https://github.com/FreshRSS/FreshRSS) | 自托管 RSS 阅读器 | ≈14–15k（openaltfinder/ossalt，2026-03~08） | 若想要「人先过一遍」的输入台再喂 LLM | 自托管评估；非必需 |
| [miniflux/v2](https://github.com/miniflux/v2) | 极简 RSS 阅读器 | ≈6–9k（dev.to/ossalt） | 同上（更轻，键盘流） | 自托管评估；非必需 |
| [wallabag/wallabag](https://github.com/wallabag/wallabag) | 稍后读/网页归档 | ≈10–12.8k（dev.co/hachyderm/opencollective） | 素材剪藏与归档，替代状态待核的 omnivore 更稳妥 | 自托管评估 |
| [bradAGI/awesome-cli-coding-agents](https://github.com/bradAGI/awesome-cli-coding-agents) | 编码 Agent 目录 | 目录内标注各 Agent star（如 Pi/Qwen Code ≈27k） | 宿主/Agent 全景 watchlist，服务雷达 E 线与文章选题 | 加入 watchlist |
| Hugo / Astro / Hexo（[Hugo](https://github.com/gohugoio/hugo) 等） | 高星博客框架 | Hugo ≈80k+、Astro ≈50–60k、Hexo ≈41k（ionos/zhupite，2026） | 若未来自建文章站/组稿预览才需要；当前内部平台投稿不急需 | 暂缓 |

**选择原则**：高星 = 社区验证，但仍要「高星 × 功能匹配 × 活跃维护 × 许可清晰」四者取交集；优先方案：雷达输入侧 RSSHub + 处理侧 glean/dailybrew，写作侧 anthropics/skills 官方子集，素材侧 wallabag。star 精确值以仓库页为准，本表仅作量级参考。

## 最值得先试 Top 5

1. **glean（jaypetez/glean）**：与 ai-radar 的「源 → LLM → 简报 → 归档」形态几乎同构，有现成 Web UI 与去重/失败告警；先读它的 feed/pipeline 设计，若公司允许 Docker 可直接试跑。
2. **dailybrew（rchardx/dailybrew）**：最轻的落地路径——本地 CLI 一把梭，输出 Markdown digest，正好是 ai-radar 简报格式；无需常驻服务。
3. **glebis/claude-skills 子集（deep-research / firecrawl-research / 写作类）**：直接改善「调研 → 草稿 → 校对」环节；SKILL.md 形态可移植到 Codex，装子集即可。
4. **noisepan（ppiankov/noisepan）**：自带 SKILL.md 的本地去噪/打分器，可作为雷达「前置过滤」或技能写法范本，零云端依赖。
5. **kill-the-newsletter（leafac/kill-the-newsletter）**：把订阅邮件转成 feed，补上 radar watchlist 的「邮件通讯」输入盲区。

## 集成建议（待用户确认后执行）

- **立即借鉴（无需安装）**：ai-radar 简报格式对齐 glean/tech-news-digest 的「源→分级→去重→摘要」思路（本仓 ai-radar README 已内化）；投稿台账参考 JOSS/Buffy 的「轮次/清单/意见」结构化（已在台账模板）。
- **可安装到 Codex（需批准，写入 ~/.codex/skills）**：从 glebis/claude-skills 挑选 deep-research、firecrawl-research 与写作类 2–3 个，或 noisepan，用技能安装器挂载，辅助每周雷达与文章写作。
- **需自托管评估**：glean（Docker）、dailybrew（CLI）、kill-the-newsletter——受公司网络/容器策略约束，先评估再定。
- **未决项**：多数仓库许可证/维护状态为「待核」，正式引入前逐仓核 LICENSE、最近提交与依赖安全性。
