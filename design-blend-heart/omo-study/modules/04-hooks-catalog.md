# 04 — Lifecycle hooks 分类与模式

## 1. 这块解决什么问题

把 50+ 可开关 hook 收成一张「能力地图」：按桶分类、开关契约、创建容错模式；标出对 BH 最有价值的子集。

## 2. 关键设计

### 开关契约

- Schema：`config/schema/hooks.ts` → `HookNameSchema`（约 **56** 个枚举名）
- 配置：`disabled_hooks: string[]` → 装配时 `isHookEnabled = !disabled.has(name)`
- 创建：`safeCreateHook`（`experimental.safe_hook_creation`，默认开）— factory throw → log + `null`，不拖垮插件

### 装配分层（再拆）

```
createHooks
  ├ createCoreHooks
  │    ├ createSessionHooks
  │    ├ createToolGuardHooks
  │    └ createTransformHooks
  ├ createContinuationHooks   ← 「干完再停」核心
  └ createSkillHooks
```

Team 相关部分 hook **不进** HookNameSchema 全量（如 mailbox/status injector），由 team_mode 配置门闩直接接线（见 `config/AGENTS.md`）。

## 3. 关键实现（分类目录）

按对编排的影响分级（抽样，非逐文件）：

### A. Continuation / 自治（高价值）

| HookName | 作用摘要 |
|----------|----------|
| `todo-continuation-enforcer` | todo 未完则续跑 |
| `stop-continuation-guard` | 用户/策略停止续跑 |
| `background-notification` | 后台任务完成提醒 |
| `unstable-agent-babysitter` | 不稳 agent 看护 |
| `atlas` | Atlas 执行管线挂钩 |
| `goal`（配置侧；ralph 已弃用迁移） | 目标循环 |
| `compaction-context-injector` / `compaction-todo-preserver` | 压缩后上下文/todo 保全 |
| `anthropic-context-window-limit-recovery` / `preemptive-compaction` | 窗口极限恢复 |

### B. 路由 / 模式检测（中高）

| HookName | 作用 |
|----------|------|
| `keyword-detector` | ultrawork 等关键词 |
| `auto-slash-command` | 自动 slash |
| `start-work` | 启动 Atlas 工作 |
| `think-mode` | 思考模式 |
| `model-fallback` / `runtime-fallback` | 模型/运行时降级 |
| `no-sisyphus-gpt` / `no-hephaestus-non-gpt` | agent↔模型约束 |
| `category-skill-reminder` | 类别/技能提醒 |

### C. 注入 / 规则（中）

| HookName | 作用 |
|----------|------|
| `directory-agents-injector` / `directory-readme-injector` | 目录级 AGENTS/README |
| `rules-injector` | 规则注入 |
| `hephaestus-agents-md-injector` | Hephaestus 专用 |
| `monitor-status-injector` | monitor 状态 |

### D. Tool guards / 质量（中）

| HookName | 作用 |
|----------|------|
| `write-existing-file-guard` / `notepad-write-guard` / `bash-file-read-guard` | 写读守卫 |
| `comment-checker` | 注释检查 |
| `tool-pair-validator` / `edit-error-recovery` / `json-error-recovery` | 工具配对与错误恢复 |
| `webfetch-redirect-guard` / `hashline-read-enhancer` / `read-image-resizer` | 工具增强 |
| `prometheus-md-only` / `plan-format-validator` | 计划格式约束 |
| `tasks-todowrite-disabler` / `todo-description-override` | todo 系统协同 |

### E. 运维 / UX（低–中）

`auto-update-checker`、`startup-toast`、`legacy-plugin-toast`、`session-notification`、`codegraph-bootstrap`、`ast-grep-sg-provision`、`non-interactive-env`、`interactive-bash-session`、`fsync-skip-warning`、`empty-task-response-detector`、`delegate-task-retry`、`task-resume-info`、`sisyphus-junior-notepad`、`claude-code-hooks`、`team-tool-gating`、`tool-output-truncator`、`question-label-truncator`、`agent-usage-reminder` …

磁盘上还有 schema 未枚举完的目录名（如 `ralph-loop`、`team-mailbox-injector`）— 以 **接线代码 + HookNameSchema** 为准，目录名会滞后。

## 4. 与 OpenCode 的融合点

- Hook **不是** OpenCode 原生扩展点名，而是 OmO 内部能力 ID；真正挂宿主的是 `chat.*` / `tool.*` / `event` 等（模块 03）。
- 一个 OmO hook 对象可实现多个宿主回调（如同时有 `chat.message` + `tool.execute.before`）。
- `disabled_hooks` 让用户按名裁剪，无需改代码 — 与 BH `permission.skill` 白名单思路对偶（一个禁 hook，一个允 skill）。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|----|
| 能力粒度 | 56 命名 hook + disabled 列表 | 少量插件 + skill permission |
| 自治 | continuation 桶一等公民 | 弱（靠 Pack/人工） |
| 容错 | safeCreateHook | 插件级 try/catch 不统一 |
| 目录注入 | AGENTS/README/rules hooks | 根 AGENTS.md + Pack |

**BH 优先该学的子集**：continuation 三件套（enforcer / stop-guard / background-notification）+ rules/AGENTS 注入模式 + safeCreate。  
**不必抄**：toast/update/claude-code 兼容丛林。

## 6. 优质提取

1. **命名空间化 hook 目录 + Schema 枚举** — 可禁用、可文档化。  
2. **safeCreateHook** — 单点失败 → null。  
3. **Continuation 独立桶** — 产品差异化所在。  
4. **Schema 与接线不完全同一集合** — 高级门闩（team）可走配置而非枚举；要文档说清。

## 7. 风险 / 不适合直接抄

- Hook 数量爆炸 → 认知与测试成本；BH 应保持「十个以内关键 hook」。  
- `disabled_hooks` 用 string[] 而非严格 enum 校验时可能静默拼错（需 doctor）。

## 8. 下一模块带着的问题

Sisyphus 作为主编排：prompt/agent 定义如何生成？如何委托 category agent？与 hooks 如何协作？
