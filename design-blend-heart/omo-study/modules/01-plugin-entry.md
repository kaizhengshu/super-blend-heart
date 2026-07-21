# 01 — OpenCode 插件入口与 Module 形态

## 1. 这块解决什么问题

把「npm 包」变成 OpenCode 可加载的 `PluginModule`：加载配置、装配 managers/tools/hooks、导出宿主 Hooks，并处理冲突与 dispose。

## 2. 关键设计

```
@opencode-ai/plugin
        │
        ▼
packages/omo-opencode/src/index.ts
  default export = createPluginModule()
        │
        ▼
PluginModule { id: "oh-my-openagent", server: Plugin }
        │
        ▼  server(input) → Hooks
  gate(重复插件) → loadConfig → managers → tools → hooks
        → createPluginInterface → (+compaction/dispose)
```

- **可测性**：`createPluginModule(overrides)` 注入全部 deps（DI），测试可替换 `createManagers` 等。
- **失败降级**：重复 OmO 插件 → `return {}`（空 hooks）；skill 冲突只 warn；runtime skill server 失败继续跑。
- **生命周期**：返回的 Hooks 上挂 `dispose`，停掉 runtime skill source + background/MCP managers。

## 3. 关键实现（入口 → 调用链）

### 公开入口

`packages/omo-opencode/src/index.ts`：

- `export default pluginModule`
- `export const omoPlugin = pluginModule.server`
- 导出配置相关 types

### 装配顺序（`testing/create-plugin-module.ts`）

1. `installAgentSortShim` / `initConfigContext("opencode")`
2. legacy 警告 + workspace 目录迁移
3. **duplicate OmO plugin** → 若检出则空返回
4. external skill plugin 冲突检测（warn）
5. `injectServerAuthIntoClient`
6. `loadPluginConfig(directory, input)`
7. telemetry / TUI sidebar self-heal / live server route
8. 可选 runtime security skills HTTP source
9. i18n、agent sort order、OpenClaw、team-mode 目录准备、tmux check
10. `createManagers` → `createTools` → `createHooks` → `createPluginInterface`
11. 合并 `experimental.session.compacting` / `compaction.autocontinue` + `dispose`

### 宿主 Hooks 面（`plugin-interface.ts`）

挂接（非完整列表）：

| Hook | 职责摘要 |
|------|----------|
| `tool` | 工具表 |
| `chat.params` / `chat.headers` / `chat.message` | 会话参数与消息管线 |
| `command.execute.before` | slash/command 前处理 |
| `experimental.chat.messages.transform` / `system.transform` | 消息/系统提示变换（含 ultrawork） |
| `config` | managers.configHandler |
| `event` | 会话事件总线 |
| `tool.definition` / `tool.execute.before|after` | 工具定义与执行闸 |

## 4. 与 OpenCode 的融合点

- 依赖官方类型：`PluginModule` / `Plugin` / `Hooks` from `@opencode-ai/plugin`。
- **Server 插件形态**：`{ id, server }`，在宿主进程内 `async (input) => Hooks`。
- `input` 携带 `directory`、`client`、`serverUrl` 等 — 配置与 live wake 路由都挂在这些上。
- 与「静态 `.opencode/plugins/*.js`」不同：OmO 是 **包级 server 插件**，功能密度高；BH 当前是 **相对路径本地 JS 插件**（`bh-pack-skills.js` 等）。

## 5. 对标 blend-heart

| 点 | OmO | BH |
|----|-----|----|
| 注册 | `opencode.json` → npm 插件名 | `plugin: ["./plugins/..."]` |
| 入口复杂度 | 单入口装配整套 OS | 多小插件、职责拆分 |
| DI/测试 | `PluginModuleDeps` 全量可替换 | 多为直接实现 |
| 冲突处理 | 重复插件硬停；skill 冲突 warn | 未见同类守卫 |
| dispose | 显式清理 managers | 需核对是否有对等清理 |

**可学**：单一装配函数 + DI；启动期冲突检测；dispose 契约。  
**保持**：BH 小插件拆分更易公司定制；不必合成巨型 server plugin，但可抽「装配编排」层。

## 6. 优质提取

1. **`createPluginModule` DI 壳** — 生产默认 deps、测试 overrides（锚点：`testing/create-plugin-module.ts`）。
2. **Duplicate plugin hard-fail（空 Hooks）** — 避免双倍 hooks 灾难。
3. **装配顺序固定：config → managers → tools → hooks → interface** — tools 的 skills 再喂给 hooks。
4. **Hooks 对象即公共 API** — interface 只做组合，业务在 handlers/hooks 目录。

## 7. 风险 / 不适合直接抄

- 巨型 `server` 闭包难审；BH 若抄装配顺序即可，勿一次搬全 hooks。
- `return {}` 静默禁用对用户可能困惑 — 需配 toast/doctor（OmO 另有 legacy toast）。

## 8. 下一模块带着的问题

`createManagers` / `createHooks` / `createTools` 各自产出什么？哪些 hook 默认开、如何 `disabled_hooks`？
