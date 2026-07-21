# Chat 会话纪要 · 列表一次拉商品与可售库存

## 诉求
后管列表聚合商品主数据与可售库存，避免 N+1。

## FE / BE
- FE: `mall-admin`
- BE: `mallgoods`, `mallstock`

## 涉及系统
- `mall-admin`
- `mallgoods`
- `mallstock`

## 结论（模拟）
- 跨 3 仓：建议新开 session 选 Pack=`bh-dev-assist`（route 1）

> task_id: t-20260721-df4e
