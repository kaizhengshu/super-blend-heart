# Oh My OpenAgent → blend-heart 全维度学习计划

> 源码：`design-blend-heart/omo`（shallow clone of code-yeongyu/oh-my-openagent）  
> 产出：`design-blend-heart/omo-study/`  
> 模式：循环分块分析 → 最终聚合；单次上下文只吃一块  
> 截止：启动后 **3 小时**（见 `STATE.json` 的 `deadline`）

## 目标

1. 从高纬架构到具体实现，吃透 OmO 与 OpenCode 的融合方式  
2. 全维度对标 blend-heart（Pack / 插件 / agents / skills / config SSOT）  
3. 提取可迁移的优质设计与反模式  
4. 产出可读的学习文档 + 给 blend-heart 的行动建议

## 循环协议（每 tick）

1. 读 `STATE.json`；若 `status=done` 或已过 `deadline` → 写/刷新 `FINAL-AGGREGATE.md` 并停止循环  
2. 取 `modules[currentIndex]`（`pending`）  
3. 只读该模块 `scope` 内文件 + 必要邻接，**不扫全仓**  
4. 写 `modules/NN-*.md`（固定模板）  
5. 追加 `EXTRACTS.md`（可迁移点 / 风险 / 对标）  
6. 更新 `STATE.json`：模块 `done`，`currentIndex++`；刷新 `LEARNING.md` 索引  
7. 若全部完成 → 聚合并停循环

## 模块队列（入口 → 实现）

| # | id | 标题 | scope（相对 `omo/`） |
|---|-----|------|----------------------|
| 00 | overview | 产品定位 / 哲学 / 仓结构 | `README.md`, `docs/manifesto.md`, `docs/guide/overview.md`, `ROADMAP.md`, `package.json` |
| 01 | plugin-entry | OpenCode 插件入口与 Module 形态 | `packages/omo-opencode/src/index.ts`, `testing/create-plugin-module*`, `plugin-interface.ts`, `plugin-state.ts` |
| 02 | managers-hooks-tools | 运行时装配：managers / hooks / tools | `create-managers.ts`, `create-hooks.ts`, `create-tools.ts`, `plugin-dispose.ts` |
| 03 | plugin-hooks-surface | 宿主 Hook 面：chat/tool/event/config | `packages/omo-opencode/src/plugin/**` |
| 04 | hooks-catalog | 54+ lifecycle hooks 分类与模式 | `packages/omo-opencode/src/hooks/**`（抽样+索引） |
| 05 | agent-sisyphus | 主编排 Sisyphus | `agents/sisyphus/**`, `agents/agent-builder.ts` |
| 06 | agents-specialists | Prometheus / Atlas / Hephaestus / Junior | `agents/{prometheus,atlas,hephaestus,sisyphus-junior,builtin-agents}/**` |
| 07 | model-categories | 模型类别路由与 variant | `plugin/available-categories.ts`, `shared/agent-variant*`, `packages/model-core/**` |
| 08 | tools-skill | Skill 工具与加载 | `tools/skill/**`, `features/opencode-skill-loader/**`, `packages/skills-loader-core/**` |
| 09 | tools-task-slash | Task / Todo / SlashCommand | `tools/task/**`, `tools/slashcommand/**`, `features/builtin-commands/**` |
| 10 | background-delegate | 后台 agent 与委托 | `features/background-agent/**`, `packages/delegate-core/**` |
| 11 | team-mode | Team Mode / mailbox / tmux | `features/team-mode/**`, `packages/team-core/**`, `packages/tmux-core/**` |
| 12 | config-ssot | 配置加载与 SSOT | `plugin-config.ts`, `config/**`, `packages/omo-config-core/**` |
| 13 | mcp | 内置 MCP 与 OAuth | `mcp/**`, `packages/mcp-*-core/**`, `features/mcp-oauth/**` |
| 14 | ultrawork-loops | ultrawork / ralph / goal / continuation | `hooks/keyword-detector/**`, `hooks/ralph-loop/**`, `hooks/goal/**`, `hooks/todo-continuation-enforcer/**`, `packages/pi-goal/**` |
| 15 | agents-md-rules | AGENTS.md / rules 注入 | `packages/agents-md-core/**`, `packages/rules-engine/**`, `hooks/directory-agents-injector/**`, `hooks/rules-injector/**` |
| 16 | cli-install-doctor | CLI 安装与 doctor | `cli/**`, `bin/**`, `docs/guide/installation.md` |
| 17 | multi-harness | Codex Light / multi-harness 拆分 | `packages/omo-codex/**`, `ROADMAP.md`, workspaces 边界 |
| 18 | bh-crosswalk | blend-heart 全维对标矩阵 | `../CURRENT.md`, `blend-heart/.opencode/**`（只读对照） |
| 19 | aggregate | 聚合学习文档与行动清单 | 汇总已写 modules + EXTRACTS |

## 单模块笔记模板

```markdown
# NN — 标题

## 1. 这块解决什么问题
## 2. 关键设计（组件 / 数据流 / 控制面）
## 3. 关键实现（入口文件 → 调用链）
## 4. 与 OpenCode 宿主的融合点（API / 投影路径 / 生命周期）
## 5. 对标 blend-heart（现状 / 差距 / 可学点）
## 6. 优质提取（可迁移模式，带源码锚点）
## 7. 风险 / 不适合直接抄的点
## 8. 下一模块需要带着的问题
```

## 节奏

- 间隔：**8 分钟** / tick（3h ≈ 最多 ~22 次；模块 20 个可覆盖）  
- 每 tick 深度优先读源码，不写长篇空话  
- 超时未完成：聚合已完成部分 + `STATE.remaining` 清单
