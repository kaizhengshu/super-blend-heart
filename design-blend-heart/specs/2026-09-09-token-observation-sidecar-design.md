# Token 观测旁路与 OpenCode 实际用量隔离设计

## 目标

将 token 监测从 OpenCode/跑批主执行链路中隔离出来：实际用量只采信 OpenCode AssistantMessage 的 token 返回；底座注入提示词只作为独立参考值；监测失败、变慢、落盘失败或队列溢出均不得影响正常任务、Pack 装载、模型调用和交付。

## 设计决策

### 1. 两条链路

```text
OpenCode SDK / HTTP
  ├─ 主链路：请求 → 模型响应 → 任务结果（不等待监测）
  └─ 旁路：message.updated / 最终 AssistantMessage
       → 纯函数归一化 → 有界内存队列 → 异步落盘 → 聚合与告警
```

主链路不新增模型调用、不增加 prompt token、不调用公司额度接口，也不等待 token 文件写入。

### 2. 事实口径

- `usage`：OpenCode 最终 `AssistantMessage.tokens`，来源标记为 `host`，作为实际运行 token。
- `scope`：用 `taskId`、`packId`、`nodeId`、`sessionId` 和 `runId` 做归属，不按比例把一次实际 usage 拆成底座/Pack。
- `basePromptReference`：底座组装或注入时记录的 token 估算，只用于优化参考，不计入 `usage.totalTokens`。
- `attribution`：只有显式提供片段账本时才填充 owner；OpenCode 实际 usage 默认标记为 `scope-only`，owner 统计不冒充真实底座/Pack消耗。

### 3. 幂等与最终值

OpenCode 的 `message.updated` 可能对同一消息多次更新。适配器按 `sessionId + messageId` 合并，最终消息覆盖中间消息；最终落盘只保留一次事实记录。不得同时累加 `StepFinishPart.tokens` 与 `AssistantMessage.tokens`。

### 4. 异常隔离

- 观测入口全部 `try/catch`，异常转为健康指标，不向任务抛出。
- 队列有数量和字节上限；溢出时优先保留最终消息，丢弃中间更新并计数。
- 异步 writer 连续失败后熔断，后台定时探测恢复；熔断期间任务继续。
- 监测进程崩溃只允许损失监测数据，不能改变任务结果。
- 不保存 prompt/response 正文，仅保存 token、模型、任务标签、时间、哈希和状态。

## 接口

### Observation

新增可选字段：

```json
{
  "basePromptReference": {
    "inputTokens": 320,
    "outputTokens": 0,
    "totalTokens": 320,
    "source": "prompt-assembly",
    "confidence": 0.8
  },
  "attribution": {
    "mode": "scope-only",
    "source": "opencode-host-total"
  }
}
```

### Queue

```js
const queue = createObservationQueue(root, {
  maxItems: 1000,
  maxBytes: 5 * 1024 * 1024,
  flushIntervalMs: 250,
});

queue.enqueue(observation); // 不等待磁盘
await queue.flush();        // 只供测试/进程收尾，不进入模型请求路径
queue.health();
```

队列接口不得依赖 OpenCode 类型，未来替换为 ACP、直接 SDK 或代理适配器时只替换 L0 adapter。

## API/UI 口径

- `actualTokens`、`byPack`、`byTask`、`byNode` 来自 OpenCode 实际 usage。
- `basePromptReferenceTokens` 单独展示，明确标注“参考，不计入实际消耗”。
- `byOwner.base/pack` 仅在存在显式片段账本时展示；OpenCode host-total 不再按比例填充底座或 Pack。
- 监测健康状态显示队列长度、丢弃数、写入错误、熔断状态和最后成功时间。

## 验收

1. 归一化一个 OpenCode AssistantMessage 不触发额外模型请求。
2. 同一 session/message 的中间更新和最终更新最终只计一次，取最终 token。
3. 队列入队不执行同步文件写入；writer 异常不抛到任务调用方。
4. 队列超限会丢弃并计数，不阻塞任务。
5. OpenCode 实际 usage 与 `basePromptReference` 在统计/API/UI 中分离。
6. 既有同步 `appendObservation` 测试、适配器测试、API 测试和端到端验收继续通过。

