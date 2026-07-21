# 00 — 产品定位 / 哲学 / 仓结构

## 1. 这块解决什么问题

回答「OmO 是什么、为何存在、仓如何分层」，为后续入口与实现分析定坐标系。

## 2. 关键设计

### 产品形态

- **Ultimate（OpenCode）**：完整 harness — 多 agent、54+ hooks、内置 MCP、Team Mode、ultrawork / ulw-loop 等。
- **Light（Codex CLI）**：可移植组件子集（rules、lsp、ultrawork…），**不做** agent 编排（交给 Codex 自身）。
- npm 名仍常为 `oh-my-opencode`；产品名过渡为 **Oh My OpenAgent**。

### 运行时叙事（文档层）

```
User → IntentGate → Sisyphus（编排）
                 ├ Prometheus（规划访谈）
                 ├ Atlas（计划执行）
                 ├ Oracle / Librarian / Explore …
                 └ Category agents（按任务类选模型）
```

委托时选 **category**（如 `visual-engineering`、`deep`、`quick`），不直接绑死模型名。

### 仓分层（ROADMAP 目标 DAG）

| Layer | 内容 | 边界 |
|-------|------|------|
| Core | 纯 TS：rules / AGENTS.md / config / model / todo SM… | 无 harness 依赖 |
| MCP | LSP 等 stdio 服务 | 进程边界 |
| Skills | SKILL.md | 声明式、零运行时 |
| Adapters | `omo-opencode` / `omo-codex` / senpi / pi-* | 薄胶水 |
| Platform / Web | 启动包、站点 | 叶子 |

表达优先级（性能导向）：**Skill → MCP → Tool → Hook**（越靠后越侵入 agent loop）。

### 哲学（manifesto / ROADMAP）

- 人工介入 = 失败信号；人只发起，agent 干完。
- 多模型编排 > 单一供应商锁死。
- Token 可为生产力付费；简单任务用便宜模型。
- 「为人写接口」可让位于「为 agent 好跑」——但文档用 markdown 表达意图，忌过早跨 harness 抽象。

## 3. 关键实现（仓地图）

| 路径 | 角色 |
|------|------|
| `packages/omo-opencode/` | OpenCode adapter 主体（~插件源码主战场） |
| `packages/*-core/` | 已抽出的 harness 中立 Core（约 19 个） |
| `packages/omo-codex/` | Codex Light |
| `.opencode/{command,skills}` | 随包投影的命令/技能 |
| `docs/guide/` | 人类指南（安装、编排、模型匹配） |
| `bin/` | CLI：`oh-my-opencode` / `oh-my-openagent` / `omo`（注意 `bunx omo` 会撞无关包） |

根 `package.json` workspaces 明确列出 Core + Adapters；主包 `main` 指向 `dist/index.js`（发布产物）。

## 4. 与 OpenCode 的融合方式（高纬）

1. **插件注册**：安装器写入用户/项目 `opencode.json` 的 plugin 数组（`oh-my-openagent`，兼容旧名）。
2. **配置旁路**：`oh-my-openagent.json[c]` / 遗留 `oh-my-opencode.json[c]`；与未来 harness 中立 `omo.json`（已在 Senpi 验证）并行演进。
3. **行为注入**：不 fork OpenCode；通过 `@opencode-ai/plugin` 的 hooks / tools / config handler 挂入会话生命周期。
4. **静态投影**：`.opencode/command`、`.opencode/skills` + 运行时 skill loader 叠加。

## 5. 对标 blend-heart

| 维度 | OmO | blend-heart（CURRENT） |
|------|-----|------------------------|
| 定位 | 通用 coding harness（多模型编排） | 公司方法底座（Pack + 能力 + 跨系统交付） |
| 宿主 | OpenCode（+ Codex Light） | OpenCode 为主 |
| 配置 | plugin JSON / 演进中 omo.json | `config/packs.yaml` + `user.yaml` SSOT |
| 编排 | Sisyphus + specialists + category | Pack route / agents（dev-coordinator 等） |
| 扩展 | hooks/tools/MCP 重 | Pack skills + 少量 plugins |
| 北极星 | 无人介入完整交付 | 高质量跨系统交付、少沟通 |

**可学**：编排叙事清晰（编排器 / 规划 / 执行 / 类别路由）；**勿盲抄**：OmO 是「agent OS」，BH 是「公司方法平台」——边界与合规约束不同。

## 6. 优质提取

1. **Core / Adapter 分层意图** — ROADMAP：逻辑进 Core，宿主只留胶水 → BH 可对照 `plugin/lib` vs Pack 正文。
2. **Skill→MCP→Tool→Hook 优先级** — 少侵入优先 → BH 技能挂载与插件边界可对齐。
3. **Category 而非硬编码模型** — 配置可演进 → BH capabilities / route 可借鉴「意图类」层。
4. **Ultimate vs Light 切分** — 同一产品不同 harness 表面 → BH 若多宿主时可复用思路。

## 7. 风险 / 不适合直接抄

- 体量巨大（数千 TS 文件 + 平台二进制包）；BH 应摘模式而非整仓依赖。
- 「人离开」哲学与公司流程（评审、合规、多系统确认）可能冲突——要选择性吸收 continuation，而非消灭人闸。
- 过早 multi-harness 抽象：OmO 自己也警惕；BH 更应先把 OpenCode Pack 做稳。

## 8. 下一模块带着的问题

插件真正的 `PluginModule` 装配顺序是什么？config / managers / hooks / tools 谁先谁后？重复插件与 skill 冲突如何检测？
