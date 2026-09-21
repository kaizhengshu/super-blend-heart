# storestock-test — Agent 导向图

> SKU 库存读写服务。**系统ID**：`storestock-test`

## 栈

| 层 | 技术 |
|----|------|
| 语言 / 框架 | Java 17 / Spring Boot 3.2.5 / MyBatis 3.0.3 |
| 存储 / 中间件 | MySQL（库 `mall_stock`） |
| 类型 | 后端 |

## 分层（依赖只向下）

```text
controller  →  service  →  mapper  →  MySQL
```

## 关联

- **上游调用方**：storegoods-test（创建/更新/删除商品时同步库存；列表查询库存）
- **下游依赖**：无
- **graph 边**：见 systems-graph（storegoods-test → storestock-test）

## 约定

- 先读本文件再改代码；路径由 blend-heart `project_map` 解析。
- 对外契约字段：`productId`、`quantity`；保持稳定。
- 端口固定 **8082**。

## 命令

```bash
# 需本机 MySQL：库 mall_stock，用户 mall / mall
mvn spring-boot:run
```

## 先看哪里

| 任务 | 打开 |
|------|------|
| HTTP 入口 | `src/main/java/com/storestock_test/controller/StockController.java` |
| 核心业务 | `src/main/java/com/storestock_test/service/StockService.java` |
| 配置 / 端口 | `src/main/resources/application.yml` |

## 约束

- MUST: 改代码前已读本文件
- MUST NOT: 写死个人盘符路径；不要引入 Docker 作为运行前置
- PREFER: 保持 `/api/stocks` 契约字段名稳定
- VERIFY: `curl http://127.0.0.1:8082/api/health`


