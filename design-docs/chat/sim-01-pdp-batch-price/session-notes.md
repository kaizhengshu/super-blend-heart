# Chat 会话纪要 · 详情页批量查价

## 诉求
移动详情一次请求批量拉多 SKU 现价，避免 N+1。

## FE / BE
- FE: `mall-mobile-web`
- BE: `mall-detail-query`, `mall-price`

## 涉及系统
- `mall-mobile-web`
- `mall-detail-query`
- `mall-price`

## 结论（模拟）
- 跨 3 仓：建议新开 session 选 Pack=`bh-dev-assist`（route 1）

> task_id: t-20260721-6b12
