# 15 — AGENTS.md / rules 注入

## 1. 这块解决什么问题

工作区规则如何在 **读到某文件时按需注入**，而不是一次性塞满 system prompt：目录级 `AGENTS.md`、多源 rules（`.omo/rules`、`.cursor/rules`…）、会话去重与按窗口截断。

## 2. 关键设计

```
tool.execute.after (read / write / edit / …)
        ↓ 从输出解析文件路径
        ↓ 向上找邻近规则文件（proximity）
        ↓ session 已注入？跳过
        ↓ DynamicTruncator 裁剪后 append 到 tool output
```

分层能力：

| 层 | 包/钩子 | 角色 |
|----|---------|------|
| agents-md-core / rules-engine | Core | 发现、匹配、距离、缓存、格式化（无宿主依赖） |
| directory-agents-injector | Hook | 偏 `read` 后注入邻近 AGENTS.md；**可跳过根级**（测例） |
| rules-injector | Hook | read/write/edit/multiedit；AGENTS.md / `.rules` / `CLAUDE.md`；含根 |
| hephaestus-agents-md-injector | Hook | GPT 原生 agent 专用路径 |
| 根 AGENTS.md（宿主/项目） | 静态 | OpenCode/项目惯例；OmO 另有大量子树 AGENTS.md 给 agent 读仓 |

规则源（rules-engine constants）：项目 `.omo/rules`、`.claude/rules`、`.cursor/rules`、`.github/instructions`、单文件 `CONTEXT.md` / copilot-instructions；用户家目录同类路径。

## 3. 关键实现

### directory-agents-injector

- `createAgentsMdCache` from rules-engine  
- `read` 后用 `output.title` 作路径 → `processFilePathForAgentsInjection`  
- 会话 Set + storage 持久已注入路径；`session.deleted` 清理  
- 测试明确：**跳过 root-level AGENTS.md**（避免与全局重复），注入子目录 AGENTS

### rules-injector

- 追踪工具更广；最近规则优先，同距全注；会话 dedup  
- DynamicTruncator：大窗口全量、小窗口摘要  
- 与 project-root 标记（`.git`/`package.json`…）定边界

### Core

- **安全**：路径 resolve 须落在 root 下（agents-md-core `resolveFilePath`）  
- **ordering / matcher / truncator**：rules-engine engine 子树完整  
- 表达：规则用 markdown 文件，不靠接口抽象（ROADMAP 精神）

## 4. 与 OpenCode 的融合点

- 不改宿主 AGENTS 加载器；通过 **tool output 追加** 把目录规则塞进下一轮上下文。  
- 与「项目根 AGENTS.md 由宿主注入」互补：OmO 补 **目录邻近性**。  
- 公司多 AGENTS.md 树（每个 package）天然受益。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 根红线 | 可被目录 AGENTS 叠加 | 根 `AGENTS.md` = MUST/MUST NOT 短红线（非说明书） |
| 注入时机 | 触碰文件时按需 | 会话级宿主加载为主 |
| 方法正文 | 规则文件 / skills | Pack skills + modules；欢迎插件讲「怎么用」 |
| 子树 AGENTS | 仓内大量 AGENTS.md 导航 | 设计在 `design-blend-heart`，底座不堆规格 |

**可学**：按需邻近注入 + 会话 dedup + 截断；根红线保持短、目录规则承载局部约定。  
**BH 已对齐哲学**：根 AGENTS 短红线；howto 不进红线。可增强：**子包/系统目录** 放局部 AGENTS，触达文件时注入（若宿主未做）。

## 6. 优质提取

1. **Proximity injection** — 离文件最近的规则优先  
2. **跳过根 AGENTS 防重复**（directory-agents 策略）  
3. **Session dedup + DynamicTruncator**  
4. **多工具源 rules 目录统一扫描**（.omo/.cursor/.claude）  
5. **路径 jail** — 注入内容不得逃出 project root  

## 7. 风险 / 不适合直接抄

- 双 hook（directory-agents + rules）职责重叠，易双注 — 需理清 enabled 组合。  
- 过大 AGENTS 仍耗上下文；截断可能丢关键 MUST。  
- CLAUDE.md 兼容在公司仓可能噪声。

## 8. 下一模块带着的问题

CLI install / doctor 如何保证插件注册、配置、Team/Models 健康？对标 bh-doctor？
