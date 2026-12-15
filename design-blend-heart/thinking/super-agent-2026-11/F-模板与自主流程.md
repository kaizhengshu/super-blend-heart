# 流程模板 × 自主规划：两种来源，一个回路

> 2026-11-22 · 讨论稿（未落地）
> 对应问题：人复用「流程模板」和 agent「自主创建流程」，这两件事怎么共存？BH 到底提供什么？

---

## 0. 结论

**这两种不是二选一，也不是两个系统，而是同一份 `plan.yaml` 的两个来源，外加一个「沉淀」回路。**

```text
人：选模板 / 改模板 ─┐
                      ├→ plan.yaml（唯一产物）→ 校验 → 闸门 → 执行 → 复盘
agent：检索模板/自主生成 ─┘                                      │
                                                                  ↓
                                                          沉淀为新模板 / 修订旧模板
```

三句话概括：

1. **模板 = 把人的判断前置**（流程形状已经审过，实例化就能跑，省掉计划评审）。
2. **自主规划 = 把人的判断后置到闸门**（形状现场生成，所以必须校验 + 按风险设闸门）。
3. **BH 提供的不只是「材料」，是三样东西**：**材料**（Pack/Skill/Agent/Tool/模型）、**规则**（schema + 校验 + 策略）、**质检**（闸门 + 验收 + 事件流）。只给材料、不给规则，agent 会拼出一个绕过审批的流程。

---

## 1. 统一模型：plan.yaml 是唯一产物

不管人还是 agent 产出，落盘的都是同一份 `plan.yaml`，只在头部记录**来源**：

```yaml
plan_version: 1
mission: mis-20261122-01
origin: template | agent | hybrid        # 谁生成的
templateRef:                              # origin=template/hybrid 时有
  id: mt-pay-migration
  version: 2.1.0
  params: { systemId: pay-gateway, target: v2 }
  deviations:                             # 相对模板改了什么
    - "把 design 的 model 从 standard 提到 strong"
    - "新增 node: data-rollback-check"
generatedBy: bh-planner                   # origin=agent 时
nodes: [...]
```

好处：
- 执行器、UI、审计只认一种格式，不用写两套；
- **模板实例化 = 参数替换**，不是另一条代码路径；
- 「模板 + agent 微调」天然就是 `hybrid`，不需要发明第三种东西。

---

## 2. BH 提供的「材料」到底是什么

你说 BH 提供基础材料，我认为要把它列成一张**可枚举的清单**，否则 planner 会以为什么都能造。

| 层 | 材料 | 谁维护 | planner 能做什么 |
|---|---|---|---|
| 能力 | Pack、Skill、Agent、Tool/MCP、模型档位 | 人（受治理） | **只能选**，不能造 |
| 知识 | `project_map`、`AGENTS.md`、工作类型树、文档索引 | 人 / 系统 | 只读引用 |
| 契约 | `brief.md` / `result.md` / acceptance schema / topic 契约 | BH 定义 | 必须遵守 |
| 治理 | 审批策略、预算、权限、审计 | 人或组织策略 | **不能绕过** |
| 观测 | run 记录、事件流、Token 计量 | BH 自动 | 只读 |

一句话：**planner 是装配工，不是供应商。** 缺材料时它输出 `capability_gap`，由人来补——这条我们上一版已经定了，这里再确认一次。

---

## 3. 模板层：人可复用的「菜谱」

### 3.1 模板不是一条 prompt，是「带参数和槽位的流程骨架」

```yaml
# mission-templates/mt-pay-migration/template.yaml
template_version: 1
id: mt-pay-migration
name: 支付网关版本迁移
scope: base                # base（随包分发）| user（本机）
version: 2.1.0
reviewStatus: approved     # 复用现有模板治理语义
workType: 研发-迁移

params:
  - key: systemId
    required: true
  - key: targetVersion
    default: v2
  - key: graySteps
    default: [5, 50, 100]

slots:                     # 节点骨架，参数化
  - id: research-api
    type: task
    role: researcher
    assignee: { pack: superpowers, agent: bh-worker-researcher, model: fast }
    brief: "调研 {{systemId}} 从当前版本到 {{targetVersion}} 的接口差异"
  - id: research-data
    type: task
    role: researcher
    dependsOn: []
  - id: design
    type: task
    role: designer
    dependsOn: [research-api, research-data]
  - id: design-gate
    type: gate
    gate: after
    approvers: [owner]
  - id: impl-api
    type: task
    role: backend
    dependsOn: [design-gate]
    writeScope: ["src/api/**"]
  # ...

policy:
  maxParallel: 2
  budgetTokens: 1200000
  requiredGates: [plan_review, design-gate]   # 模板自带的最低闸门
acceptance:
  - "回归用例全绿"
  - "保留 v1 读路径"
```

