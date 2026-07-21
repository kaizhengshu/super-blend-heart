# 测试夹具（test-blend-heart）

blend-heart 验收用业务仓夹具。当前拓扑：**三系统**。

| 系统ID | 角色 | 端口 |
|--------|------|------|
| mall-admin | Vue 后管 · 商品 CRUD | 5173 |
| mallgoods | 商品/品牌/类目 · MyBatis | 8081 |
| mallstock | 库存 · MyBatis | 8082 |

链路：`mall-admin → mallgoods → mallstock → MySQL`。

详见 [`test-project/README.md`](./test-project/README.md)。  
MySQL：[`infra/`](./infra/)（Docker compose 或本机 `tools/my.ini` 数据目录）。

设计：`../design-blend-heart/specs/2026-07-20-test-fixture-three-systems-design.md`
