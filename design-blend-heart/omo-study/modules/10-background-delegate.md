# 10 — 后台 agent 与委托

## 1. 这块解决什么问题

把「并行子代理」做成可靠运行时：创建子会话 → 限流排队 → 轮询完成 → **唤醒父会话**取结果；并与 `task`/`call_omo_agent`、禁 sleep 协议、continuation 协作。这是 OmO 编排吞吐的引擎。

## 2. 关键设计

```
delegate-task / call_omo_agent (run_in_background=true)
        ↓
BackgroundManager.launch(LaunchInput)
        ↓ reserve spawn depth / descendant caps
        ↓ pending → ConcurrencyManager 队列 (per provider/model, default 5)
        ↓ spawner: create session → prompt → poll
        ↓ idle事件 ∧ 消息稳定(约10s) → completed
        ↓ ParentWakeNotifier → 父会话 system-reminder
        ↓ 父调 background_output(task_id) 取结果
```

关键不变量（与模块 03 呼应）：

- 有 active children **或** pending parent wake 时，父会话禁止用纯 `sleep` 空等  
- `hasPendingParentWake` 在 teardown 窗口仍为 true（防「缝隙」里父同步继续）

## 3. 关键实现

### BackgroundManager（`features/background-agent/manager.ts`）

- 状态：`BackgroundTask`（pending/running/completed/error/cancelled/interrupt）  
- 索引：`tasks`、`tasksByParentSession`、pending 批通知、completed archive  
- **`launch`**：校验 agent → `reserveSubagentSpawn` → 建 `bg_*` task → 入并发队列  
- **`hasActiveChildTasks` / `hasPendingParentWake`**：给 tool-before 与 marker 用  
- 子组件：poller、parent-wake-notifier、fallback-retry、loop-detector、process-cleanup、task-history…

### 生命周期细节（`AGENTS.md`）

| 阶段 | 机制 |
|------|------|
| 并发 | key=`provider/model`，FIFO，默认 5 |
| 完成判定 | session.idle **且** 消息数稳定 ≥10s |
| 通知 | result-handler → 注入父会话；父再用 `background_output` |
| 深度 | `maxDepth` 默认 3（`subagent-spawn-limits`）；防 session parent 环 |
| 清理 | process-cleanup；`OMO_DISABLE_PROCESS_CLEANUP=1` 可关 |

### Spawner

`spawner.ts` + `spawner/*`：建 OpenCode session、拼 launch prompt/system、tmux 回调、concurrency key。

### 对外工具（`tools/index.ts`）

- `background_output` / `background_cancel`  
- 委托入口仍是 `createDelegateTask` / `createCallOmoAgent`（内部调 manager）

### delegate-core（薄）

`packages/delegate-core`：错误模式→fixHint（缺 `run_in_background`/`load_skills`、category 互斥等）、model-selection、retry-guidance — **无会话 IO**，供适配层复用。

## 4. 与 OpenCode 的融合点

| API | 用途 |
|-----|------|
| `client.session.create/get/prompt/...` | 子会话生命周期 |
| session 事件 idle | 完成信号之一 |
| 父会话消息注入 | parent wake / system-reminder |
| Plugin dispose | 停 manager、清进程 |

不 fork OpenCode：把多 agent 并行做成 **插件持有的会话编排器**。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 并行 | BackgroundManager 一等公民 | 基本串行 Pack 流程 |
| 完成协议 | reminder + background_output | 无 |
| 限流/深度 | per-model 槽位 + maxDepth | 无 |
| 失败隔离 | 子失败不必然拖死父（有测试） | N/A |

**可学（渐进）**：先定义「异步子任务完成通知协议」；再考虑限流与深度；勿一上来搬整个 manager。  
**BH 场景**：跨系统调研可并行 explore 类子任务，结果汇总进 topic。

## 6. 优质提取

1. **完成双信号（idle ∧ stability）** — 防早完成。  
2. **Parent wake + 禁 sleep** — 明确异步契约。  
3. **Concurrency per model key** — 控成本与限流。  
4. **Spawn depth / descendant caps** — 防委托树爆炸。  
5. **delegate-core 纯错误模式库** — 工具参数错误可机器引导修复。

## 7. 风险 / 不适合直接抄

- `manager.ts` 体量极大（数千行）+ 海量竞态测试 — 维护门槛高。  
- 多会话烧 token/配额；公司环境需预算与审计。  
- wake 注入可能与用户输入竞态（OmO 用大量 requeue/window 逻辑）。

## 8. 下一模块带着的问题

Team Mode 如何在多成员会话、mailbox、tmux layout 上扩展 Background/委托模型？
