# 设计文档：mallgoods 固定返回 88 测试接口

- 日期：2026-08-24
- 系统：`mallgoods`（D:\super-blend-heart\test-blend-heart\test-project\mallgoods）
- 模式：Superpowers（brainstorming → writing-plans → 执行）
- task_id：测试skill-t20260824-9418

## 目标

在 mallgoods（Spring Boot 3.2.5，端口 8081）新增一个无状态测试接口，固定返回裸数字 `88`。

## 需求确认（brainstorming 结论）

| 项 | 决定 |
|----|------|
| 响应体格式 | 裸数字 `88`（int，HTTP 200，Content-Type application/json） |
| 路径 / 方法 | `GET /api/test/88` |
| 是否依赖 DB / 下游 | 否，完全无状态 |

## 架构

无状态 `@RestController`，不经过 Service / Mapper / 下游客户端。沿用项目现有测试接口模式：

- `TestEchoController`（无依赖 controller）→ 本设计的参照
- 测试用 `@WebMvcTest` + MockMvc 切片测试（参照 `TestEchoControllerTest`）

## 组件与数据流

1. **主代码**：新增 `com.mallgoods.controller.FixedValueController`
   - `@GetMapping("/api/test/88")` 返回 `int 88`（常量）。
   - 无构造依赖，无错误路径（固定值不会失败）。
2. **测试**：新增 `com.mallgoods.controller.FixedValueControllerTest`
   - `@WebMvcTest(FixedValueController.class)` + MockMvc。
   - 用例：`GET /api/test/88` → 状态 200，响应内容为 `88`。

## 为什么不在现有控制器上加

- `TestController`：职责是「goods→stock 链路测试」，依赖 `MallstockClient`，与固定值无关。
- `TestEchoController`：职责是「回显」，与固定值语义不同。
- 独立控制器符合单一职责，且不触碰现有端点，零回归风险。

## 错误处理与边界

- 无入参、无状态、无异常路径；不需要 `GlobalExceptionHandler` 介入。

## 测试与验证

- `mvn test`（在 mallgoods 目录）通过新增切片测试。
- 不依赖 MySQL 与 mallstock，单测可独立运行。

## 范围外（YAGNI）

- 不做参数化（如 `/api/test/{code}`）。
- 不接 Service 层、不写库、不加配置项。
