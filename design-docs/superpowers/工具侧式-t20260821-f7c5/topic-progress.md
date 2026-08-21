# topic-progress（底座桥接 · 非 Pack 真源）

- updated: 2026-08-21 15:55
- summary: goods→stock 链路测试接口全部完成——spec 已提交、plans 已落盘、LinkTestController.java 已实现（Task 1 评审通过 + 最终评审 APPROVE）、用户本机验证通过（编译 + curl 双场景）。
- next: 无（本次题已闭环）
- 产物: specs/2026-08-21-goods-stock-link-test-design.md · plans/2026-08-21-goods-stock-link-test.md · mallgoods/.../controller/LinkTestController.java
- 验证结果: 用户环境 mvn compile 通过；/api/link-test 正常链路与静默失败场景均符合预期；/api/test、/api/stocks/test 回归不变
