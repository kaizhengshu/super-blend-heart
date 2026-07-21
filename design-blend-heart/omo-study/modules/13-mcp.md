# 13 — 内置 MCP 与 OAuth

## 1. 这块解决什么问题

OmO 如何把 **三层 MCP**（内置 / Claude `.mcp.json` / Skill 内嵌）合并进 OpenCode `config.mcp`，并用 `disabled_mcps` 与用户 `enabled:false` 裁剪；Skill 侧另有 `SkillMcpManager` + OAuth 能力。

## 2. 关键设计

```
applyMcpConfig (config hook 路径)
  builtin = createBuiltinMcps(disabled)
  claude  = loadMcpConfigs(.mcp.json)   // 可关
  user    = config.mcp
  pluginComponents.mcpServers
  → merge（后者覆盖前者）
  → 用户 enabled:false 保留为禁用条目
  → disabled_mcps 直接 delete
```

三层（`mcp/AGENTS.md`）：

| Tier | 源 | 机制 |
|------|-----|------|
| 1 Built-in | `src/mcp/` | remote HTTP + local stdio |
| 2 Claude | `.mcp.json` | `${VAR}` 展开 |
| 3 Skill | SKILL.md YAML | `SkillMcpManager`（stdio/HTTP），执行 skill 时附加能力说明 |

表达优先级回顾：Skill → MCP → Tool → Hook；MCP 是「进程边界外部能力」。

## 3. 关键实现

### 五个内置（`createBuiltinMcps`）

| Name | 类型 | 作用 |
|------|------|------|
| websearch | remote | Exa（默认）或 Tavily |
| context7 | remote | 库文档 |
| grep_app | remote | GitHub 代码搜 |
| lsp | local stdio | lsp-tools-mcp（diagnostics/goto/…） |
| codegraph | local stdio | 代码图探索（`codegraph.enabled` 门闩） |

裁剪：`disabled_mcps` 数组；`McpNameSchema` 枚举五名，但配置允许任意字符串禁外部 MCP。

### 合并处理器（`plugin-handlers/mcp-config-handler.ts`）

顺序：builtin → claude servers → user mcp → pluginComponents；  
用户显式 `enabled:false` 优先保留禁用；`disabled_mcps` 删除键。  
同名冲突：user 覆盖 Claude 时打 warning log。

### Skill MCP

- Manager 实现落在 `@oh-my-opencode/mcp-client-core`  
- `skill-mcp` 工具 + skill execute 时 `formatMcpCapabilities`  
- 与 builtin 分离：skill 自带服务器生命周期随会话/技能

### OAuth（`features/mcp-oauth`）

完整流：discovery、DCR、authorization、callback server、refresh mutex、step-up、storage — 供需登录的 remote MCP；CLI 亦有 `mcp-oauth` 命令入口。

### Core 包

`mcp-stdio-core` / `mcp-client-core` / `lsp-core`：stdio 与客户端逻辑抽出，adapter 只组 config。

## 4. 与 OpenCode 的融合点

| 点 | 方式 |
|----|------|
| 注册 | 写入宿主 `config.mcp`（config hook） |
| 运行 | OpenCode 拉起 remote/stdio MCP |
| LSP 配置路径 | `.opencode/lsp.json`、`.omo/lsp*.json` + 用户 XDG opencode lsp.json |
| 禁用 | 插件 `disabled_mcps` ∪ 用户 mcp.enabled=false |

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 内置 MCP | 5 个开箱（搜文档/代码/LSP/图） | 依赖宿主/业务自配 |
| 合并 | 三层 + 明确覆盖序 | 较少统一 MCP 策略 |
| Skill MCP | 一等公民 | Pack skills 偶带工具映射说明 |
| 公司合规 | 远程 MCP 出网 | 需白名单/禁用不安全源 |

**可学**：builtin 小而稳（文档搜 + LSP）；`disabled_mcps` 一刀切；合并序文档化；Skill 内嵌 MCP 与全局 MCP 分层。  
**BH**：可在 capabilities 声明「推荐/禁止 MCP」；公司环境默认禁 grep_app/websearch 或走代理。

## 6. 优质提取

1. **三层 MCP + applyMcpConfig 覆盖序**  
2. **builtin 工厂按 disabled 跳过**  
3. **SkillMcpManager 与全局 MCP 分离**  
4. **LSP/codegraph 本地 stdio + Core 包**  
5. **OAuth 子系统可插拔**（非每个 MCP 需要）

## 7. 风险 / 不适合直接抄

- 远程 MCP = 数据出域；必须治理。  
- codegraph/lsp 二进制供给与版本漂移。  
- OAuth 实现面大，BH 仅在明确需求时引入。

## 8. 下一模块带着的问题

ultrawork / ralph→goal / todo-continuation 如何把「模式关键词」接到 hooks 与续跑状态机？