要点：
- **参数是显式的**（`params`），不是让人在 prompt 里手改；
- **槽位可以 fan-out**（`repeatFor: params.systems`），支持「每个子系统一个子任务」；
- **模板自带最低闸门**（`requiredGates`），但不是最终闸门——最终闸门由策略再并一次（见 §4.3）；
- **模板有版本**，mission 记录 `templateRef.version` 和 `params`，可复现。

### 3.2 模板要能「拼」，不要做成巨型模板

真实流程往往是「调研 → 设计 → 实现 → 测试 → 发布」，但不同任务只用到其中几段。建议支持**片段（fragment）**：

```text
fragments/
  design-review.yaml      # 设计 + 评审闸门
  impl-parallel.yaml      # 前后端并行 + 联调
  release-check.yaml      # 发布前检查
```

模板 = 片段的有序组合 + 参数。这样：
- 复用粒度更细，不会「一个模板 30 个节点，谁都不敢改」；
- 片段可以被多个模板引用，改一处全局生效（但要版本化）。

### 3.3 实例化 = 参数替换 + 校验 + 确认

```text
选模板 → 填参数 → 生成 plan.yaml → 校验器 → 人工确认（可跳过，见 §4.2）→ 执行
```

因为模板形状已经审过，**实例化默认可以跳过「计划评审」**——这就是模板带来的效率。但参数填错（比如选错系统）仍然要靠确认或试跑拦住。

---

## 4. 自主层：agent 自己造流程

### 4.1 它不是「从零想」，而是「先找现成的」

planner 的固定动作顺序：

```text
1. 检索模板（按 workType / 系统 / 目标关键词）
2. 命中且匹配 → 实例化（origin=template）
3. 命中但部分不适用 → 实例化 + 改编（origin=hybrid，记录 deviations）
4. 没命中 → 从材料目录生成（origin=agent）
5. 无论哪种，都过同一个校验器 + 闸门策略
```

**关键：不允许 planner 跳过第 1 步。** 否则它每次都会重新发明流程，模板永远长不大。可以在 plan 里要求它写一句「为什么没用模板」，作为可审计字段。

### 4.2 自主是分级别的，不是开关

| 级别 | 行为 | 适用 |
|---|---|---|
| **A0 建议** | 只产出 plan，人确认后才派发 | 新场景、高风险 |
| **A1 生成 + 人确认** | 默认档 | 大多数 agent 生成流程 |
| **A2 生成 + 策略自动批** | 有模板覆盖 / 低风险 / 预算内，自动放行 | 重复性任务 |
| **A3 运行中重规划** | 失败后自动改 DAG（只替换未执行节点），通知人 | 长任务 |

A3 的边界要写死：**只能替换「还没开始」的节点，不能改动已完成的产物，不能新增跨系统的写操作。**

> 一个外部实证（DeepSeek Super-agent 公开原型）：主动模式**默认 `observe`**，只观察记录；要自动接单必须切 `auto` 并命中启用规则；**新信息不会自行扩大已有授权**。原文还有一句：「语义范围仍由模型判断，权限与预算需程序约束。」
> 这和我们「默认 A1、A2 需策略命中、闸门只加不减」是同一个设计，可以直接引用为外部依据。

### 4.3 最重要的安全设计：闸门由策略决定，不由 plan 决定

这是「agent 自主创建流程」最容易出事的地方：**如果闸门写在 plan 里，agent 就可以为了跑得快而少写闸门。**

所以：

```text
最终闸门 = 模板 requiredGates ∪ 策略根据风险推导的 gates ∪ plan 自带的 gates
```

- 策略侧（orchestrator）看的是：影响面（系统数、写范围、是否不可逆）、预算、任务类型、历史失败率；
- plan 可以**加**闸门，不能**减**闸门；
- 预算同理：plan 提议，策略封顶。

一句话：**自主的是「怎么拆」，不是「要不要人看」。**

---

## 5. 沉淀回路：让模板和 agent 互相变强

