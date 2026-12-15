# Y · Claude Code 的 Workflow 设计：把 plan 从上下文搬进代码

> 2026-12-15 · 基于 Claude Code 官方文档（workflows / agent-teams / sub-agents / hooks / skills / best-practices / how-it-works）
> 一句话：**Claude Code 不是“一个 workflow”，而是一组按「谁持有计划」分层的编排原语。**

---

## 0. 结论

Claude Code 的 workflow 设计，核心不是“多 Agent”，而是**把计划放在哪里**：

| 形态 | 谁决定下一步 | 中间结果在哪 | 适合 |
|---|---|---|---|
| **Subagent** | 主 Claude，逐 turn 决定 | 主上下文 | 少量委派、隔离噪声、独立评审 |
| **Skill** | 主 Claude，按指令 | 主上下文 | 可复用流程/知识 |
| **Agent Team** | Lead，逐 turn 协调 | 共享任务列表 | 少量长跑同类专家、并行探索 |
| **Dynamic Workflow** | **脚本** | **脚本变量** | 几十到几百个 agent、可重复、可审计 |
| **Hooks** | 事件触发（确定性） | 外部 | 规则/校验/审计，不能有例外 |

**最关键的转折**：Workflow 把 loop、分支、中间结果从 Claude 的 context window 搬进 JavaScript 脚本，Claude 的上下文只保留最终答案。

---

## 1. 先看底层：Agentic Loop

Claude Code 的基础循环是：

```text
用户请求
  ↓
收集上下文（读代码/搜索/工具）
  ↓
行动（编辑/命令/MCP）
  ↓
验证结果（测试/构建/看输出）
  ↓
重复，直到完成
```

- 模型负责推理；工具负责行动；**harness** 负责工具、上下文、权限、会话。
- 会话保存为本地 JSONL；支持 resume/fork/rewind；checkpoint 只覆盖 Claude 自己文件工具改过的文件，**Bash 改的不恢复**。
- 长时间会话会自动压缩；但早期指令可能在压缩中丢失 → 持久规则放 CLAUDE.md / hooks，不放对话里。

**设计含义：** Claude Code 的“工作流”不是外部编排器，而是 **harness + 模型 + 工具 + 会话状态** 的组合。

---

## 2. 五层编排原语

### 2.1 CLAUDE.md / rules：常驻上下文

- 每次会话都加载；
- 只写模型读代码读不出来的东西：测试命令、部署流程、历史坑；
- 路径规则放 `.claude/rules/`，按 `paths:` 条件加载；
- 官方建议保持短（<200 行）；不是“越来越长的 prompt”。

### 2.2 Skills：按需加载的流程/知识

- `SKILL.md`，可被 `/name` 显式调用，也可由 Claude 根据 description 自动加载；
- 正文只在用到时加载（progressive disclosure）；
- 自定义命令已合并进 skills；
- 有副作用的流程可设 `disable-model-invocation: true`，只允许人触发；
- 可在 subagent 里执行、可注入动态上下文；
- 遵循 Agent Skills 开放标准。

### 2.3 Subagents：隔离的 worker

- 独立 context window、自定义 system prompt、工具集、权限规则；
- 可指定模型（如简单任务用 Haiku）；
- 返回 summary 给主对话；详细轨迹留在自己的上下文；
- 内置 Explore / Plan；
- 默认后台运行；fork 模式可继承主对话；
- **description 也会占上下文**：所有自定义 subagent 描述合计超过 15,000 tokens 会告警。

适合：宽搜索、长日志、独立评审、并行独立任务、限制工具范围。
不适合：指望“换个 agent 答案更聪明”；subagent 主要是并行、隔离、独立视角，不是智力升级。

### 2.4 Agent Teams：peer sessions

- 一个 session 做 lead，其他作为 teammate；
- 共享任务列表；teammates 各自拥有 context，**可直接互相通信**；
- 可单独跟某个 teammate 对话；
- 实验性、默认关闭（`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`）；
- token 开销大；lead 固定，不能转移；
- 限制：session resume、任务协调、shutdown、per-teammate 权限模式、分屏依赖 tmux/iTerm2。

官方明确：**适合并行探索、独立评审、竞争假设、跨层协作；不适合顺序任务、同文件编辑、强依赖任务**。

### 2.5 Dynamic Workflows：脚本持有计划

- Claude 写一个 JavaScript 脚本；
- runtime 在后台执行，主会话保持可用；
- 脚本持有 loop、分支、中间结果；
- Claude 上下文只保留最终结果；
- 可重复运行、可保存、可恢复（同 session）；
- 规模：几十到几百个 agent 每次 run。

**这是 Claude Code 里最接近“Mission/工作流引擎”的东西。**

---

## 3. Dynamic Workflows 的具体设计

### 3.1 一个 workflow 长什么样

