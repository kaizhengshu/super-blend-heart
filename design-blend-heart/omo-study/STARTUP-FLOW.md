# OmO 启动加载全流程

> 对照源码：`packages/omo-opencode/src/index.ts` → `testing/create-plugin-module.ts`  
> 前置：`opencode.json` 已注册插件（install 写入）。

## 总览图

```mermaid
flowchart TB
  subgraph P0["阶段 0 · 宿主启动前"]
    A1["opencode.json<br/>plugin: oh-my-openagent"]
    A2["oh-my-openagent.jsonc<br/>用户/项目多层"]
    A3[".opencode/command · skills<br/>静态投影"]
  end

  subgraph P1["阶段 1 · OpenCode 加载插件"]
    B1["解析 PluginModule<br/>id + server"]
    B2["调用 server(input)<br/>directory / client / serverUrl"]
  end

  subgraph P2["阶段 2 · 闸门与配置"]
    C1["shim / configContext / legacy"]
    C2{"重复 OmO 插件?"}
    C3["return {} 空 Hooks<br/>硬停"]
    C4["skill 冲突 warn"]
    C5["loadPluginConfig<br/>多层 merge"]
    C6["telemetry · TUI · live route<br/>i18n · optional team/tmux"]
  end

  subgraph P3["阶段 3 · 三件套装配"]
    D1["createManagers<br/>Background / MCP / tmux / configHandler"]
    D2["createTools<br/>skills + categories + tool registry"]
    D3["createHooks<br/>core ∪ continuation ∪ skill"]
    D4["createPluginInterface<br/>绑到宿主 Hook 槽位"]
  end

  subgraph P4["阶段 4 · 就绪"]
    E1["返回 Hooks + dispose<br/>+ compaction"]
    E2["宿主继续: config hook<br/>注入 agents / mcp"]
    E3["会话运行: chat / tool / event"]
  end

  A1 --> B1
  A2 -.-> C5
  A3 -.-> D2
  B1 --> B2 --> C1 --> C2
  C2 -->|是| C3
  C2 -->|否| C4 --> C5 --> C6 --> D1 --> D2 --> D3 --> D4 --> E1 --> E2 --> E3
```

## 阶段 0 · 启动前已落盘的结构

| 结构 | 作用 |
|------|------|
| `opencode.json` → `plugin` | 告诉宿主加载哪个 npm/路径插件 |
| `oh-my-openagent.json[c]` | OmO 行为 SSOT（agents/categories/disabled_*…）；用户层 ⊕ 项目祖先层 |
| `.opencode/command` / `skills` | 随包装的命令与技能静态面 |
| 宿主 `skills.paths` | 可与 Pack/其他插件叠加；OmO skill 合并时 **host 优先** |

安装器（`bunx oh-my-openagent install`）负责写前两项；OmO 运行时不再「安装」，只「装配」。

---

## 阶段 1 · 宿主如何进入 OmO

```mermaid
sequenceDiagram
  participant OC as OpenCode
  participant IDX as index.ts
  participant CPM as createPluginModule
  participant SP as server(input)

  OC->>IDX: import PluginModule
  IDX->>CPM: createPluginModule()
  CPM-->>IDX: { id, server }
  OC->>SP: server({ directory, client, serverUrl, … })
  SP-->>OC: Hooks 对象
```

**结构**

```
PluginModule {
  id: "oh-my-openagent",
  server: async (input) => Hooks
}
```

**`input` 关键字段**

| 字段 | 作用 |
|------|------|
| `directory` | 项目根；配置 walk、skill 发现的锚点 |
| `client` | OpenCode SDK：建会话、写 todo、prompt… |
| `serverUrl` | 是否有 `opencode serve`；影响 tmux attach 门闩 |

入口文件：`packages/omo-opencode/src/index.ts`（default export）。

---

## 阶段 2 · 闸门与配置（逐步）

