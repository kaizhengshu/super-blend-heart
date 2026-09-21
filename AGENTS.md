# AGENTS.md — super-blend-heart 工作区协作入口

> 本文件是进入本仓库后的**第一份地图**：先认目录边界，再按任务打开单文件。
> 更细的底座控制面规则见 [`blend-heart/AGENTS.md`](./blend-heart/AGENTS.md)；本文件不重复其正文。
> Windows 命令环境约束见 [`docs/agent-guidance/windows-command-policy.md`](./docs/agent-guidance/windows-command-policy.md)。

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

- 本工作区按无 PowerShell 环境执行；命令优先使用 `cmd.exe`、Node.js 或 Python。
- 涉及命令选择、脚本兼容和失败处理时，先读取 [Windows 命令环境约束](./docs/agent-guidance/windows-command-policy.md)。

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
2. 改底座：读 `design-blend-heart/CURRENT.md` → 相关 `specs/` → 再动 `blend-heart/`。
3. 改完跑相关单测 / `bh-doctor` / `node run.mjs` 中与本变更相关的验收项。
4. 改了控制台（bh-web）或底座运行时代码：重建前端并重启控制台（`blend-heart/bh-build-web.bat`）。
5. 架构或目录有变化时，同步 `design-blend-heart/CURRENT.md` 与 `show_docs/diagrams/01-base-architecture.html`。
