# 09 — Task / Todo / SlashCommand

## 1. 这块解决什么问题

三套「推进工作」表面如何并存并接到编排：

1. **委托执行**：`task`（delegate-task）+ `call_omo_agent` + background_*  
2. **进度账本**：可选 **Task System**（`task_create/get/list/update`）并 **同步到宿主 todos**  
3. **用户/斜杠命令**：多源 command 发现 + builtin（`/start-work`、`/goal`、`/stop-continuation`…）

## 2. 关键设计

```
createToolRegistry
  ├ createCoreTools
  │    task (delegate) · call_omo_agent · skill · background_* · goal_* …
  ├ createTaskToolsRecord   ← 仅 taskSystemEnabled
  │    task_create/get/list/update  (+ todo-sync)
  ├ team_* / monitor / hashline / interactive_bash …
  └ filterDisabledTools + optional max_tools trim

Slash / Commands（非全是 registry tool）
  discover: .opencode/command · Claude · plugin · builtin templates
  → skill 工具可当 command 执行；host command.execute.before；auto-slash hook
```

命名易混：

| 名 | 实际 |
|----|------|
| `task` 工具 | **委托子代理**（category / subagent_type） |
| `task_*` 工具 | **任务对象 CRUD**（Claude-tasks 存储） |
| 宿主 `todowrite` | 旧进度轨；continuation 仍可挂 |

## 3. 关键实现

### Tool registry（`plugin/tool-registry*.ts`）

- Core：`createDelegateTask`（吃 categories/skills/backgroundManager）、`createCallOmoAgent`、skill、background tools、goal tools…  
- Gated：`taskSystemEnabled` → 四件套 `task_*`；`hashline_edit` → 替换/增强 edit；monitor；team_mode → `team_*`  
- 收尾：`normalizeToolArgSchemas`、`disabled_tools`、`experimental.max_tools` 裁剪（保留关键名如 `call_omo_agent`）

### Task System（`tools/task/*`）

- 落盘：`features/claude-tasks/storage`（原子写、锁、`T-{uuid}`）  
- `task_create` 强调 **blockedBy/blocks** 以利并行  
- `todo-sync.ts`：Task status ↔ TodoInfo，经 client 写回宿主 todos（双轨可视）

### Delegate `task`（core）

- 解析 category → Junior；或 `subagent_type` → oracle/explore…  
- `load_skills`、background/sync、tmux onSessionCreated、model fallback  
- 与 Atlas/Sisyphus prompt、continuation hooks 闭环

### Slash / Builtin commands

- `slashcommand/command-discovery.ts`：扫 command 目录（可嵌套名 `a/b`）、合入 `loadBuiltinCommands`  
- Builtin 要点（`features/builtin-commands/commands.ts`）：  
  - **`start-work`**：agent 绑 Atlas（无 atlas 则 Sisyphus）；模板搜 `.omo/plans/`、维护 `boulder.json`、可选 worktree  
  - **`goal` / `stop-continuation` / `refactor` / `handoff` / `hyperplan` / `remove-ai-slops`**  
  - team_mode 时部分模板追加 addendum  
- skill 工具可 `name=command` + `user_message` 执行命令正文

## 4. 与 OpenCode 的融合点

| 表面 | 融合 |
|------|------|
| Tools | 插件 `tool` 字段注册进会话 |
| Todos | SDK client 写宿主 todo 列表（continuation 可读） |
| Commands | markdown 命令目录 + builtin 模板；`command.execute.before` 挂钩 |
| Agent 切换 | command frontmatter `agent:`（如 start-work→atlas） |
| 裁剪 | disabled_tools / max_tools 防 tool schema 爆炸 |

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 进度 | Task System ⊕ todos ⊕ boulder.json | topic/设计文档 + 人工 |
| 命令 | 丰富 builtin + 多源发现 | Pack commands / skills 为主 |
| 委托 | `task` + call_omo_agent 一等公民 | 偶发 task/skill |
| 开干协议 | `/start-work` + 计划文件 | Pack 流程入口 |

**可学**：命令模板绑定 agent；计划文件 + boulder 状态机；Task↔Todo 同步；registry 分层（core/gated/team）。  
**BH 映射**：dev-orch 可加「start-topic-work」类 command，绑定 conductor agent，状态写入 Pack `output`。

## 6. 优质提取

1. **`task`（委托）与 `task_*`（账本）分离命名** — 文档必须讲清。  
2. **Task↔Todo sync** — UI 进度与结构化依赖并存。  
3. **`/start-work` 模板即产品协议**（plans + boulder + worktree）。  
4. **Tool registry 分层 + max_tools** — 控 schema 体积。  
5. **Builtin command `agent:` 字段** — 斜杠即切角色。

## 7. 风险 / 不适合直接抄

- 双轨进度（task/todo/boulder）认知负担高；BH 宜选一条 SSOT。  
- delegate-task 实现面巨大，迁移成本高。  
- 命令与 skill 双入口易重复触发（靠 auto-slash processed store）。

## 8. 下一模块带着的问题

BackgroundManager 如何管理子会话生命周期、parent wake、与 tool-before 禁 sleep 协议配合？
