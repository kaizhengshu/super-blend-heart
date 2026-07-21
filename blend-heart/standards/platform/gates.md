# 平台门禁接口

> 治理层契约：只规定 **门禁 ID、时机、通过条件（接口）**。  
> 谁写入状态、谁拒绝跳步 —— Method Pack 变真后实现；占位期可用勾选或 `gates` 字段名对齐。  
> 结案清单：[`../dev/delivery-audit.md`](../dev/delivery-audit.md)。

## 门禁目录

| 门禁 ID | 治理时机 | 通过条件（接口） |
|---------|----------|------------------|
| `route_confirmed` | 开题后、进 Pack 执行前 | 人已确认 `workflow` + `intensity`（见 [`../dev/pack-routing.md`](../dev/pack-routing.md)） |
| `open_questions_clear` | 进入「实现态」前 | 开放问题列表为空，或全部 `resolved` |
| `human_approve_design` | 进入「实现态」前（`intensity: full`） | 人对范围/设计点头 |
| `pack_root_ok` | 全程 | 产物只落在当前 Pack **唯一根**（[`../dev/paths.md`](../dev/paths.md)） |
| `delivery_audit` | 结案前 | [`../dev/delivery-audit.md`](../dev/delivery-audit.md) 勾完 |
| `sensitive_human_ok` | `sensitivity: gated` | 专人批准后再合并/发布 |

`express` 可将 `human_approve_design` 与开题确认合并为一次人审，但仍须满足 `route_confirmed` 与结案 `delivery_audit`。

## 状态字段名（建议对齐）

Pack / topic 状态文件（名称自定，建议 `agent_status.json`）中：

```json
{
  "gates": {
    "route_confirmed": "pending|passed",
    "open_questions_clear": "pending|passed",
    "human_approve_design": "pending|passed|skipped",
    "pack_root_ok": "pending|passed",
    "delivery_audit": "pending|passed",
    "sensitive_human_ok": "pending|passed|n/a"
  },
  "open_questions": [{ "id": "q1", "status": "open|resolved" }]
}
```

`skipped` / `n/a` 仅当该档位明确不适用（如 `express` 合并设计审、`sensitivity: normal`）。

## Method Pack 接入时须声明

在 `module.yaml`（或 Pack README）中声明：

- 支持哪些门禁 ID（上表全集或子集）
- 是否识别开题字段 `intensity` / `sensitivity`
- 唯一产物根路径

详见 [`extensibility.md`](./extensibility.md)「Method Pack 对外接口」。

## 未在本仓库强制执行

设计阶段 L0：**无**运行时拦截器。约束靠人 + 编排约定。内容期可为 doctor / 宿主 hook 做校验，但不改变本表 ID。
