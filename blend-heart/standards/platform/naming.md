# 命名规范

| 类型 | 模式 | 示例 |
|------|------|------|
| 产品/仓 | `blend-heart` | 仓库名 |
| 命令 / Skill ID | `bh-<kind>-<name>` | `bh-hourly-cross-impact`、`bh-cmd-help` |
| 模块 code | 短小写 2–8 字符 | `core`、`java`、`know` |
| 系统 ID | kebab-case 英文 | `order-web` |
| 配置键 | snake_case | `blackbox_level`、`system_paths` |

禁止：路径/ID 含空格；用个人盘符当共享 ID。

## 模块

- **code**：全局唯一  
- **显示名**：写在 `module.yaml` 的 `name`  
- 命令形态（内容期）：`/bh-<module>-<action>`（如 `/bh-core-help`）

## Agent

| agent_id | OpenCode `@` / 文件 | workflow |
|----------|---------------------|----------|
| （开题） | `@bh-welcome` → `bh-welcome.md` | 选 Pack 前（default_agent） |
| （薄壳） | `@bh-dev-assist` → `bh-dev-assist.md` | bh-dev-assist |
| （规划） | `@bh-plan` → `bh-plan.md` | bh-dev-assist |
| （执行） | `@bh-build` → `bh-build.md` | bh-dev-assist |
| `bh-worker-researcher` | `@bh-worker-researcher` → `default-dev-agents/bh-worker-researcher.md` | bh-dev-assist |
| `bh-worker-analysis` | `@bh-worker-analysis` → `default-dev-agents/bh-worker-analysis.md` | bh-dev-assist |
| `bh-worker-backend` | `@bh-worker-backend` → `default-dev-agents/bh-worker-backend.md` | bh-dev-assist |
| `bh-worker-frontend` | `@bh-worker-frontend` → `default-dev-agents/bh-worker-frontend.md` | bh-dev-assist |
| `bh-worker-gateway` | `@bh-worker-gateway` → `default-dev-agents/bh-worker-gateway.md` | bh-dev-assist |
| `bh-worker-unittest` | `@bh-worker-unittest` → `default-dev-agents/bh-worker-unittest.md` | bh-dev-assist |
| `bh-worker-validation` | `@bh-worker-validation` → `default-dev-agents/bh-worker-validation.md` | bh-dev-assist |
| ~~`bh-worker-history`~~ | ~~`@bh-worker-history`~~ | **已删**（历史并入 researcher） |
| ~~`bh-worker-report`~~ | ~~`@bh-worker-report`~~ | **已删**（deliver 归 bh-build） |

OpenCode Agent：YAML frontmatter + system 正文；**文件名 = `@` 名**（工人统一前缀 `bh-worker-`）。  
真源是 `.opencode/agents/`（含子目录），勿另建平行登记表。  
官方 BMAD 不以 `bh-worker-*` 登记文件体，见 `vendor/_bmad/`（根 `_bmad` junction） / `plugin/hourly-skills/bmad/`。  

## Skill

| 类型 | ID | 位置 |
|------|-----|------|
| 默认 | `bh-skill-<name>` | `.opencode/skills/common/`（全局） |
| Pack 挂载 | 各 Pack skill 名 | `plugin/hourly-skills/<pack>/`（经 `packs.yaml` paths） |
| 按需 | `bh-hourly-<name>` | `plugin/hourly-skills/<name>/`（如 cross-impact；`/bh-hourly-*`） |

放置判定（何时默认 / hourly / 是否需要 `vendor/`）：**[`skills.md`](./skills.md)**。  
现有 hourly：`bh-hourly-cross-impact`、`bh-hourly-superpowers`、`bh-hourly-diagram-design`。  
默认会话规则：`AGENTS.md`（不再用 `bh-skill-nav`）。

## Plugin / 工具

| 类型 | 位置 |
|------|------|
| OpenCode 宿主插件 | `.opencode/plugins/` |
| 团队扩展 | `plugin/` |
| 工具脚本 | `plugin/tools/<name>/`（如 `bh-doctor`） |

ID 预留：`bh-tool-<name>`、`bh-cmd-<name>`。
