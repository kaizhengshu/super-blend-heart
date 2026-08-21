# goods→stock 链路测试接口 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 mallgoods 新增 `GET /api/link-test`，调用 mallstock 测试端点后固定返回 `goods-stock-link-ok`，与现有 `/api/test` 并存。

**Architecture:** mallgoods controller 层新增一个 `@RestController`（`LinkTestController`），构造器注入现有 `MallstockClient`，复用其 `getTestMessageBestEffort()` 方法发起对 mallstock `GET /api/stocks/test` 的 HTTP 调用；返回值固定为字符串 `"goods-stock-link-ok"`。mallstock 零改动。

**Tech Stack:** Java 17 / Spring Boot 3.2.5 / Maven；HTTP 客户端为 Spring `RestClient`（已配置于 `RestClientConfig`）。

## Global Constraints

- 涉及系统：仅改 **mallgoods**；mallstock 不改任何代码。
- 端口固定：mallgoods=8081，mallstock=8082（见各自 `application.yml`）。
- mallstock base-url：`http://127.0.0.1:8082`（mallgoods `application.yml` `app.mallstock.base-url`，本计划不修改）。
- 复用现有 `MallstockClient.getTestMessageBestEffort()`（已存在，best-effort，内部捕获 `RestClientException` 打 warn，失败返回 null）——**不新增 client 方法**。
- 验证方式：按已认可规格，采用**人工 curl 双场景**验证，不新增单测文件、不新增依赖。
- 业务仓 mallgoods **未纳入 git**（无 `.git`），本计划以「文件落地 + 编译通过 + curl 验证」为完成标准，无 git commit 步骤。
- 禁止写死个人盘符路径；禁止引入 Docker 作为运行前置（仓根 AGENTS.md 约束）。
- 保持 `/api/products`、`/api/stocks` 既有契约不变。

---

## Task 1: 新增 LinkTestController（`GET /api/link-test`）

**Files:**
- Create: `D:\super-blend-heart\test-blend-heart\test-project\mallgoods\src\main\java\com\mallgoods\controller\LinkTestController.java`

**Interfaces:**
- Consumes: `com.mallgoods.client.MallstockClient#getTestMessageBestEffort()` → `String`（可能为 null，本接口忽略返回值）
- Produces: `GET /api/link-test` → HTTP 200 `text/plain` 固定内容 `goods-stock-link-ok`

- [ ] **Step 1: 创建 LinkTestController.java**

新建文件（参考同包 `TestController.java` 的既有模式，注入 `MallstockClient`）：

```java
package com.mallgoods.controller;

import com.mallgoods.client.MallstockClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 链路测试接口（换风格版）：goods 调 stock 的连通性验证。
 * 复用 MallstockClient.getTestMessageBestEffort() 触发对 mallstock 的调用，
 * 返回值仅用于触发调用与日志；对外固定返回 "goods-stock-link-ok"。
 * 与 TestController 的 /api/test 并存。
 */
@RestController
public class LinkTestController {

    private final MallstockClient mallstockClient;

    public LinkTestController(MallstockClient mallstockClient) {
        this.mallstockClient = mallstockClient;
    }

    @GetMapping("/api/link-test")
    public String linkTest() {
        mallstockClient.getTestMessageBestEffort();
        return "goods-stock-link-ok";
    }
}
```

- [ ] **Step 2: 编译验证**

Run（在 `mallgoods` 目录）:
`mvn -q compile`
Expected: `BUILD SUCCESS`（无编译错误；若本地 Maven 仓库缺依赖会自动下载）

- [ ] **Step 3: 启动两服务并验证正常链路**

Run（先后台启动 mallstock，再启动 mallgoods；需本机 MySQL，库 `mall_stock`、`mall_goods`，用户 `mall/mall`）：

```bash
# 终端 A：mallstock
cd D:\super-blend-heart\test-blend-heart\test-project\mallstock
mvn spring-boot:run
```

```bash
# 终端 B：mallgoods
cd D:\super-blend-heart\test-blend-heart\test-project\mallgoods
mvn spring-boot:run
```

等待两仓 `Started ...Application` 日志后验证：

Run: `curl http://127.0.0.1:8081/api/link-test`
Expected: 输出 `goods-stock-link-ok`（HTTP 200）

同时确认 mallstock 侧确实收到调用（其控制台出现 `GET /api/stocks/test` 的访问日志）。

- [ ] **Step 4: 验证静默失败**

Run（停掉 mallstock 服务后）:
`curl http://127.0.0.1:8081/api/link-test`
Expected: 仍输出 `goods-stock-link-ok`（HTTP 200，不抛 5xx）；mallgoods 控制台出现 warn 日志 `mallstock GET test failed: ...`

- [ ] **Step 5: 回归既有测试接口**

Run:
`curl http://127.0.0.1:8081/api/test` → Expected: `bmad`
`curl http://127.0.0.1:8082/api/stocks/test`（mallstock 重新启动后）→ Expected: `bmad`
`curl http://127.0.0.1:8081/api/health` → Expected: `{"status":"ok"}`

- [ ] **Step 6: 收尾**

- 确认 Task 1 创建的文件为 mallgoods 内**唯一**改动。
- 关闭两仓服务。
- （业务仓无 git，无提交步骤；如需留痕，由会话主 Agent 记录到 topic-progress.md。）

---

## Self-Review 结论

- **规格覆盖**：端点、返回串、复用 client、静默失败、回归——均在 Task 1 步骤中覆盖（规格全文仅 1 个文件需求）。
- **占位符扫描**：无 TBD/TODO；所有步骤含完整代码或精确命令与期望输出。
- **类型一致性**：仅引用既有方法 `getTestMessageBestEffort()`（`MallstockClient.java:84` 已确认），无跨任务类型约定。
