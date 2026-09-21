# test-project

验收夹具业务仓（非底座）。仅三系统：后管 → 商品 → 库存。

| 系统ID | 说明 | 端口 |
|--------|------|------|
| storeweb-test | Vue 后管（商品 CRUD） | 5173 |
| storegoods-test | 品牌/类目/商品（MyBatis） | 8081 |
| storestock-test | 库存（MyBatis） | 8082 |

调用链：`storeweb-test` → HTTP → `storegoods-test` → HTTP → `storestock-test` → MySQL。

## 启动

```bash
# 1) MySQL（Docker 可选）
cd ../infra && docker compose up -d
# 或本机 MySQL：执行 sql/init.sql，用户 mall/mall，库 mall_goods + mall_stock

# 2) 后端（各开一窗，先 stock 后 goods）
cd storestock-test && mvn -q spring-boot:run
cd storegoods-test && mvn -q spring-boot:run

# 3) 前端
cd storeweb-test && npm install && npm run dev
```

浏览器：http://127.0.0.1:5173