```text
执行完成
  → Retro（复盘）
      ├─ 如果这次 plan 是 agent 生成且跑得好 → 提议沉淀为新模板（人审后发布）
      ├─ 如果是模板实例化但有 deviations → 提议修订模板（人审后升版本）
      └─ 写入 AGENTS.md / 模板说明（经验沉淀）
```

三条规则：
1. **agent 可以「提议」模板，不能直接发布**。创建 ≠ 发布，发布必须过人。
2. **模板的成功率要被记录**（用了几次、失败几次、平均 token），否则模板库会退化成一堆没人用的死文件。
3. **模板要能废弃**（deprecated），并且新 mission 不再推荐。

这就是 Addy 那套 Factory Model 里 `Retro` 的位置，也是「复利」真正发生的地方：**人写的模板让 agent 少犯错，agent 跑出的好流程让人多一个模板。**

---

## 6. 数据落点（与现有 BH 对齐）

| 东西 | 放哪 | 说明 |
|---|---|---|
| 流程模板 | `mission-templates/<id>/template.yaml` | base 范围随离线包分发；user 范围在本机 |
| 模板片段 | `mission-templates/_fragments/*.yaml` | 可被多个模板引用 |
| 模板登记 | `registry/mission-templates.yaml` | 索引 + 启用状态 + 版本 |
| 模板审核 | 复用现有 `reviewStatus` 语义 | 和 job 模板治理一致，不另造一套 |
| Mission 实例 | `../design-docs/<pack>/_missions/<id>/` | `plan.yaml` 里带 `templateRef` |
| 沉淀候选 | `_missions/<id>/retro.md` | 人审后转成模板 |

> 注意：**不要复用 `control/batch/templates.yaml`**。那是「单任务模板」，Mission 模板是 DAG，混在一起会把两边的表单和校验都搞乱。

---

## 7. 两个模式的入口（UI）

新建 Mission 时给两个并列入口，而不是一个「智能框」：

```text
┌─────────────────────────────┐  ┌─────────────────────────────┐
│  📋 从模板开始               │  │  ✦ 描述目标，让 AI 规划       │
│  支付网关迁移 v2.1           │  │  "把支付网关迁到 v2，灰度…"   │
│  订单履约 / 数据回填 / …      │  │                             │
└─────────────────────────────┘  └─────────────────────────────┘
```

- 模板卡片上显示：用了几次、成功率、平均耗时、需要填哪些参数；
- AI 规划的结果页要标注来源：`基于模板 mt-pay-migration v2.1（改了 2 处）` 或 `AI 生成`；
- 跑完之后给一个「保存为模板」的按钮（仅对跑得好的 mission 显示）。

---

## 8. 风险与对策

| 风险 | 表现 | 对策 |
|---|---|---|
| 模板爆炸 | 几十个相似模板，没人知道选哪个 | 片段化 + 按 workType 归类 + 使用率淘汰 |
| 模板僵化 | 参数太多，填起来比重新规划还累 | 参数 ≤ 5 个，其余用默认值；支持「先跑再改」 |
| agent 从不复用 | 每次都重新发明流程 | 强制先检索；记录「未复用原因」；复用率进指标 |
| agent 绕过闸门 | plan 里少写 gate | **闸门由策略计算，plan 只能加不能减** |
| 坏模板传播 | 一个错模板被复制 100 次 | 发布必须人审 + 版本化 + 可废弃 |
| 自主重规划失控 | A3 越改越乱 | 只能改未执行节点；改动写事件流；连续 2 次重规划失败就停 |

---

## 9. 需要你拍板的一件事

「agent 自主创建流程」到底自主到哪一步？三个选项：

- **A. 只到「建议」**：agent 出 plan，人确认后执行；模板只能人建。
- **B. 到「执行」**：agent 可以生成并直接执行（低风险/模板覆盖时），模板由人发布。
- **C. 到「发布」**：agent 跑完可以自己把流程存成模板，供以后复用。

我建议 **B**，并且把 C 改成「agent 提议、人发布」。
理由：执行错了可以重跑，模板错了会污染后面所有任务；而且**模板是可复用的资产，资产入库必须有人签字**。

---

## 10. 对上一版方案的影响

1. 新增 `mission-templates` 一等实体（+ 片段、登记、审核）。
2. `plan.yaml` 增加 `origin` / `templateRef` / `deviations`。
3. planner 增加「先检索模板」的硬步骤。
4. 闸门计算从「plan 驱动」改成「策略驱动 ∪ plan」。
5. 生命周期补 `Retro`，产出 `retro.md` 和模板候选。
