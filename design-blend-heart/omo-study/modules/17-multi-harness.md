# 17 — Multi-harness / Codex Light / 分层

## 1. 这块解决什么问题

OmO 如何从「OpenCode 巨石插件」演进为 **Core + 多 Adapter**：Ultimate（OpenCode）vs Light（Codex）vs Senpi，以及它们**刻意不做**的抽象。

## 2. 关键设计

### 包角色（`packages/AGENTS.md`）

| 角色 | 代表 | 边界 |
|------|------|------|
| Core（~19） | model-core、rules-engine、skills-loader-core、team-core、omo-config-core… | 无宿主依赖 |
| MCP | lsp-tools-mcp、git-bash-mcp、lsp-daemon | stdio/进程 |
| Skills | shared-skills | 静态 SKILL.md |
| Adapters | **omo-opencode**、**omo-codex**、**omo-senpi**、pi-goal、pi-webfetch | 宿主胶水 |
| Platform | 12× os/arch launcher | 发布叶子 |
| Web | marketing | 独立 |

DAG 意图：Adapters → Core/MCP/Skills；例外：omo-opencode→omo-codex（安装分发过渡）、omo-senpi→senpi-task。

### 两版产品

| Edition | 宿主 | 有 | 无 |
|---------|------|----|----|
| Ultimate | OpenCode | 全量 agents/hooks/team/background… | — |
| Light | Codex CLI | rules、lsp、ultrawork、ulw-loop、comment-checker、部分 MCP… | **无** Sisyphus 编排、无 `team_*` 全套（Codex 自带协作面） |

Codex 身份：marketplace `sisyphuslabs` / `omo@sisyphuslabs`；npm `lazycodex-ai`。

### 反抽象原则（ROADMAP）

- **怀疑**统一 hook 接口横扫所有 harness  
- 行业 API 变得快 → 宁可适配器重复，也不过早抽象  
- 行为用 **markdown AGENTS** 表达，不是巨型 interface  
- OpenCode「不是架构中心」——只是当前最大 adapter；插件注入主循环有固有风险（重复 idle 注入、loop）

## 3. 关键实现要点

### omo-opencode

仍是主 npm dist 入口；最大耦合面；消费 Core。

### omo-codex（Light）

- `plugin/components/*`：独立工作区组件 + Codex lifecycle hooks  
- 安装写 `~/.codex` cache/marketplace/agents；**强制孤立 CODEX_HOME QA**  
- ultrawork：hook 只注短 pointer，全文在 skill（Codex 截断限制）  
- 无完整 BackgroundManager 编排栈

### omo-senpi

- 本地 path 安装；`omo.json` 生产读者（task）  
- 组件化 lsp/task/…；**故意不做 rules 组件**（Senpi 自带）  
- 与 OpenCode task/team 命名未完全对齐（文档承认 follow-up）

### pi-goal / pi-webfetch

独立小适配：目标续跑、受限 webfetch — 证明「薄 adapter + core」模式。

## 4. 与 OpenCode 的融合方式（在多宿主图景中的位置）

- OpenCode：server PluginModule + 深 hook 面 → **能力最全、耦合最深**  
- Codex：事件 hooks.json + 组件 CLI → **能力子集、宿主生命周期不同**  
- 共享：prompts-core、shared-skills、lsp-core、部分 category/model 知识  
- 配置：OpenCode 仍 `oh-my-openagent.json`；中立 `omo.json` 先 Senpi

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 宿主策略 | 多 harness，Core 抽取中 | **深耕 OpenCode + Pack** |
| 切分 | Ultimate vs Light 按宿主能力 | Pack 按公司方法切 |
| 抽象态度 | 明确反对过早统一插件 API | 同样应避免「一次抽象全宿主」 |
| 可迁移 | Core 思路（lib vs plugin） | `lib` 纯逻辑 + `.opencode/plugins` 胶水 |

**对 BH 的启示**：

1. **先把 OpenCode Pack 做透**，不要并行追 Codex。  
2. 若未来多宿主：先抽 **纯逻辑 core**（mount、topic contract、doctor 规则），adapter 可重复。  
3. Light 思路 =「宿主已有编排时只带 rules/skills/MCP」— 对应 BH 可把「方法正文」与「编排引擎」解耦。  
4. 用 AGENTS.md 写清边界，比 TypeScript 万能接口更贴 OmO/BH 文化。

## 6. 优质提取

1. **Core / Adapter / MCP / Skills 角色表**  
2. **Ultimate vs Light 能力清单式切分**  
3. **「怀疑统一 hook 层」决策原则**  
4. **Senpi-first 验证 omo.json** — 新契约先在绿场落地  
5. **Codex QA：孤立 CODEX_HOME + 实机证据** — 多宿主必须真跑  

## 7. 风险 / 不适合直接抄

- 维护 N 个 adapter 成本极高；BH 团队规模不匹配。  
- omo-opencode 仍巨石 — 「分层」是进行时不是完成时。  
- 跨 edition 命名漂移（task/team）会伤用户。

## 8. 下一模块带着的问题

把 00–17 映射到 BH CURRENT/Pack：差距矩阵与优先迁移清单？
