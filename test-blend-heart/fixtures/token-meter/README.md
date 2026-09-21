# Token Meter 全场景夹具

本夹具用于验证 Token 观测不依赖真实 provider：

- prompt 任务：只有底座和任务输入；
- Pack workflow：包含底座、Pack、任务三类输入；
- supervisor 负责任务：记录 retry / failure / waste 归因；
- OpenCode measured 事件：验证真实宿主 token 与估算 token 分离；
- 白天窗口：超过 40M 只产生中文提醒，不阻断；
- 夜间窗口：不限量但继续统计；
- 幂等重放：同一 `idempotencyKey` 不重复计数；
- 任务 ID 聚合：每个任务可查看总量、底座、Pack、任务、模块、模型和 measured/estimated。

正式验收入口：

```powershell
node blend-heart/verification/scripts/test-token-meter-e2e.mjs
```
