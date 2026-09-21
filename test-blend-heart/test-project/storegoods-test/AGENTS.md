# storegoods-test — Agent 导向图

> 品牌 / 类目 / 商品主数据，并同步库存到 storestock-test。**系统ID**：`storegoods-test`

## 栈

| 层 | 技术 |
|----|------|
| 语言 / 框架 | Java 17 / Spring Boot 3.2.5 / MyBatis 3.0.3 |
| 存储 / 中间件 | MySQL（库 `mall_goods`）；HTTP 调用 storestock-test |
| 类型 | 后端 |

## 分层（依赖只向下）

```text
controller  →  service  →  mapper / RestClient(storestock-test)  →  MySQL / HTTP
```

## 关联

- **上游调用方**：前台 / 后管（如 localhost:5173）
- **下游依赖**：storestock-test（`app.storestock-test.base-url`，默认 `http://127.0.0.1:8082`）
- **graph 边**：storegoods-test → storestock-test（库存读写）

## 约定

- 先读本文件再改代码；路径由 blend-heart `project_map` 解析。
- 创建商品后写库存；删除商品时删库存；列表/详情 best-effort 富化 `quantity`。
- 端口固定 **8081**。

## 命令

```bash
# 需本机 MySQL：库 mall_goods，用户 mall / mall；建议先启动 storestock-test:8082
mvn spring-boot:run
```

## 先看哪里

| 任务 | 打开 |
|------|------|
| HTTP 入口 | `src/main/java/com/storegoods_test/controller/` |
| 核心业务 | `src/main/java/com/storegoods_test/service/ProductService.java` |
| storestock-test 客户端 | `src/main/java/com/storegoods_test/client/MallstockClient.java` |
| 配置 / 端口 | `src/main/resources/application.yml` |

## 约束

- MUST: 改代码前已读本文件
- MUST NOT: 写死个人盘符路径；不要引入 Docker 作为运行前置
- PREFER: 保持 `/api/products` 契约字段名稳定
- VERIFY: `curl http://127.0.0.1:8081/api/health`


