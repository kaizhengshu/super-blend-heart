# 共建与避免造轮子

> 平台契约。服务目标：**全员共用一套 AI 开发环境，能力可发现、可复用、可登记，禁止百人各造一套提示词/技能。**  
> 人怎么上手：[`docs/howto/上手.md`](../../docs/howto/上手.md)。  
> 扩展登记：[`extensibility.md`](./extensibility.md)；放置：[`skills.md`](./skills.md)。  
> 会话三分法：开题 `packs`+welcome · 怎么做 `modules/<pack>` · 约定地图 `capabilities`。

## 原则

1. **先搜后建**：新 Agent / Skill / Pack / 长提示词上库前，必须在下文「检索序」查过，写清「未命中 / 要扩展谁」。
2. **官方优先于自研**：BMAD / Superpowers / 已有 vendor 能覆盖的，用 Pack 或 hourly 薄包装，**禁止**再写一套平行方法论。
3. **暗挂无效**：只存在个人目录、未进 `packs.yaml` / `base-index.yaml` / `.opencode` 约定目录的能力，**不算**团队环境的一部分。试验 Pack 须写在 `user.yaml` 的 `experimental_packs`，稳定后 PR 升格。
4. **私货与共建分离**：一次性会话把戏可留在私人笔记；要复用的必须进本仓 Git + 登记。
5. **小步共建**：优先改 docs（有正文的 howto/stacks/ops）与系统地图；踩坑/案例/领域**首篇再建目录**；升 Agent·Pack 须 Maintainer 或明确授权 Reviewer。

## 检索序（造之前按序查）

| 序 | 查哪里 | 防什么轮子 |
|----|--------|------------|
| 1 | `config/packs.yaml` + `modules/*` + `.opencode/agents|skills|commands` | 已有 Pack / 流程 / 挂载 |
| 2 | `config/base-index.yaml` + `plugin/hourly-skills/` + 地图 | 已有底座约定 / hourly / 系统登记 |
| 3 | `vendor/` | 官方整包已镜像 |
| 4 | `standards/` + `docs/howto` + `docs/stacks` +（若已有）`docs/cases|pitfalls|domain` | 规范与案例已写过 |
| 5 | 外部：上游发行说明（是否该 `vendor` 升级而非分叉改） | 分叉腐烂 |

未跑完检索序就新建能力 → Reviewer **可直接要求关闭 PR 或改成扩展现有条目**。

## 贡献分层（百人角色）


| 角色         | 大约占比 | 可做                                    | 不可擅做                  |
| ---------- | ---- | ------------------------------------- | --------------------- |
| 使用者        | 大多数  | 按治理开题、改业务仓、写 topic 反馈                 | 向共享仓暗塞 Skill          |
| 贡献者        | 自愿   | pitfalls、cases、探索指南、系统登记、小 skill（已检索） | 改分层目录名、门禁 ID          |
| Reviewer   | 若干   | 审扩展 PR、盯「先搜后建」                        | 绕过 Maintainer 做 MAJOR |
| Maintainer | 极少   | 准入模块/Pack、发版、废弃                       | —                     |


| 变更 | 谁合入 |
|------|--------|
| docs / 探索指南 / 已检索的 hourly skill | Reviewer 即可 |
| 新 module / Method Pack / 改 gates·分层 | Maintainer |
| vendor 大版本升级 | Maintainer |

（设计阶段可由底座创建人兼任 Maintainer；稳定后再拆 CODEOWNERS。）

## 允许的共建类型（由轻到重）


| 类型          | 落点                                               | 审查重点                                                 |
| ----------- | ------------------------------------------------ | ---------------------------------------------------- |
| 踩坑 / 案例     | `docs/pitfalls/` · `docs/cases/`（**首篇再建目录**） | 可复用、无密钥                                              |
| 栈 / 领域知识    | `docs/stacks/` · `docs/domain/`（领域**首篇再建**）                  | 不绑个人仓盘符                                              |
| 新业务系统       | 本机 `project_map` + 仓根 `AGENTS.md`（探索指南仅非标）；共享边改 `systems-graph` | 见 [`docs/howto/登记-业务系统.md`](../../docs/howto/登记-业务系统.md) |

| 按需 Skill    | `plugin/hourly-skills/` + `base-index.yaml`    | 已检索；非默认膨胀                                            |
| 默认短 Skill   | `.opencode/skills/` + `packs.yaml` common/skills | **极严**：几乎每会话都用                                       |
| 领域模块        | `modules/<code>/`                                | `module.yaml` + 文档                                   |
| Method Pack | `_template-method` 拷贝 + `packs.yaml`             | 对外接口 + 非重复造方法论                                       |
| vendor 升级   | `vendor/` + `packs.yaml` skills 路径               | 优先上游，少局部魔改                                           |




## 明确禁止

- 再造「团队版 Superpowers / BMAD」正文（应 vendor + 投影）。  
- 复制同事私盘提示词进共享仓却不登记、不改名冲突。  
- 同一能力多目录多 ID 并存且无 deprecated。  
- 用个人绝对路径当「团队标准路径」。  
- 为省事跳过 `bh-doctor`。



## PR 最小声明（扩展类必填）

开 PR 描述中贴：

```text
检索结论：查了 registry / workflows / vendor / docs —— 命中 ___ / 未命中
选择：新建 | 扩展现有 <id或路径>
扩展轴：module | method_pack | agent | skill | tool | docs-only
```

然后照 [`extensibility.md`](./extensibility.md) PR 检查表执行。

## 与北极星的关系

- **少沟通 / 少造轮子**：能力可发现 → 不用群里问「谁有个提示词」。  
- **完整交付**：共用门禁与交付审计，不因个人流程分叉而无法收口。  
- **最小干预**：环境共建越好，开题与进仓越不依赖「找熟人」。

