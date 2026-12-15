# 切换 Pack

**挂载真源**：[`registry/packs.yaml`](../../registry/packs.yaml)。  
**怎么选**：[`pack-routing.md`](../../standards/dev/pack-routing.md)。

## 推荐方式（开题）

`@bh-welcome` 回 **`0`–`4`**（续跑先 **`c`**）→ 插件写入 `pack-load.active_pack` 并 **reload** → 切到对应主 Agent。

| 回 | `active_pack` | 主 Agent | 产物根 |
|----|---------------|----------|--------|
| 0 | `chat` | `@bh-chat` | `../design-docs/chat/` |
| 1 | `bh-dev-assist` | `@bh-dev-assist` | `../design-docs/bh-dev-assist/` |
| 2 | `bmad` | `@bh-bmad` | `../design-docs/bmad-output/` |
| 3 | `superpowers` | `@bh-superpowers` | `../design-docs/superpowers/` |
| 4 | `mattpocock` | `@bh-mattpocock` | `../design-docs/mattpocock/` |

## 手工改配置

编辑 `control/pack-load.yaml` 的 `active_pack`，**新开 session**（同一 topic 不中途窜 Pack，见 [`pack-isolation.md`](../../standards/dev/pack-isolation.md)）。

新 Pack 登记进 `registry/packs.yaml`（Git/PR 管控）。本机不想用的 Pack 写入 `disabled_packs`（默认全开，无需白名单）。

约定与地图仍查 [`doc-index.yaml`](../../registry/doc-index.yaml)。

改业务仓时统一：**系统ID → `project_map` → 仓根 `AGENTS.md`**。

---

## 试用 BMAD（`2`）

官方投影 **bmad-method v6.10.0**。入口技能：**`bmad-help`**。

```yaml
# control/pack-load.yaml
active_pack: bmad
```

或 `@bh-welcome` → **`2`** → `@bh-bmad` → 加载 **`bmad-help`**，再按推荐调用其它 `bmad-*` 技能。

| 路径 | 说明 |
|------|------|
| `vendor/_bmad/` | 安装实体 |
| `skills/pack/bmad/` | Pack 技能树 |

升级 / junction / 离线重装：[`packs/bmad/README.md`](../../packs/bmad/README.md)。  
切回：`active_pack: bh-dev-assist`，**新开 topic / session**。

---

## 试用 Superpowers（`3`）

官方包 **superpowers** v6.1.1（`vendor/superpowers/`）。入口：**`using-superpowers`**。

```yaml
active_pack: superpowers
```

常用技能（均在 `skills/pack/superpowers/<名>/SKILL.md`）：

| 技能 | 用途 |
|------|------|
| `using-superpowers` | 入口纪律 |
| `brainstorming` | 澄清 → specs |
| `writing-plans` | 实现计划 |
| `subagent-driven-development` / `executing-plans` | 按计划执行 |
| `systematic-debugging` | 排错 |

典型路径：brainstorming → `../design-docs/superpowers/specs/` → Approve → writing-plans → 执行。  
详情：[`packs/superpowers/README.md`](../../packs/superpowers/README.md)。

---

## 试用 Matt Pocock（`4`）

官方包 **mattpocock/skills** commit `5b15a47`（`vendor/mattpocock-skills/`）。入口：**`ask-matt`**。

```yaml
active_pack: mattpocock
```

常用技能（均在 `skills/pack/mattpocock/<名>/SKILL.md`）：

| 技能 | 用途 |
|------|------|
| `ask-matt` | 入口路由：推荐当前任务该走哪条流 |
| `grill-me` / `grill-with-docs` | 开工前对齐 + 沉淀领域语言 |
| `tdd` | 红-绿-重构 |
| `diagnosing-bugs` | 分阶段排错循环 |
| `to-spec` / `to-tickets` / `implement` | 规格 → 拆票 → 实现 |
| `code-review` / `handoff` | 结案审查 / 交接 |

底座纪律：`setup-matt-pocock-skills` / `to-spec` / `to-tickets` / `triage` 一律 **local files 模式**，spec / tickets / CONTEXT / ADR 落在当前题目录，不配置 GitHub / Linear。  
详情：[`packs/mattpocock/README.md`](../../packs/mattpocock/README.md)。

---

## 按需：diagram-design（hourly，非 Pack）

**不进**默认 Session preset；显式启用 skill **`bh-hourly-diagram-design`**。

示例话术：

```text
启用 bh-hourly-diagram-design，画一张架构图：前端、后端、Redis、DB
```

Agent：读 `skills/hourly/diagram-design/SKILL.md` → 官方 `vendor/diagram-design/skills/diagram-design/SKILL.md` → HTML 落到 `../design-docs/diagrams/`。

镜像与升级：[`vendor/README.md`](../../vendor/README.md)。接入 hourly 规范：[`新增-hourly-skill.md`](./新增-hourly-skill.md)。
