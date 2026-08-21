# 测试matt — 实施计划（PLAN）

> 状态：**待确认**（未动手，等批准）
> 系统：mallgoods（仅；mallstock 本次不动）
> 需求：写一个最简单的测试接口

---

## 1. 背景与目标

用户需求为"写一个最简单的测试接口"。经第一轮对齐（grill）后锁定：

- **位置**：mallgoods（Spring Boot 3.2.5 / Java 17 / MyBatis，端口 8081）
- **接口**：`GET /api/ping` → 固定返回字符串 `pong`
- **最简边界**：纯内存、无参数、不碰数据库、不碰下游 mallstock 调用
- **验证方式**：一个 `@WebMvcTest` + MockMvc 单测（HTTP seam 断言 200 + body `pong`）

## 2. 现状事实（已侦察，不再问）

| 项 | 事实 |
|----|------|
| mallgoods 已有探针 | `/api/health`、`/api/echo`、`/api/test`、`/api/link-test`（均不应改动） |
| 已有测试写法 | `TestEchoControllerTest`：`@WebMvcTest(XxxController.class)` + MockMvc，纯行为断言 |
| 本机构建 | Maven `tools/apache-maven-3.9.6`；JDK `C:/Users/11798/.jdks/openjdk-24`（编译 release=17 可跑通） |
| 运行验证障碍 | 本机无 MySQL（3306 无监听、安装目录缺失），而 mallgoods `spring.sql.init.mode: always` 硬依赖 MySQL → **无法本机起服务 curl 验证**；HTTP 行为以 MockMvc 为准 |
| 领域术语 | `ping`/`pong` 为测试探针，不新增领域术语 → 不写 CONTEXT.md / ADR |

## 3. 方案（TDD 红-绿-重构）

**seam（测试边界）**：HTTP 层 —— `GET /api/ping` 返回 200 + body `pong`，经 MockMvc 观察，不 mock 内部协作件（接口无依赖）。

| 步骤 | 动作 | 验证 |
|------|------|------|
| 1 红 | 新增 `src/test/java/.../controller/PingControllerTest.java`，断言 200 + content `pong` | 运行单测 → **编译失败**（PingController 不存在） |
| 2 绿 | 新增 `src/main/java/.../controller/PingController.java`（一个 `@GetMapping("/api/ping")` 方法，返回 `pong`） | 单测通过 |
| 3 全量 | `mvn test` | 6 个测试全绿（新增 1 + 既有 5） |
| 4 重构 | 一行实现，无重构空间，跳过 | — |

## 4. 产出物

- `mallgoods/src/main/java/com/mallgoods/controller/PingController.java`（+~17 行）
- `mallgoods/src/test/java/com/mallgoods/controller/PingControllerTest.java`（+~30 行）

## 5. 验收标准

1. `mvn test` 全绿：`Tests run: 6, Failures: 0, Errors: 0`，BUILD SUCCESS
2. 既有接口与测试（`/api/echo` 等 5 个用例）不受影响
3. 接口语义：`GET /api/ping` → 200 + `pong`；无参数、无 DB、无外部调用
4. 不动 mallstock；不动既有 controller/配置

## 6. 风险与说明

- **运行验证受限**：本机无 MySQL，无法 `mvn spring-boot:run` + curl。若用户有 MySQL 环境，复核命令：`curl http://127.0.0.1:8081/api/ping` 期望 `pong`。
- 如需消除该限制，可另立项配置 H2 或启动假数据库——**本次不做**（超出"最简"范围）。

## 7. 明确不做（out of scope）

- mallstock 侧任何改动
- 把 `/api/ping` 接入跨仓链路（/api/test 已承担该职责）
- 换用 H2 / 内存库以支持本机起服
- 任何额外参数、返回值扩展、日志、指标
