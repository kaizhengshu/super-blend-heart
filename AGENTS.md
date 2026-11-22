# AGENTS.md — super-blend-heart 工作区协作入口

> 本文件是进入本仓库后的**第一份地图**：先认目录边界，再按任务打开单文件。
> 更细的底座控制面规则见 [`blend-heart/AGENTS.md`](./blend-heart/AGENTS.md)；本文件不重复其正文。
> Windows 命令环境约束见 [`docs/agent-guidance/windows-command-policy.md`](./docs/agent-guidance/windows-command-policy.md)。

## 0. 版本关系与环境渠道（背景，每次适用，不必再问用户）

### 0.1 两条线

| 线 | 位置 | 角色 |
|----|------|------|
| **主线** | 本仓 `super-blend-heart` | 持续演进的主线底座；新改动**先在这里做** |
| **公司版** | 公司内网的 `blend-heart` | 以本仓为基础，但**已积累大量独立的新增**，与本仓不保证同步、也不假设兼容 |

**本仓定位：外网环境下的 `blend-heart` 自身开发环境**——目的是方便底座自开发（联网查资料、装依赖、跑本地服务、跑验收）。它**不等于**公司内网的运行环境，也不要求与公司版形态一致。

**流向是单向的：主线继续发展 → 之后合并到公司版。**

由此必须先确认的几条：

- 不要把公司版当成「本仓的某个提交」：公司版有本仓没有的能力，本仓也可能有公司版没有的东西。
- 需求里出现「公司已实现 / 公司分支已做 / 公司那边有」时，**本仓不重复实现**，也不要在本仓恢复同类能力。
  - 已发生的例子：跑批任务真源拆分（系统运维类与用户任务分文件存放）**已由公司分支实现**，本仓已回退并放弃，不要再实现一遍。
- 不要假设能拿到公司版代码做对照或对齐。
- **只合并「能力」，不追求「环境一致」**（见 §0.4）。

### 0.2 渠道与环境限制

| 约束 | 对工作的影响 |
|------|--------------|
| 公司电脑在**内网**（无外网） | 公司侧不能 `git pull` / `git push`、不能访问公网、不能安装外部依赖 |
| 代码靠**公司邮件附件**流转 | 主线改动必须打成**可直接合并的文件包**，由公司侧解压后手工合并 |
| **公司版发不出来** | 内网里的 `blend-heart` 无法反向导出；本仓看不到公司版的实际实现 |

### 0.3 交付方式（据此定）

1. 给公司侧的交付物 = **保留目录结构的文件包**（只含本次改动）+ `MANIFEST`（含 SHA-256）+ 合并说明；**不依赖 git 远端**。
2. 包里必须区分两类文件，因为合并由公司侧执行、且他们会带有自己的新增：
   - **可整文件覆盖**：内容全部属于本次改动；
   - **必须按改动点合并**：文件里混有本仓此前的本地改动，或与公司版新增可能重叠。
3. 交付包生成物放 `bh-releases/`（已 gitignore，勿提交）；备份同理。
4. 为公司版做适配时，**只依据用户给出的需求描述与本仓代码**，不要臆测公司版实现细节。

### 0.4 不必与公司版一致的内容（只合并「能力」）

本仓是**外网自开发环境**，下面这些「环境适配」内容各自适配所在环境即可：**不做同步、不要刻意对齐、不随交付包分发**。

| 内容 | 说明 |
|------|------|
| `AGENTS.md`（根 + `blend-heart/AGENTS.md`） | 给 Agent 的环境指引；两边可以完全不同，**不要求一致**，也不要把本仓的版本强行套到公司版 |
| Agent 规则类文件 | `docs/agent-guidance/`、`.cursor/rules/` 等，同理 |
| 本机配置 | `config/project_map.md`、`local-env.yaml`、`skill-mounts.yaml`、`control/batch/jobs.yaml`（均不入库、不随包） |
| 环境相关约定 | 内网**无 PowerShell**、不能联网装依赖、**禁止擅自 `git push`** 等限制**只适用于公司侧**；本仓是外网开发环境，可用 Node/PowerShell/其他工具、可推送，按用户指示执行（仍不把 push 当默认动作） |

**需要合给公司版的**：代码与能力（`.opencode/lib`、`tools/`、`bh-web/`、`registry/`、`packs/`、`skills/` 等），以及与该能力直接相关的设计文档（`design-blend-heart/specs/`）。

判断口径：**「换个环境还成立吗？」**
- 换个环境就不成立的 → 环境适配（各自维护，**不对齐**）；
- 换个环境仍然成立的 → 能力（**要合并**，按 §0.3 打包）。

## 1. 这是什么

`blend-heart` 是团队在 OpenCode 上的 **AI 跨项目开发底座**：统一方法、约定、Agent/命令与技能挂载，服务多个业务仓。本仓库是底座的工作区，业务仓与任务产物都在底座之外。

