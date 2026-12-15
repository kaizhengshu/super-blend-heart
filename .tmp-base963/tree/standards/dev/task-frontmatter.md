# 任务契约（task-topic.md）

本课题的身份证：续跑先读它；其中 `pack_id` 必须与当前 Pack / `active_pack` 一致，不符先切环境。

```bash
# 生成（勿手写）
node tools/topic/bh-topic-init.mjs --pack <pack> --topic <题名> [--system-ids a,b]
# 校验
node tools/topic/bh-topic-check.mjs --topic <题名> [--expect-active] [--audit]
```

落盘：`../design-docs/<pack output>/<task_id>/task-topic.md`。  
**一题一目录**；目录名 = `task_id` =「题名片段-tYYYYMMDD-xxxx」（含题名，便于人扫目录）。`topic` 为人读题名，可与目录名不同。  
旧题若目录名仍等于 `topic`，校验兼容。操作见 [`开题与续跑.md`](../../docs/howto/开题与续跑.md)。结案见 [`delivery-audit.md`](./delivery-audit.md)。

## 样例

```yaml
---
task_id: 商品规格查询接口-t20260720-ab12
pack_id: bh-dev-assist
topic: 商品规格查询接口
system_ids:
  - mall-meta
contract_version: 1
locked: true
---

# 商品规格查询接口
```

目录：`../design-docs/bh-dev-assist/商品规格查询接口-t20260720-ab12/`

## 字段

| 字段 | 取值 | 含义 |
|------|------|------|
| `task_id` | 如 `商品规格查询接口-t20260720-ab12` | = 目录名；稳定任务号；列表/续跑可用 |
| `pack_id` | Pack id | 走哪套方法；= 产物根 Pack，且 = `active_pack` |
| `topic` | 题名 | 人读短名；新开时写入，目录名另含唯一后缀 |
| `contract_version` | 现为 `1` | 契约格式版；人一般不改 |
| `locked` | 默认 `true` | 锁定 `pack_id`/`topic`；换方法请新开题 |
| `system_ids` | 系统 ID 列表（可选） | 涉及业务仓；应在 `project_map` |

同一 topic **禁止**中途改 `pack_id`。

## 运行时对齐

1. 以本题 `pack_id` 为准  
2. 对照 `pack-load.yaml` 的 `active_pack`  
3. 不一致 → 先切 Pack（续跑 `cN` 或开题路由）再干  