```mermaid
flowchart TD
  S0["server(input) 进入"] --> S1["installAgentSortShim<br/>agent 列表排序补丁"]
  S1 --> S2["initConfigContext(opencode)<br/>CLI/配置上下文 = OpenCode"]
  S2 --> S3["legacy 警告 + workspace 目录迁移"]
  S3 --> S4{"detectDuplicateOmoPlugin"}
  S4 -->|重复| STOP["return {}<br/>不挂任何能力"]
  S4 -->|正常| S5["detectExternalSkillPlugin<br/>仅 warn"]
  S5 --> S6["injectServerAuthIntoClient<br/>client 带上服务端鉴权"]
  S6 --> S7["loadPluginConfig(directory)<br/>用户层 → 项目祖先层 merge"]
  S7 --> S8["telemetry / TUI self-heal<br/>liveServerRoute / warmProbe"]
  S8 --> S9["可选: runtimeSecuritySkills HTTP"]
  S9 --> S10["i18n · agent_order<br/>OpenClaw / team_mode 目录 / tmux check"]
  S10 --> S11["disabled_hooks → isHookEnabled<br/>firstMessageVariantGate<br/>tmuxConfig · modelCacheState"]
```

### 逐步说明

| 步 | 加载/动作 | 作用 | 关键结构 |
|----|-----------|------|----------|
| 1 | `installAgentSortShim` | 宿主 agent 展示序可被配置 | shim 挂在运行时 |
| 2 | `initConfigContext("opencode")` | 后续 install/config 工具知当前 harness | 进程内 context |
| 3 | legacy / migrate | 旧工作区路径、旧插件名提示 | 文件/路径迁移 |
| 4 | **重复插件检测** | 双挂会双倍 hooks → **空返回** | `return {}` |
| 5 | 外部 skill 插件 | 冲突只警告，不停机 | warn |
| 6 | server auth → client | 后台会话/API 调用能鉴权 | `input.client` |
| 7 | **`loadPluginConfig`** | 合成 `OhMyOpenCodeConfig` | deepMerge agents/categories；disabled_* **并集** |
| 8 | telemetry / TUI / live route | 观测、侧栏、parent-wake 路由探测 | 可选失败不拖垮 |
| 9 | runtime security skills | 临时 HTTP skill 源 | 失败则跳过 |
| 10 | i18n / OpenClaw / team / tmux | 按配置启用外围子系统 | team 需 git/tmux 等 deps |
| 11 | hook 开关门闩 | 算出 `isHookEnabled`；准备 variant gate | `Set(disabled_hooks)` |

**配置加载结构（步 7 展开）**

```
默认 Schema.parse({})
  ⊕ 用户 OpenCode 配置目录下的 oh-my-openagent.json[c]
  ⊕ 项目祖先 .opencode/…（远→近，近者覆盖）
→ OhMyOpenCodeConfig
→ applyDisabledProviders 等后处理
```

---

## 阶段 3 · Managers → Tools → Hooks → Interface

```mermaid
flowchart LR
  subgraph M["createManagers"]
    M1["BackgroundManager"]
    M2["SkillMcpManager"]
    M3["TmuxSessionManager"]
    M4["configHandler"]
    M5["modelFallback · monitor? · tui?"]
  end

  subgraph T["createTools"]
    T1["createSkillContext<br/>多源 discover + merge"]
    T2["createAvailableCategories"]
    T3["createToolRegistry<br/>task / skill / team_* …"]
  end

  subgraph H["createHooks"]
    H1["createCoreHooks<br/>session / guard / transform"]
    H2["createContinuationHooks<br/>todo / goal / atlas / bg-notify"]
    H3["createSkillHooks<br/>slash / category reminder"]
  end

  subgraph I["createPluginInterface"]
    I1["tool = filteredTools"]
    I2["chat.* / command.*"]
    I3["config / event"]
    I4["tool.execute.before|after"]
  end

  M --> T --> H --> I
```

### 3.1 createManagers — 长生命周期状态核

| 组件 | 作用 |
|------|------|
| `BackgroundManager` | 后台子会话：launch → 并发队列 → poll → parent-wake |
| `SkillMcpManager` | Skill 内嵌 MCP 生命周期 |
| `TmuxSessionManager` | 子 agent pane；team session 跳过 |
| `configHandler` | 稍后挂到宿主 `config` 钩子，注入 agents/mcp |
| `modelFallbackControllerAccessor` | 模型错误降级控制 |
| `monitorManager?` / `tuiStateMirror?` | 可选监控与侧栏 |

