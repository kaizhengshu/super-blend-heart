# storegoods-test

商品主数据服务（Spring Boot 3.2.5 + MyBatis + MySQL），端口 **8081**。  
创建/更新/删除商品时通过 RestClient 同步 **storestock-test**（默认 `http://127.0.0.1:8082`）。

## 前置

本机 MySQL 可用，并准备：

```sql
CREATE DATABASE IF NOT EXISTS mall_goods DEFAULT CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'mall'@'%' IDENTIFIED BY 'mall';
GRANT ALL ON mall_goods.* TO 'mall'@'%';
FLUSH PRIVILEGES;
```

建议先启动 storestock-test（8082），再启动本服务。

## 运行

```bash
mvn spring-boot:run
```

健康检查：

```bash
curl http://127.0.0.1:8081/api/health
```

## API

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/brands` | 品牌列表 |
| GET | `/api/categories` | 类目列表 |
| GET | `/api/products` | 商品列表（含 best-effort `quantity`） |
| GET | `/api/products/{id}` | 商品详情 |
| POST | `/api/products` | 创建商品；body 可含 `initialQty` |
| PUT | `/api/products/{id}` | 更新；body 可含 `quantity` 同步库存 |
| DELETE | `/api/products/{id}` | 删除并同步删库存 |
| GET | `/api/health` | 健康检查 |

