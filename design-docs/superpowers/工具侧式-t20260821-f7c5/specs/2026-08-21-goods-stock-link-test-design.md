# 设计文档：goods→stock 链路测试接口（新增）

- task_id：工具侧式-t20260821-f7c5
- 日期：2026-08-21
- 涉及系统：mallgoods（改）、mallstock（不改）
- 目标：在 mallgoods 新增一个独立风格的 goods→stock 链路测试接口，与现有 `/api/test` 并存。

## 背景与现状

mallgoods 与 mallstock 为跨系统依赖（mallgoods → mallstock，库存读写）。

**已存在**的实现：

- mallstock `GET /api/stocks/test` → 固定返回 `"bmad"`（`StockController.stockTest()`）
- mallgoods `MallstockClient.getTestMessageBestEffort()` → best-effort 调用上述端点（失败静默返回 null）
- mallgoods `GET /api/test`（`TestController.test()`）→ 调 client 后固定返回 `"bmad"`

本次**新增**一个换风格的测试接口，与现有接口并存，不修改现有行为。

## 设计

### 组件

- 新增文件：`mallgoods/src/main/java/com/mallgoods/controller/LinkTestController.java`
- 注解 `@RestController`；通过构造器注入现有 `MallstockClient`（与 `TestController` 相同模式）
- 端点：`GET /api/link-test`
- 返回：固定字符串 `"goods-stock-link-ok"`（HTTP 200，`text/plain` 由 Spring 默认处理）

### 数据流

```
GET /api/link-test
  → LinkTestController.test()
    → MallstockClient.getTestMessageBestEffort()   [已存在，复用]
      → HTTP GET http://127.0.0.1:8082/api/stocks/test → "bmad"（返回值丢弃，仅触发调用与日志）
  → 返回 "goods-stock-link-ok"
```

### 错误处理

- `MallstockClient.getTestMessageBestEffort()` 内部已捕获 `RestClientException` 并打 warn 日志（best-effort）。
- 链路断裂时 controller 仍固定返回 `"goods-stock-link-ok"`——静默失败，与现有 `/api/test` 行为一致。

### 不做的事（YAGNI）

- 不新增 MallstockClient 方法（复用现有）。
- 不改 mallstock 任何代码。
- 不引入单测框架 / 额外依赖。
- 不增加参数化能力。

## 验证

1. **正常链路**：两仓启动（mallstock:8082 先起，mallgoods:8081）后
   `curl http://127.0.0.1:8081/api/link-test` → 期望 `goods-stock-link-ok`
2. **静默失败**：停掉 mallstock 再 curl，仍返回 `goods-stock-link-ok`；mallgoods 日志出现 warn（mallstock GET test failed）。
3. **回归**：现有 `GET /api/test` 仍返回 `"bmad"`，`GET /api/stocks/test` 仍返回 `"bmad"`。

## 验收标准

- [ ] `GET /api/link-test` 返回 `goods-stock-link-ok`
- [ ] 调用期间确实发起对 mallstock `/api/stocks/test` 的 HTTP 请求（日志/端点可观测）
- [ ] mallstock 不可用时接口仍返回固定串，不抛 5xx
- [ ] 现有 `/api/test`、`/api/stocks/test` 行为不变
