# topic-progress（底座桥接 · 非 Pack 真源）

- updated: 2026-08-21 15:50
- summary: TestEchoController 已实现；MockMvc 切片测试 TestEchoControllerTest（5 用例：回显/缺省/空串/空白/ISO 时间格式）mvn test 全部通过（BUILD SUCCESS，Tests run: 5, Failures: 0）。本轮续跑：可选冒烟因前置不可用而跳过——本机 MySQL 3306 端口关闭且无 MySQL 服务可启动（应用启动依赖数据源 mall_goods@127.0.0.1:3306），按账本既定路径结案；接口行为已由切片测试覆盖。另发现 project_map.md 中 mallgoods 路径已过期：`../test-blend-heart/test-project/mallgoods` 相对 blend-heart 解析不存在，实际位于 `D:\super-blend-heart\test-blend-heart\test-project\mallgoods`（含仓根 AGENTS.md），建议修正 map。
- next: 本题可结案，无待办；如需端到端冒烟，待本机 MySQL 就绪后启动 mallgoods(8081) 并 curl /api/echo 验证
- native_hint:
  - ../design-docs/superpowers/specs/2026-08-21-测试接口1-design.md
