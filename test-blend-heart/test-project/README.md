# test-project

验收夹具业务仓（非底座）。仅三系统：后管 → 商品 → 库存。

| 系统ID | 说明 | 端口 |
|--------|------|------|
| mall-admin | Vue 后管（商品 CRUD） | 5173 |
| mallgoods | 品牌/类目/商品（MyBatis） | 8081 |
| mallstock | 库存（MyBatis） | 8082 |

调用链：`mall-admin` → HTTP → `mallgoods` → HTTP → `mallstock` → MySQL。

## 启动

```bash
# 1) MySQL（Docker 可选）
cd ../infra && docker compose up -d
# 或本机 MySQL：执行 sql/init.sql，用户 mall/mall，库 mall_goods + mall_stock

# 2) 后端（各开一窗，先 stock 后 goods）
cd mallstock && mvn -q spring-boot:run
cd mallgoods && mvn -q spring-boot:run

# 3) 前端
cd mall-admin && npm install && npm run dev
```

浏览器：http://127.0.0.1:5173
