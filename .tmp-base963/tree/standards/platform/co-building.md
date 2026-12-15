# 共建与避免造轮子

> 平台契约。服务目标：**全员共用一套 AI 开发环境，能力可发现、可复用、可登记。**  
> 人怎么上手：[`docs/howto/上手.md`](../../docs/howto/上手.md)。  
> 维护者接入：[`docs/maintainers/底座维护.md`](../../docs/maintainers/底座维护.md#快速接入5-文件心智)。  
> 扩展登记：[`extensibility.md`](./extensibility.md)；放置：[`skills.md`](./skills.md)。  
> 会话三分法：开题 `registry/packs`+welcome · 怎么做 `packs/<pack>` · 约定地图 `registry/doc-index`。

## 原则

1. **先搜后建**：新 Agent / Skill / Pack 上库前，必须跑「检索序」，写清「未命中 / 要扩展谁」。  
2. **官方优先于自研**：BMAD / Superpowers / vendor 能覆盖的，用 Pack 或 hourly 薄包装。  
3. **暗挂无效**：未进 `registry/packs.yaml` / `registry/doc-index.yaml` / `skills/` 约定目录的能力不算团队环境。新 Pack 直接改 `packs.yaml` 经 Git/PR 管控；本机隐藏用 `disabled_packs`（默认全开）。  
4. **私货与共建分离**：要复用的必须进 Git + 登记。  
5. **小步共建**：优先 docs / standards / doc-index；升 Pack 须 Maintainer 或授权 Reviewer。

## 检索序（造之前按序查）

| 序 | 查哪里 | 防什么轮子 |
|----|--------|------------|
| 1 | `registry/packs.yaml` + `packs/` + `.opencode/agents|commands` + `skills/` | 已有 Pack / 流程 / 挂载 |
| 2 | `registry/doc-index.yaml` + 地图 | 已有底座约定 / hourly |
| 3 | `vendor/` | 官方整包已镜像 |
| 4 | `standards/` + `docs/howto` + `docs/stacks` | 规范与案例 |
| 5 | 外部上游发行说明 | 该 vendor 升级而非分叉 |

## 贡献分层

| 角色 | 可做 | 不可擅做 |
|------|------|----------|
| 使用者 | 开题、改业务仓、topic 反馈 | 暗塞 Skill |
| 贡献者 | pitfalls、cases、hourly（已检索） | 改分层目录名、platform 基线契约 |
| Reviewer | 审扩展 PR | 绕过 Maintainer 做 MAJOR |
| Maintainer | 准入 Pack、发版、废弃 | — |

| 变更 | 谁合入 |
|------|--------|
| docs / hourly skill（已检索） | Reviewer |
| 新 Pack / 改 platform 契约·分层 | Maintainer |
| vendor 大版本 | Maintainer |

## 允许的共建类型

| 类型 | 落点 | 审查重点 |
|------|------|----------|
| 踩坑 / 案例 | `docs/pitfalls/` · `docs/cases/` | 可复用、无密钥 |
| 栈 / 领域 | `docs/stacks/` + `doc-index.yaml` | 不绑个人盘符 |
| 新业务系统 | 本机 `config/project_map.md` + 仓根 AGENTS | 见 [`登记-业务系统.md`](../../docs/howto/登记-业务系统.md) |
| 按需 Skill | `skills/hourly/` + `doc-index.yaml` | 已检索 |
| 本机暂存 Skill | `skills/local/`（默认不 PR） | 试稳再升格 hourly/pack/global |
| 全局 Skill | `skills/global/` + `common_skills` | **极严** |
| Method Pack | `packs/` + `registry/packs.yaml` | 非重复方法论 |
| vendor 升级 | `vendor/` + skills 路径 | 优先上游 |

## 明确禁止

- 再造团队版 Superpowers / BMAD 正文。  
- 复制私盘提示词却不登记。  
- 同一能力多 ID 并存且无 deprecated。  
- 个人绝对路径当团队标准。  
- 跳过 `bh-doctor`。

## PR 最小声明

```text
检索结论：查了 registry / packs / skills / vendor / docs —— 命中 ___ / 未命中
选择：新建 | 扩展现有 <id或路径>
扩展轴：pack | agent | skill | tool | docs-only
```

照 [`extensibility.md`](./extensibility.md) PR 检查表执行。