**依赖**：需要 `pluginConfig`、`tmuxConfig`、`ctx.client`。  
**门闩**：仅 `tmux.enabled && serverUrl` 才标 in-process server。

### 3.2 createTools — 技能 + 工具表

| 子步 | 作用 | 产出 |
|------|------|------|
| `createSkillContext` | 并行发现 builtin/config/Claude/OpenCode/agents/shared；host 覆盖同名 config；disabled / browser 门闩 | `mergedSkills`, `availableSkills` |
| `createAvailableCategories` | DEFAULT ⊕ user categories，滤 disable | `AvailableCategory[]` |
| `createToolRegistry` | core（delegate `task`、`call_omo_agent`、skill、background_*…）+ gated（`task_*`、team_*、hashline…） | `filteredTools` |

**结构关系**：Tools **消费** Managers；同时把 skills 元数据 **交给** Hooks。

### 3.3 createHooks — 三桶业务钩子

| 桶 | 内容倾向 | 作用 |
|----|----------|------|
| core | session / tool-guard / transform | 注入、守卫、消息变换 |
| continuation | todo-enforcer、stop-guard、goal、atlas、bg-notification… | 「干完再停」 |
| skill | auto-slash、category-skill-reminder | 技能/命令面辅助 |

每个 hook：`isHookEnabled` 决定是否创建；`safeCreateHook` 失败 → `null`。

### 3.4 createPluginInterface — 接到宿主 API

| 宿主槽位 | 接到什么 |
|----------|----------|
| `tool` | `filteredTools` |
| `chat.params` / `headers` / `message` | variant、关键词 ultrawork、goal 命令… |
| `command.execute.before` | slash/builtin 前处理 |
| `experimental.chat.*.transform` | 系统/消息变换 |
| `config` | `managers.configHandler` → agents、mcp 合并进宿主 |
| `event` | idle 续跑、fallback、team、session 生命周期 |
| `tool.definition` / `execute.before|after` | 参数改写、规则注入、禁 sleep… |

再叠：`experimental.session.compacting`、`compaction.autocontinue`、`dispose`。

---

## 阶段 4 · 就绪后宿主继续干什么

```mermaid
flowchart TB
  R1["Hooks 已返回"] --> R2["宿主触发 config 钩子"]
  R2 --> R3["createBuiltinAgents<br/>写入 config.agent"]
  R2 --> R4["applyMcpConfig<br/>builtin ⊕ .mcp.json ⊕ user"]
  R3 --> R5["用户开会话 / 选 agent"]
  R4 --> R5
  R5 --> R6["chat.message · tool.* · event<br/>按有序链跑 OmO hooks"]
  R6 --> R7["会话结束或插件卸载<br/>dispose 清 managers / skill source"]
```

| 时机 | 加载 | 作用 |
|------|------|------|
| config 阶段 | agents / MCP | 把 OmO 内置智能体与 MCP 投进宿主配置 |
| 会话中 | 各 Hooks | 编排、续跑、注入 AGENTS、委托后台… |
| dispose | 停 Background / SkillMcp / runtime skill HTTP | 防泄漏 |

---

## 一张「依赖方向」简图

```text
pluginConfig
    │
    ├─► Managers  (状态)
    │       │
    │       ▼
    ├─► Tools     (能力表 + skills 元数据)
    │       │
    │       ▼
    └─► Hooks     (行为)
            │
            ▼
        PluginInterface → OpenCode Hooks
```

硬规则：**不可** hooks→tools→managers 反装；skills 必须先于依赖它的 hooks 算完。

---

## 与 blend-heart 对照（启动差异）

| | OmO | BH |
|--|-----|-----|
| 入口 | 一个巨型 `server` 插件 | `bh-pack-skills` + `bh-session-welcome` |
| 配置 | `loadPluginConfig` JSONC | `resolveMount` ← user.yaml ⊕ packs.yaml |
| 就绪标志 | 返回全套 Hooks | 改 `skills.paths` / 拉起 welcome agent |
| 状态核 | BackgroundManager 等 | 基本无长生命周期 manager |

BH 可学的是 **阶段划分与依赖方向**，不必合成单入口巨石。
