# 系统间调用关系（真源）

```mermaid
flowchart LR
  admin[mall-admin]
  goods[mallgoods]
  stock[mallstock]
  admin -->|HTTP /api| goods
  goods -->|HTTP /api/stocks| stock
```

| edge_id | from | to | protocol | note |
|---------|------|----|----------|------|
| e-admin-goods | mall-admin | mallgoods | http | 后管商品 CRUD |
| e-goods-stock | mallgoods | mallstock | http | 商品保存时维护库存 |
