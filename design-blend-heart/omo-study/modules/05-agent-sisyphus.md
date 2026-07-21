# 05 — 主编排 Sisyphus

## 1. 这块解决什么问题

Sisyphus 是 OmO 的 **primary orchestrator**：Intent Gate → 规划/委托/并行 → 用 task/todo 锚定进度；并通过 **按模型族定制的整份 prompt** 把编排纪律写进系统角色。

## 2. 关键设计

```
createBuiltinAgents / config hook
        ↓
createSisyphusAgent(model, agents, tools, skills, categories, useTaskSystem)
        ↓
resolveSisyphusPromptFamily(model)  →  选 prompt 变体
        ↓
AgentConfig { mode: "primary", prompt, model, … }
        ↓ 注入 OpenCode config.agent
运行时：delegate-task / background + continuation hooks 真正「滚石头」
```

核心设计选择：

1. **Prompt = 产品**：编排规则主要在 markdown/XML 段里，而不是硬编码状态机。  
2. **模型族分叉**：同一角色，Kimi/GPT/Claude/GLM 各有「防各自失败模式」的变体（反过度思考、工具强制、块结构等）。  
3. **动态目录**：可用 agents/tools/skills/categories **烘焙进 prompt**（delegation table、key triggers），随配置变。  
4. **Task vs Todo 双轨**：`useTaskSystem` 切换 TaskCreate/TaskUpdate 文案；并明示会被 continuation hook 追踪。

## 3. 关键实现

### 工厂与族选择

- `agents/sisyphus-agent-factory.ts`  
  - `resolveSisyphusPromptFamily`：kimi-k3 / k2-7 / k2-6 / gpt-5-5 / gpt-5-4 / claude-fable-5 / opus-4-8 / opus-4-7 / glm-5-2 / fallback  
  - `createSisyphusAgent`：switch → `build*SisyphusPrompt` + `build*SisyphusAgentConfig`  
  - 注释强调：TUI 运行时模型族若与配置不一致须重建 prompt（#5297/#5316）

### Prompt 变体目录

`agents/sisyphus/*`：`default.ts`（基座/Claude 向，含 Intent Gate、Task_Management）、各厂商专用文件、`gemini.ts` 为 corrective overlays。

### Default prompt 骨架（`default.ts`）

- `<Role>`：编排身份、禁止未授权开工  
- **Phase 0 Intent Gate**：verbalize intent → classify（trivial/explicit/…）→ key triggers  
- 动态段：`buildDelegationTable` / explore / librarian / oracle / category-skills guide / parallel delegation / hard blocks / anti-patterns  
- Task/Todo **CRITICAL** 工作流 + clarification protocol  
- 与 hook 耦合文案：`HOOK([SYSTEM REMINDER - TODO/TASK CONTINUATION])`

### 接入宿主

- `plugin-handlers/config-handler.ts`：`createBuiltinAgents` → `config.agent`  
- `tool-config-handler.ts`：给 sisyphus 补齐 `task_*` / teammate 等 permission  
- `agent-builder.ts`：通用 `buildAgent`（category→model/temperature/variant 合并）供其他 agent 用

## 4. 与 OpenCode 的融合点

| 点 | 方式 |
|----|------|
| Agent 定义 | 经 `config` hook 写入 `AgentConfig`（SDK 类型） |
| Primary | `mode: "primary"` |
| 工具权 | permission 在 tool-config-handler 二次整形 |
| 行为闭环 | Prompt 纪律 + `todo-continuation-enforcer` 等 hooks（非 prompt 独力） |
| 委托 | 运行时 `delegate-task` 工具 + background manager（后续模块） |

不是 `.opencode/agents/*.md` 静态文件为主，而是 **插件运行时生成** agent 定义（与 BH 静态 `bh-*.md` 对比鲜明）。

## 5. 对标 blend-heart

| | OmO Sisyphus | BH |
|--|--------------|-----|
| 编排入口 | 动态生成的 primary agent | `dev-coordinator` / Pack agents（多为 md） |
| 模型适配 | 整 prompt 按族分叉 | 通常一份说明打天下 |
| Intent Gate | 每条消息强制分类/口述路由 | 欢迎插件 + Pack 流程 |
| 进度锚定 | Task/Todo + continuation hook | topic/设计文档 + 人工推进 |
| 委托元数据 | 烘焙进 prompt 的可用表 | route / skills paths |

**可学**：Intent Gate 模板；「prompt 变体随模型」；动态能力表进 system；编排 agent 与 continuation hook 成对设计。  
**差异**：BH 要公司方法/跨系统契约，不能只做通用 coding orchestrator。

## 6. 优质提取

1. **`resolveSisyphusPromptFamily` 单源** — 配置与运行时对账。  
2. **Intent Gate + verbalize** — 降瞎干实现概率。  
3. **动态 delegation/skills 段** — 配置即可见能力。  
4. **Prompt 明示 hook 追踪** — 人/模型都知道续跑从哪来。  
5. **Permission 后处理** — factory 输出后再统一放权 task 工具。

## 7. 风险 / 不适合直接抄

- Prompt 体积巨大（数百 LOC/变体）→ 维护与评测成本高。  
- 「永不单独干活」在受限公司环境可能过度委托、烧 token。  
- 模型族检测靠字符串匹配 — 新模型 ID 易漏，需测试网。

## 8. 下一模块带着的问题

Prometheus/Atlas/Hephaestus/Junior 如何分工？与 Sisyphus 的委托边界和 mode（primary vs 子代理）？
