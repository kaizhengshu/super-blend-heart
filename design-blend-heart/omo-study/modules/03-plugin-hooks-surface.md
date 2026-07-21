# 03 — 宿主 Hook 面：chat / tool / event / config

## 1. 这块解决什么问题

把「hooks 桶里的一堆可选对象」接到 OpenCode 真正的生命周期回调上：谁先谁后、如何安全派发、如何改写 tool args / 拦截等待。

## 2. 关键设计

两层：

1. **Adapter handlers**（`plugin/*.ts`）— 认识 OpenCode 事件形状，编排调用顺序  
2. **Feature hooks**（`hooks/*`）— 可开关、可 dispose 的业务单元  

```
OpenCode event
    → plugin-interface 字段
        → create*Handler（固定管线）
            → hooks.xxx?.["event.name"]?.(…)
```

关键管线示例：

- **chat.message**：modelFallback → recordSessionModel → stopContinuation → backgroundNotification → runtimeFallback → keywordDetector（ultrawork）→ thinkMode → … → autoSlashCommand → agent 约束 injectors  
- **tool.execute.before**：mcp_ 前缀剥离 → bash 空字节清理 → 禁止「有后台任务时纯 sleep」→ 一串 guards/injectors（writeExisting、rules、AGENTS.md…）  
- **event**：idle 去重 → team handlers → model/runtime fallback → session lifecycle → 安全 `dispatchToHooks`

## 3. 关键实现

### 入口组合

`plugin-interface.ts` 将 handlers 填进返回的 Hooks 对象（见模块 01）。

### chat-message（`plugin/chat-message.ts`）

- `runChatMessageHooks`：**显式有序列表**，不是「遍历所有 hooks」。  
- 旁路：`handleGoalMessage`、start-work、ultrawork model override、slash 检测。  
- `firstMessageVariantGate`：首条消息 variant 覆盖策略。

### tool-execute-before（`plugin/tool-execute-before.ts`）

- 兼容模型乱 emit 的 `mcp_*` 工具名。  
- **Background wait 反模式拦截**：有 active child / pending parent wake 时，纯 `sleep N` 的 bash 直接 throw，逼模型等 system-reminder。  
- 后续链式调用各 guard/injector hook。

### event（`plugin/event.ts`）

- `createEventHookRunner` + `createEventHookDispatcher`：安全运行、聚合 hooks。  
- idle 事件 500ms 去重，避免续跑钩子抖动。  
- 集成 team idle wake、tmux onEvent、session create/delete、OpenClaw dispatch。

### hooks 工厂再拆（`plugin/hooks/`）

`create-core-hooks` 内部还可再分 session / tool-guard / transform 等子工厂 — 规模控制手段。

## 4. 与 OpenCode 的融合点

| 宿主 API | OmO 用途 |
|----------|----------|
| `chat.message` | 关键词模式、agent 约束、continuation 守卫 |
| `tool.execute.before/after` | 参数改写、规则注入、写保护、后台协调 |
| `event` | session idle → 续跑 / team wake / fallback |
| `config` | 动态改写宿主配置（agents 等） |
| `experimental.chat.*.transform` | 系统提示 / 消息变换（ultrawork 文案） |
| `experimental.session.compacting` | 压缩与 autocontinue |

融合哲学：**不 patch OpenCode 源码**；把编排装进官方 hook 槽位，并用「有序 await 链」保证可推理的优先级。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|----|
| Hook 面 | 几乎铺满官方 API | `bh-session-welcome` / `bh-pack-skills` 窄面 |
| 调用顺序 | 手写有序链 | 插件彼此独立 |
| 后台协调 | tool 前拦截 sleep | 无对等机制 |
| 事件续跑 | idle → continuation | Pack 流程靠人/命令推进 |

**可学**：handlers 层「有序编排」比「每个 feature 自己挂 hook」更可控。  
**可迁**：pack 挂载保持独立插件；「会话编排」可另做一薄 handler 链。

## 6. 优质提取

1. **Handler 层有序 await 链**（`runChatMessageHooks`、tool-before 链）。  
2. **Idle 去重窗口** — 防续跑风暴。  
3. **Background wait 协议** — system-reminder + 禁 sleep 空转。  
4. **safe event runner** — 单 hook 失败不拖垮总线。

## 7. 风险 / 不适合直接抄

- 手写顺序难维护；需文档/测试锁序（OmO 有大量 test）。  
- 过深介入 tool.before 可能与公司安全策略冲突 — 注入规则要走 BH AGENTS/SSOT。

## 8. 下一模块带着的问题

hooks 目录 50+ 单元如何分类？哪些是「必须有」vs「可选增强」？continuation 相关具体有哪些？
