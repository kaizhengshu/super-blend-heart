# 任务契约（task-topic.md）

本课题的身份证：续跑先读它；其中 `workflow` 必须与当前 Pack / `active_pack` 一致，不符先切环境。

```bash
# 生成（勿手写）
node scripts/bh-topic-init.mjs --workflow <pack> --topic <题名> [--system-ids a,b] [--mode new] [--intensity full] [--sensitivity normal]
# 校验
node scripts/bh-topic-check.mjs --topic <题名> [--expect-active] [--audit]
```

落盘：`../design-docs/<pack output>/<topic>/task-topic.md`（目录名 = `topic`）。  
操作见 [`开题与续跑.md`](../../docs/howto/开题与续跑.md)；门禁 ID 见 [`gates.md`](../platform/gates.md)。

## 样例

```yaml
---
task_id: t-20260720-ab12
workflow: bh-dev-assist
topic: 商品规格查询接口
system_ids:
  - mall-meta
mode: new
intensity: full
sensitivity: normal
contract_version: 1
locked: true
---

# 商品规格查询接口
```

## 字段

| 字段 | 取值 | 含义 |
|------|------|------|
| `task_id` | 如 `t-20260720-ab12` | 稳定任务号；列表/续跑可用 |
| `workflow` | Pack id | 走哪套方法；= 产物根 Pack，且 = `active_pack` |
| `topic` | 题名 | = 目录名 |
| `system_ids` | 系统 ID 列表 | 涉及业务仓；应在 `project_map` |
| `mode` | `new` \| `modify` | 全新 vs 改旧（后者常要摸历史/影响面） |
| `intensity` | `express` \| `full` | 见下「力度」 |
| `sensitivity` | `normal` \| `gated` | 见下「敏感度」 |
| `contract_version` | 现为 `1` | 契约格式版；人一般不改 |
| `locked` | 默认 `true` | 锁定 `workflow`/`topic`；换方法请新开题 |

同一 topic **禁止**中途改 `workflow`。非法 `intensity`/`sensitivity` → 校验 T07。结案见 [`delivery-audit.md`](./delivery-audit.md)。

## 力度 `intensity`

问的是：实现前要不要**单独**再过一轮「人对设计点头」。

| 取值 | 何时用 | 规则 |
|------|--------|------|
| **`full`**（默认） | 跨仓、要交接、边界未齐 | 开题确认后、动手前还要设计确认（`human_approve_design`） |
| **`express`** | 单仓小修、边界已清 | 开题确认可兼设计确认；**仍要**路由确认 + 结案审计 |

拿不准用 `full`。`express` ≠ 免文档/免验收；`full` ≠ 必须写长 PRD。

## 敏感度 `sensitivity`

问的是：合并/发布前要不要**专人批准**（与力度正交，可组合）。

| 取值 | 何时用 | 规则 |
|------|--------|------|
| **`normal`**（默认） | 普通业务 | 无专人闸（`sensitive_human_ok` = n/a） |
| **`gated`** | 鉴权/支付/隐私/合规等 | 合入或发布前专人批（`sensitive_human_ok` = passed） |

## 运行时对齐

1. 以本题 `workflow` 为准  
2. 对照 `user.yaml` 的 `active_pack`  
3. 不一致 → 先切 Pack（续跑 `cN` 或开题路由）再干  