```js
export const meta = {
  name: 'audit-routes',
  description: 'Audit every route handler for missing auth checks',
}

const found = await agent(
  'List every .ts file under src/routes/.',
  {
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: { type: 'array', items: { type: 'string' } },
      },
    },
  },
)

const audits = await pipeline(found.files, (file) =>
  agent(`Audit ${file} for missing authentication checks.`, { label: file }),
)

return audits.filter(Boolean)
```

关键 API：

| API | 作用 |
|---|---|
| `agent(prompt, opts)` | 生成一个 subagent；可传 `schema` 约束结构化输出；可传 label |
| `pipeline(items, fn)` | 对列表逐项执行（流水线）；保留每个结果的位置 |
| `parallel(...)` | 并行执行一组 agent，等全部完成 |
| `return` | 把最终结果交回主会话 |

失败语义：

- `agent()` 中途停止或不可恢复 API 错误 → 解析为 `null`；
- `pipeline()` 在数组里保留 `null`；
- 所以例子最后 `.filter(Boolean)`，去掉失败位置。

### 3.2 谁来跑、怎么存

- 保存位置：项目/用户 `.claude/workflows/`；
- 项目级可被团队共享；
- 运行是后台的；主会话可继续干别的；
- 可在当前 session 内恢复（resumable）；
- 修改脚本后：`/reload-skills` 重新读取，再 `/<name>` 运行；
- 写脚本前用 `/workflow-authoring` 加载参考；
- 内置 `/deep-research` 是现成 workflow；
- 可用插件分发。

### 3.3 什么时候用 workflow

官方给的场景：

- 全代码库 bug 排查；
- 500 文件迁移；
- 需要多来源交叉验证的研究；
- 从多个独立角度起草一个 hard plan，再互相比较；
- 需要“独立 agent 对抗式评审彼此结论”的模式。

**它解决的是“一个会话协调不过来”，不是“一个小任务用多一点 agent”。**

### 3.4 成本与限制

- 所有付费计划 + Anthropic API / Bedrock / Google Cloud Agent Platform / Microsoft Foundry；
- 管理员可禁用；禁用后 `ultracode` 也不可用；
- 多 agent 计数进 usage；
- workflow 是 Claude 生成的脚本 → 需要人 review/测试；
- 脚本本身是 LLM 写的，不是手写配置。

---

## 4. Hooks：确定性 vs 非确定性

Claude Code 官方把所有指令分成两类：

| | 非确定性（Claude 决定） | 确定性（Claude Code 强制） |
|---|---|---|
| 做什么 | prompt / CLAUDE.md / skills | hooks / deny 规则 / 托管设置 |
| 能碰什么 | auto mode 分类器 | deny 规则 / sandbox |
| 何时算完成 | 请求证据、`/goal`、`/code-review` | 测试 / typecheck / Stop hook / CI |
| 花多少 | effort / 模型节奏 | `--max-turns` / `--max-budget-usd` |
| 最后谁拍板 | Claude 的总结 | 分支保护 / 人审批合并 |

Hooks 的类型：

- shell command、HTTP、MCP tool call；
- prompt / agent hook（由另一个模型判断，严格说不是确定性）；
- 事件：PreToolUse、PostToolUse、Stop、SessionStart、Notification、SubagentStop 等；
- 失败可 `onFailure: "block"`；
- 安全：仓库/团队的 hook 要审查，因为会执行 shell。

官方建议：

- 只有“零例外”的规则才用 hook；
- 偏好、建议放 CLAUDE.md/skills；
- 同样，`Stop` hook 可以强制“测试不通过不许结束”。

---

## 5. Plan Mode 与人的工作流

官方 best practices 的典型闭环：

```text
Plan mode（探索、出计划）
  → 人确认/修改计划
  → auto-accept edits 执行
  → 测试/typecheck/评审
  → 若不满意：回到 plan mode 重新规划，不在中途硬修
```

- 计划先行，能 one-shot 就 one-shot；
- 发现跑偏，`Esc` 停；改两次还错，`/clear` 重写 prompt；
- `/rewind` 可以回退代码、对话或两者；
- 长任务：`/goal`、Stop hook、`--max-turns`、`--max-budget-usd`、permission rules、sandbox、worktree；
- 无人值守前五问：**知道什么算完成？能自检？能碰什么？什么能叫停？结果给谁签字？**

---

## 6. 拓扑视角

```text
                    User / Plan Mode
                          │
                    Main Claude
              ┌───────────┼────────────┐
              ▼           ▼            ▼
        Subagents     Agent Teams   Dynamic Workflow
        （星型）       （peer/mesh）   （脚本 DAG / map-reduce）
              │           │            │
           summary     shared list   script vars
```

