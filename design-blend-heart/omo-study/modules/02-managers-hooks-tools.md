# 02 — 运行时装配：managers / hooks / tools

## 1. 这块解决什么问题

把「插件已加载」变成可运行的三件套：**有状态 managers**、**可注册 tools**、**可组合 hooks**，并规定依赖方向与销毁。

## 2. 关键设计

```
createManagers  →  长生命周期状态（后台 agent、MCP、tmux、monitor、configHandler…）
       ↓
createTools     →  skill 上下文 + category + tool registry → filteredTools
       ↓              ↘ mergedSkills / availableSkills
createHooks     →  core ∪ continuation ∪ skill hooks
       ↓
createPluginInterface → 绑到 OpenCode Hooks API
```

硬约束：

- tools 依赖 managers（background / tmux / skillMcp…）
- hooks 依赖 managers **和** tools 产出的 skills
- `disabled_hooks` → `isHookEnabled` 在 createHooks 前算好
- disposable hooks 经 `disposeHooks` 统一清理



## 3. 关键实现



### Managers（`create-managers.ts`）

产出 `Managers`：


| 字段                                | 角色                                    |
| --------------------------------- | ------------------------------------- |
| `tmuxSessionManager`              | 子 agent tmux；跳过 team-mode 已登记 session |
| `backgroundManager`               | 后台并行 agent                            |
| `skillMcpManager`                 | skill 侧 MCP                           |
| `configHandler`                   | OpenCode `config` hook                |
| `modelFallbackControllerAccessor` | 模型降级控制                                |
| `tuiStateMirror?`                 | TUI sidebar 镜像                        |
| `monitorManager?`                 | 可选 monitor                            |


细节：仅当 `tmuxConfig.enabled && ctx.serverUrl` 才标记 in-process server（防假阳性导致 attach 失败，#3894）。

### Tools（`create-tools.ts`）

薄编排：

1. `createSkillContext` → merged/available skills、browser provider、disabled set
2. `createAvailableCategories(pluginConfig)`
3. `createToolRegistry(...)` → `filteredTools` + `taskSystemEnabled`



### Hooks（`create-hooks.ts`）

三分桶再 merge：

- `createCoreHooks` — 主体行为/守卫/注入  
- `createContinuationHooks` — 续跑、todo 强制等  
- `createSkillHooks` — skill 相关提醒/注入

`disposeCreatedHooks` 清理：claudeCodeHooks、commentChecker、runtimeFallback、todoContinuationEnforcer、autoSlashCommand、anthropicContextWindowLimitRecovery。

## 4. 与 OpenCode 的融合点

- Managers 多持有 `ctx.client`（SDK）驱动会话/子会话。
- Tools 成为 Hooks 上的 `tool` 字段，供模型调用。
- Hooks 对象字段对应宿主生命周期事件；三分桶降低单文件复杂度，但仍是一次返回大对象。
- Config 不是静态文件只读：通过 `configHandler` 在宿主配置管线中改写。



## 5. 对标 blend-heart


|          | OmO                       | BH                                    |
| -------- | ------------------------- | ------------------------------------- |
| 状态核      | BackgroundManager 等一等公民   | 多为无状态 lib + 少量插件                      |
| Skills   | 进 tool registry + 喂 hooks | `bh-pack-skills` 挂 paths / permission |
| Hooks 规模 | 三工厂 × 数十 hook             | 欢迎页 + pack 挂载为主                       |
| 续跑       | continuation 桶一等公民        | 流程靠 Pack/命令，弱系统级 continuation         |


**可学**：显式三阶段装配；continuation 与 core 分离；managers 统一 dispose。  
**差距**：BH 若要「少人介入交付」，缺的是 managers+continuation，不只是更多 markdown。

## 6. 优质提取

1. **三阶段 DAG** — managers→tools→hooks（锚点：三文件 + create-plugin-module）。
2. **Hooks 三分桶** — core / continuation / skill（`plugin/hooks/create-*-hooks`）。
3. **Tools 同时产出 skills 元数据 — 供 agent prompt / skill hooks 共用。**
4. **serverUrl 门闩 — 环境能力探测后再启 tmux 集成。**



## 7. 风险 / 不适合直接抄

- BackgroundManager 复杂度与资源占用高；公司环境需权限与审计。  
- safeHookEnabled 包一层失败隔离（后续模块细读）——抄时保留「单 hook 崩不拖垮插件」。



## 8. 下一模块带着的问题

`plugin/` 下 chat/tool/event handler 如何把 hooks 桶里的函数接到具体 OpenCode 事件？消息变换与 system.transform 何时触发 ultrawork？