# 14 — ultrawork / goal / continuation

## 1. 这块解决什么问题

三条「少人介入」机制如何叠在一起：

1. **Ultrawork 模式** — 关键词触发，注入高强度工作纪律（非自动循环）  
2. **Goal 循环** — 显式目标 + idle 续跑（取代 ralph/ulw-loop 命令）  
3. **Todo/Atlas continuation** — 未完成 todos / boulder 会话强制续跑  

并说明 ralph 已弃用但目录残留。

## 2. 关键设计

```
用户输入含 ultrawork|ulw
  → keyword-detector (chat.message)
  → 注入/标记 ultrawork 模式文案（按 agent/model 变体）
  → system.transform 亦可挂 getUltraworkMessage
  ※ 不等于启动 ralph；edge-trigger 测试明确「不启动 ralph」

/goal 或 default_mode.goal / create_goal 工具
  → goal hook：.omo/goal/{session}.json
  → session.idle → buildContinuationPrompt → dispatchInternalPrompt
  → 完成需 audit；pause/resume/clear

session.idle + 未完成 todos（主会话）
  → todo-continuation-enforcer（倒计时 toast → 注入）
  → stop-continuation-guard 可停
  → atlasHook 管 boulder/子代理会话另一路
```

产品话术：「打 ulw 就干到完」= ultrawork **纪律** + continuation **引擎** + 编排 agent；不是单一 hook。

## 3. 关键实现

### Keyword / Ultrawork

- `hooks/keyword-detector`：检测 `ulw`/`ultrawork`（可在句中）；非 OMO agent 跳过  
- `getUltraworkMessage(agent, model)`：planner / gpt / gemini / glm / default（正文多在 prompts-core）  
- 可配合 variant toast（max precision 等）  
- **不**自动 `startLoop`（与旧 ralph 解耦）

### Goal（继任者）

- Opt-in：`goal.enabled` + hook 名 `goal`  
- 状态：`.omo/goal/{encodeURIComponent(sessionID)}.json`；TUI 镜像 `.omo/ulw-loop/.../goals.json`  
- Idle：`dispatchInternalPrompt`（async gate、防重入 `inFlightContinuations`）  
- Tools：`create_goal` / `update_goal` / `get_goal`；命令 `/goal`  
- 目标正文包在 `<untrusted_objective>`；完成强制 audit  
- `ralph_loop` 配置仅迁移透传；ralph 目录 unwired

### Todo continuation（boulder）

- Idle 闸门：主会话、非 skip agents、无 abort 窗口、有未完成 todo、无活跃后台任务、cooldown/失败上限、无 turn-boundary pause  
- 2s countdown toast → CONTINUATION_PROMPT  
- Turn-boundary：注入后若助手回应却不推进 todo → 停再续；用户打断另计  
- 与 `atlasHook` 分工：主 Sisyphus vs boulder/子会话

### 停止面

- `/stop-continuation` builtin + `stop-continuation-guard`  
- Goal pause/clear；ralph cancel 命令已删

## 4. 与 OpenCode 的融合点

| 事件/API | 用途 |
|----------|------|
| `chat.message` | 关键词检测、goal 命令旁路 |
| `experimental.chat.system.transform` | ultrawork 系统段 |
| `event` session.idle/deleted | goal / todo / atlas 续跑 |
| `client` prompt | `dispatchInternalPrompt` 内部续跑 |
| 落盘 `.omo/` | goal / 旧 ralph 状态 |

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 「干到完」 | ulw + continuation + goal | Pack 流程靠阶段/人工 |
| 模式开关 | 自然语言关键词 | command/skill |
| 停机 | stop-continuation / pause goal | 无系统级续跑 |

**可学**：模式文案（ultrawork）与续跑引擎分离；goal 显式 opt-in；continuation 多重闸门防死循环；用户打断识别。  
**BH**：公司交付要人闸（评审/多系统）— 可对「调研/实现」子阶段做弱续跑，全流程勿默认 ultrawork。

## 6. 优质提取

1. **Ultrawork ≠ loop** — 关键词只加纪律，循环另开  
2. **Goal 取代 Ralph** — 单一目标对象 + idle 续跑 + audit  
3. **Todo enforcer 闸门清单** — cooldown、失败上限、后台任务互斥、turn-boundary  
4. **Atlas vs Todo enforcer 分会话类型**  
5. **Internal prompt async gate** — 续跑不硬撞用户输入队列  

## 7. 风险 / 不适合直接抄

- 续跑可烧配额/扰民；必须易停、默认可关。  
- `.omo` 状态与 BH 产物根分离 — 若借鉴要进 Pack output。  
- 残留 ralph 代码易误导读者 — 以 goal 文档为准。

## 8. 下一模块带着的问题

AGENTS.md / rules-injector 如何把目录级规则注入工具调用前后？与 BH 根 AGENTS 红线如何对标？