## 2. 目录边界（改之前先认）

| 路径 | 角色 | 处置 |
|------|------|------|
| `blend-heart/` | 运行时底座 / 控制面（被测） | 改造前先读 `design-blend-heart/CURRENT.md` |
| `design-blend-heart/` | 底座长期设计记忆（specs / plans / thinking） | 设计真源，改代码前先读 |
| `test-blend-heart/` | 验收夹具 + 模拟业务 + 检查脚本 | 用 `node run.mjs` 跑验收 |
| `design-docs/` | 各 topic 交付产物旁挂 | 不属于底座，按 Pack 的 output 落盘 |
| `tools/` | 本机工具（Maven / MySQL 数据等） | 只读使用，不提交 |
| `bh-releases/` | 离线升级包与清单 | 本机产物，勿提交 |
| `.tools/` · `.superpowers/` · `-p` · `$null` · `super_back/` | 本机 / 中间产物 / 备份 | 勿提交 |

Pack 与产物目录以 `blend-heart/registry/packs.yaml` 的当前配置为准。

## 3. 硬边界

**MUST**

- 改造 `blend-heart/` 前，先读 [`design-blend-heart/CURRENT.md`](./design-blend-heart/CURRENT.md) 和相关 `specs/`。
- 进入底座后按 [`blend-heart/AGENTS.md`](./blend-heart/AGENTS.md) 定位，再打开单文件，禁止预读整树。
- 业务仓只认系统 ID；本机路径只认 `config/project_map.md` 的「路径」列。
- 产物只写入当前 Pack 的 `output`。

**MUST NOT**

- 修改 `blend-heart/vendor/` 上游方法包正文（只读镜像）。
- 提交 `project_map.md`、密钥、`.env` 等本机 / 敏感内容。
- 把业务仓路径或本机绝对路径写进可提交文件。

## 3.1 执行环境

- **公司侧**（内网、无 PowerShell）按无 PowerShell 环境执行；**本仓是外网自开发环境**，PowerShell / Node 均可用（见 §0.4）。
- 但仓库内的脚本与文档示例仍优先用 `cmd.exe` / Node.js / Python 编写，保持**可移植**到公司侧；不要把 PowerShell 专用语法固化进要交付的文件。
- 涉及命令选择、脚本兼容和失败处理时，先读 [Windows 命令环境约束](./docs/agent-guidance/windows-command-policy.md)（该文面向公司侧）。

## 4. 常用入口

| 要做什么 | 看 / 跑 |
|----------|---------|
| 理解工作区总览 | [`WORKSPACE.md`](./WORKSPACE.md) |
| 看底座当前架构 | [`design-blend-heart/CURRENT.md`](./design-blend-heart/CURRENT.md) |
| 看会话 / 分层规则 | [`blend-heart/AGENTS.md`](./blend-heart/AGENTS.md) |
| 看人用上手说明 | [`blend-heart/docs/howto/上手.md`](./blend-heart/docs/howto/上手.md) |
| 看设计分享图 | [`design-blend-heart/show_docs/index.html`](./design-blend-heart/show_docs/index.html) |
| 看验收夹具 | [`test-blend-heart/README.md`](./test-blend-heart/README.md) |
| 打开控制台（设置 → 环境与能力 → AGENTS.md 编辑） | http://127.0.0.1:8787/config/agents-md |

## 5. 常用命令

```bat
# 启动控制台网页（在 blend-heart/ 下，双击或运行 start-bh-web.bat）
.\start-bh-web.bat

# 底座体检（在 blend-heart/ 下）
node tools/bh-doctor/index.mjs

# 跑验收（在 test-blend-heart/ 下）
node run.mjs

# 底座离线升级（在 blend-heart/ 下，或控制台「离线升级」页）
.\update-base.bat
```

## 6. 开工前的最小检查

1. 确认要改的是底座、设计记忆，还是验收夹具。
2. **先确认这条需求是否属于「公司版已实现」**（见 §0.1）：是则本仓不重复实现，只做主线侧需要的事。
3. 改底座：读 `design-blend-heart/CURRENT.md` → 相关 `specs/` → 再动 `blend-heart/`。
4. 改完跑相关单测 / `bh-doctor` / `node run.mjs` 中与本变更相关的验收项。
5. 改了控制台（bh-web）或底座运行时代码：重建前端并重启控制台（`blend-heart/bh-build-web.bat`）。
6. 架构或目录有变化时，同步 `design-blend-heart/CURRENT.md` 与 `show_docs/diagrams/01-base-architecture.html`。
7. **需要交付给公司侧时**：按 §0.3 打成「保留目录结构的文件包 + MANIFEST + 合并说明」，放 `bh-releases/`，并标明哪些文件可整文件覆盖、哪些必须按改动点合并。
