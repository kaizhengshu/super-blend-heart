# Chat 会话纪要 · 后管商品列表展示可售库存角标

## 诉求
后管列表一次聚合商品与库存可售数，避免 N+1。

## FE / BE
- FE: `mall-admin`
- BE: `mallgoods`, `mallstock`

## 涉及系统
- `mall-admin`
- `mallgoods`
- `mallstock`

## 结论（模拟）
- 跨 3 仓：建议新开 session 选 Pack=`bh-dev-assist`（route 1）

> task_id: t-20260721-fe88
