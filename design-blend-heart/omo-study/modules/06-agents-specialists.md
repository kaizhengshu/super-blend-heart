# 06 — Specialists：Prometheus / Atlas / Hephaestus / Junior + 工人层

## 1. 这块解决什么问题

在 Sisyphus 之外，用 **角色分离**（规划 / 执行编排 / GPT 原生自治 / 专职工人）解决上下文过载、认知漂移与验证缺口；并统一经 `createBuiltinAgents` 装配进 OpenCode。

## 2. 关键设计

文档层三层（`docs/guide/orchestration.md`）：

| 层 | Agents | 职责 |
|----|--------|------|
| Planning | Prometheus + Metis/Momus（顾问/评审） | 访谈→计划（`.omo/plans/*.md`）→评审 OKAY/REJECT |
| Execution | Atlas（Conductor） | `/start-work`：读计划、派发 task、收敛结果 |
| Workers | Junior / Oracle / Explore / Librarian / category… | 窄任务执行或咨询 |

另有两条 **primary** 入口：

- **Sisyphus**：通用 ultraworker 编排（模块 05）
- **Hephaestus**：GPT-only 原生自治（provider 门闩）

Canonical primary 装配序：`Sisyphus → Hephaestus → Prometheus → Atlas`。

Mode：

- `primary`：UI/CLI 顶层可选  
- `subagent`：经 `task(subagent_type=…)` / `call_omo_agent` 调用  

复杂工作两条用户路径：`ulw`（懒）vs `@plan` → `/start-work`（精）。

## 3. 关键实现

### 总装配

`agents/builtin-agents.ts`：

- `agentSources` 映射各 BuiltinAgentName → factory  
- Atlas **特例**：需要 `OrchestratorContext`，不在普通 factory 签名里硬塞  
- `agentMetadata`（triggers / useWhen / avoidWhen）供 Sisyphus 动态 prompt  
- `createBuiltinAgents`：读 provider 缓存、disabled/overrides、skills、categories、teamMode → `Record<string, AgentConfig>`  
- 子模块：`builtin-agents/{sisyphus,hephaestus,atlas}-agent.ts` 处理模型解析、环境上下文、permission 整形

### Prometheus（规划）

- Prompt 主体在 **`@oh-my-opencode/prompts-core`**（`prometheusPromptVariants`），本地 `system-prompt.ts` 只 `loadPromptSync`  
- Permission：edit/bash/webfetch/question allow（规划期可探环境）  
- 工作流产物：计划 markdown；配合 `prometheus-md-only` / `plan-format-validator` hooks

### Atlas（计划执行编排）

- `mode: "primary"`；prompt 经 `prompts-core` + `resolveVariant`（opus-4-7 / gpt / gemini / kimi* / glm / default）  
- `prompt-section-builder`：动态拼 agent/category/skills/decision matrix  
- 运行时还有 `atlas` **hook**（continuation 桶）配合 checkbox/任务推进

### Hephaestus（GPT 原生 primary）

- **硬约束** `isHephaestusSupportedModel`（GPT-5.3 Codex / 5.4 / 5.5 / 5.6）  
- 无 GPT provider 时可跳过创建（`requiresProvider`）  
- Prompt 族：`gpt-5-6` / `5-5` / `5-4` / `gpt`  
- 与 Sisyphus 平行：给「Claude 生态受限 / 偏好 GPT 自治」的入口

### Sisyphus-Junior（工人）

- `mode: "subagent"`；**禁止 `task` 工具**（防再委托爆炸）；允许 `call_omo_agent` 调 explore/librarian  
- 同样按模型族分 prompt；默认偏 Sonnet、低 temperature  
- Atlas/`task(category=…)` 的主要落点

### 其他工人（摘要）

| Agent | 角色标签 | 要点 |
|-------|----------|------|
| Oracle | advisor / EXPENSIVE | 架构与二次失败后咨询；metadata 写清 use/avoid |
| Explore | 快搜代码 | 便宜快模型 |
| Librarian | 文档/OSS | 同类 |
| Metis / Momus | 规划顾问 / 计划评审 | 挂在规划环 |
| multimodal-looker | 视觉 | 多模态 |

## 4. 与 OpenCode 的融合点

1. 全部变成 `config.agent` 条目（`AgentConfig`），非仅 markdown 文件。  
2. Primary 可被宿主直接选中；subagent 靠工具协议唤起。  
3. Prompt 正文有的在 adapter TS 字符串，有的抽到 **prompts-core** 包（Prometheus/Atlas）— Core/Adapter 分层实例。  
4. Hooks 约束角色行为（md-only、plan format、no-sisyphus-gpt 等）与 agent 定义成对出现。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 规划/执行分离 | Prometheus → 计划文件 → Atlas | Pack 流程阶段（偏文档/topic） |
| 工人层 | Junior + 专用顾问，禁再 task | skills / 偶发 subagent |
| 多 primary | Sisyphus + Hephaestus + … | `bh-welcome` / Pack agents |
| Metadata | triggers 喂编排 prompt | 较少结构化 |
| Prompt 存储 | TS + prompts-core | 多为 `.opencode/agents/*.md` |

**可学**：规划产物落盘再执行；工人禁递归委托；agent metadata 驱动编排表；provider 门闩避免无效 agent。  
**BH 映射思路**：`dev-orch` 可拆「开题访谈 agent / 执行 conductor / 窄技能工人」，而不是一个 md 包办。

## 6. 优质提取

1. **Plan artifact → start-work** 两阶段用户协议。  
2. **Junior 禁 `task`** — 委托深度硬顶。  
3. **AgentPromptMetadata** — 给编排器可机读的 use/avoid。  
4. **prompts-core 外置** — 大段 prompt 可测、可共享 harness。  
5. **Hephaestus provider gate** — 能力随账号存在与否出现/消失。

## 7. 风险 / 不适合直接抄

- 11 agents × 多模型变体 = 运维面巨大；BH 先 3 角色足够。  
- 计划目录 `.omo/plans` 与 BH `design-docs` 产物根不同 — 对齐要走 Pack `output`。  
- 过度并行工人可能撞文件；需公司侧锁/系统边界。

## 8. 下一模块带着的问题

Category（visual-engineering / deep / quick…）如何映射模型与 Junior？`available-categories` 与 delegate-task 常量如何成为 SSOT？