- **Subagents**：典型的星型，主→worker→summary。
- **Agent Teams**：带 lead 的 peer 协作；teammates 可直接通信；实验性。
- **Dynamic Workflows**：脚本控制的分支/并行/流水线，最像 DAG/MapReduce。
- **Hooks**：横切所有形态的确定性策略层。
- **Skills**：横切所有形态的知识/流程层。

官方建议的顺序：先用最轻的（subagent），需要互相交流再 team，需要可重复/大规模才 workflow。

---

## 7. 对 BH / Super-agent 的启发

### 7.1 可直接借的

1. **把 Mission 计划放进代码/持久状态，不放进聊天上下文**
   - 这正是我们“模型想、代码算”的另一个证据；
   - `agent()` = 节点；`pipeline/parallel` = DAG 算子；`schema` = 节点输出契约；
   - `null` + filter = 失败隔离，而不是整条链路炸。
2. **“独立评审”是 workflow 的正当理由**
   - 不是多 agent 更聪明，而是让一个没看过你推理过程的 agent 来审；
   - 对 BH：Mission 里可以加“评审节点”，而不是只在最后看融融监看。
3. **Hooks = 不可协商的规则**
   - 测试、类型检查、禁止读 .env、禁止改 migrations；
   - 对 BH：progress/evidence/权限/写范围都可以是确定性 hook，而不是只写在 prompt。
4. **Skills / Plugins = 可分发流程资产**
   - 渐进加载、按需读取、可打包；
   - 和 BH Pack / 团队模板可以互相映射。
5. **Plan Mode / 人审批**
   - 先计划再执行，高风险操作必须人确认；
   - 和我们的闸门/审批一致。
6. **无人值守五问**
   - 作为 Mission 预算/超时/验收设计的检查表。

### 7.2 不要直接照搬的

- **不要把 Agent Team 当默认拓扑**：实验性、token 贵、同文件/顺序任务反而更差；
- **不要把 workflow 脚本交给模型无审运行**：脚本本身是生成的，需要 review/测试/权限；
- **不要把“多 agent”当质量提升**：它买的是并行、隔离、独立视角，不是更聪明；
- **不要用 workflow 替代题/任务/续跑**：Claude Code 没有 BH 的题契约、jobs.yaml、continue、团队排期。

### 7.3 和 DSH / CoworkOS / openJiuwen 的对照

| 维度 | Claude Code Dynamic Workflow | CoworkOS | openJiuwen |
|---|---|---|---|
| 谁持计划 | JS 脚本 | Main + Coordinator | SwarmFlow 脚本/图 |
| 中间结果 | 脚本变量 | durable inbox/artifacts | 流程状态 |
| 隔离 | subagents | subagents | agents |
| 人工 | permission/plan/stop hook | 共享产物 + pause | human 算子 |
| 可恢复 | 同 session resumable | checkpoint | Runtime/state |
| 规模 | 数十~数百 agent | 本地单用户 | 集群/多租户 |
| 特长 | 简单脚本 + 结构化输出 | 长程协作 + 产物 | 生产 Runtime + Rails |

**共同的收敛**：把计划从上下文搬进代码/持久状态，worker 隔离，策略确定性，人保留否决权。

---

## 8. 风险与边界

- Workflows 是付费特性、管理员可关；不是所有环境都有；
- 多 agent 的 token 成本、会话压缩、缓存过期、后台任务持续花钱；
- Agent teams 实验性，resume/协调/shutdown 有已知问题；
- Hooks 会执行 shell/HTTP，必须有安全审查；
- Claude Code 的 workflow 是“开发者本机/会话”形态，不是多租户服务；
- 生成的 workflow 脚本需要代码审查，不能只看 prompt。

---

## 9. 一句话总结

> **Claude Code 的 workflow 设计，不是“让一个超级 agent 管所有事”，而是按「谁持有计划」分层：**
> **Subagent 隔离执行，Skill 复用流程，Agent Team 让少数专家协作，动态 Workflow 把计划写进脚本，Hooks 强制边界，Plan Mode 保留人的否决权。**
> 对 BH 最有价值的不是“多 agent”，而是**把 Mission 的 loop 和中间结果从对话搬进可审计、可重跑、可恢复的代码**。

---

## 10. 来源

- [Orchestrate subagents at scale with dynamic workflows](https://code.claude.com/docs/en/workflows.md)
- [Extend Claude Code（features overview）](https://code.claude.com/docs/en/features-overview.md)
- [Orchestrate teams of Claude Code sessions（agent teams）](https://code.claude.com/docs/en/agent-teams.md)
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents.md)
- [Automate actions with hooks](https://code.claude.com/docs/en/hooks-guide.md)
- [Extend Claude with skills](https://code.claude.com/docs/en/skills.md)
- [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices.md)
- [How Claude Code works](https://code.claude.com/docs/en/how-claude-code-works.md)
- [How Claude Code works（中文）](https://code.claude.com/docs/zh-CN/how-claude-code-works)
