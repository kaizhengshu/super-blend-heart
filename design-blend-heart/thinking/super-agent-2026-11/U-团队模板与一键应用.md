# U · 团队模板与一键应用

> 2026-11-24 · 团队提供流程模板，用户粘贴需求即可一键套用
> 结论：模板是「计划快照 + 参数 + 治理」，不是权限；应用后仍要生成 Mandate、走 BH 的普通 job。

---

## 1. 两种模板，不要混

| | Job 模板（BH 已有） | 线程/流程模板（新增） |
|---|---|---|
| 内容 | 一条 job 的字段 | 一张 Mission 的 DAG：节点、依赖、时间点、审批、验收 |
| 粒度 | 单任务 | 多任务 |
| 落点 | `templates.yaml` | `mission-templates.yaml`（或 control 下独立目录） |
| 应用结果 | 预填一条 job | 生成 Mission + N 条 job/topic |
| 治理 | 平台/自定义、reviewStatus | 团队空间、版本、发布/下线、兼容性 |

**「线程模板」我理解为后者：一张可复用的任务组计划。**

---

## 2. 模板里应该有什么

```yaml
id: tpl-pay-migration
name: 支付网关迁移
team: 研发效能
version: 1.2.0
status: published          # draft / published / deprecated
owner: team-rd
review: approved

params:
  - key: requirement
    required: true
  - key: systemIds
    type: string[]
    required: true
  - key: deadline
    type: date
  - key: budget
    type: number
    default: 900000

defaults:
  maxParallel: 2
  approvalTimeoutMin: 60
  missedSlot: run-late

nodes:
  - id: research
    title: 接口差异调研
    kind: prompt
    pack: research
    dispatchAt: 60
    approval: auto
    output: interface-diff.md
  - id: design
    title: 迁移方案设计
    kind: workflow
    pack: superpowers
    deps: [research]
    dispatchAt: 120
    approval: human
    writeScope: ["design-docs/**"]
  # ...

guards:
  requiredPacks: [superpowers, research]
  maxNodes: 12
  budgetCap: 1200000
```

关键字段：

- **params**：需求、系统、截止时间、预算；有 schema、必填、默认值；
- **nodes**：kind / pack / prompt / deps / dispatchAt / approval / writeScope / evidence；
- **guards**：必需 Pack、节点上限、预算上限、最低 BH 版本；
- **version / status / review**：团队治理；
- **owner / team**：谁维护、谁审批。

---

## 3. 一键应用的完整流程

```text
用户粘贴需求
  → 匹配模板（1~3 个推荐）
  → 抽取参数（系统、截止、预算）
  → 预览：DAG / 时间线 / 人工节点 / 预估成本
  → 一键应用
      → 创建 Mission（快照模板版本）
      → 逐节点生成普通 job / 题（走 upsertJob）
      → 生成 Mandate（按发起人与策略）
      → 进入计划，等人确认或直接运行
  → 应用后可改节点、改时间、改审批
```

**一键不等于跳过确认**：默认先给预览；高风险模板（发布、付款、删除）应用前必须人确认。

---

## 4. 匹配：从需求到模板

- 关键词/标签初筛（迁移、故障、白皮书、卡壳）；
- 语义匹配（向量或模型）给出 1~3 个候选；
- 每个候选显示：团队、版本、节点数、预计时长、需要哪些 Pack、人工节点数；
- 没有匹配 → 建议「从空白 Mission」或「让融融现拆」，不要硬套。

**模板不是越多越好**：候选超过 3 个，用户选择成本会超过收益。

---

## 5. 治理

| 问题 | 设计 |
|---|---|
| 谁发布 | 项目负责人合并 git；应用内不做审批 |
| 版本 | 语义化版本；应用时快照 `templateVersion` |
| 下线 | deprecated 仍可查看，不可新应用；在途 Mission 不受影响 |
| 兼容 | guards 校验 Pack / BH 版本；不满足 → 预览期拒绝 |
| 权限 | 团队模板仅团队可见；平台模板公开 |
| 审计 | 谁在什么时候、用什么需求、应用了哪个版本 |

---

## 6. 安全边界

- **模板不是授权**：应用只生成计划；Mandate 仍按发起人、系统、策略生成；
- **模板不能删闸门**：策略要求的闸门只加不减；
- **模板不能自造 Pack**：只能引用注册过的 Pack；
- **模板不能超预算**：guards 的 budgetCap 是上限，应用时再校验；
- **模板不能带密钥**：参数里不允许 secret；密钥走本机配置。

---

## 7. 边界情况

| 情况 | 处理 |
|---|---|
| 需求为空 | 用模板默认 description，允许应用，但标记「未填需求」 |
| 匹配到多个 | 让用户选，不自动选第一个 |
| 参数缺失/非法 | 预览期标红，不允许应用 |
| 缺少 Pack | 预览期拒绝，提示安装或换模板 |
| 节点超上限 | 拒绝，提示拆模板 |
| 预算超上限 | 拒绝或要求人确认 |
| 重复点击应用 | 幂等：同一 `requestId` 只生成一个 Mission |
| 应用中途失败 | 事务回滚已创建的 job/topic（复用 upsertJob 的回滚） |
| 模板更新 | 在途 Mission 用快照版本，不自动升级 |
| 模板下线 | 在途不受影响；新应用拒绝 |
| 无权限 | 预览可看，应用拒绝 |

---

## 8. 落点：BH 内部的独立模块，不动老功能

超级 Agent 是 BH 内部**相对独立的模块**，不是新仓库/新服务：

```text
blend-heart/superagent/
  templates/missions/*.yaml   # 团队维护，git 管理
  lib/                        # coordinator / templates / state / adapter
control/superagent/           # 运行时状态（gitignore）
bh-web/src/views/SuperAgentView.vue
```

- **不进** BH 的 `templates.yaml`；
- **不改** BH 的 jobs/topics schema；
- Mission ↔ job/topic 的关系放 sidecar `links.json`；
- 创建节点仍走 BH 现有 service（workflow 自动开题）；
- 特性开关默认关；关掉后导航/路由/tick 都不注册，老用户无感。

详见 [V-模块边界.md](./V-模块边界.md)。

---

## 9. DEMO 里已经有了

- 顶部「模板」按钮，打开团队模板库；
- 4 个模板：版本迁移、故障应急、白皮书、卡壳演练；
- 输入需求 → 「匹配模板」→ 一键应用；
- 应用后：
  - Mission 标题/目标写入需求；
  - 计划带 `template` 元数据（团队/名称/版本）；
  - 仍可改节点、改审批、重新运行。

![团队模板](design-blend-heart/thinking/super-agent-2026-11/mission-studio/preview-templates.png)

---

## 10. 还需要定

1. 模块目录叫 `blend-heart/superagent/` 还是 `.opencode/lib/bh-superagent/`？
2. `BhPort` 是直接 import 现有 service，还是走 console-api 内部函数？
3. 特性开关默认关，灰度名单怎么定？
