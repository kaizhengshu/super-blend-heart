# storestock-test

SKU 库存服务（Spring Boot 3.2.5 + MyBatis + MySQL），端口 **8082**。

## 前置

本机 MySQL 可用，并准备：

```sql
CREATE DATABASE IF NOT EXISTS mall_stock DEFAULT CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'mall'@'%' IDENTIFIED BY 'mall';
GRANT ALL ON mall_stock.* TO 'mall'@'%';
FLUSH PRIVILEGES;
```

应用启动时会执行 `schema.sql` / `data.sql`（`spring.sql.init.mode: always`）。

## 运行

```bash
mvn spring-boot:run
```

健康检查：

```bash
curl http://127.0.0.1:8082/api/health
```

## API

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/stocks/{productId}` | 查询库存 |
| PUT | `/api/stocks/{productId}` | upsert，body `{ "quantity": N }` |
| POST | `/api/stocks` | 创建，body `{ "productId": N, "quantity": N }` |
| DELETE | `/api/stocks/{productId}` | 删除 |
| GET | `/api/health` | 健康检查 |

