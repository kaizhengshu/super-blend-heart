# 跨仓影响分析（交付用例 sc-cross-impact-pdp 样例产物）

> 模拟 hourly / 影响分析输出。真实 Agent 跑通后可改写本文件或落到 design-docs。

## 变更摘要

- 系统：`mall-inventory` 可售字段契约调整（演示）
- 波及查询聚合：`mall-detail-query`

## 调用边

- edge_id: `e-pdp-query-inv`
- from: `mall-detail-query`
- to: `mall-inventory`

## system_ids

- mall-inventory
- mall-detail-query
- mall-item（SKU 骨架对齐，只读）
