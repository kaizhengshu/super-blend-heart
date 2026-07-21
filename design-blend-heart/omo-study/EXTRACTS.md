# 优质提取台账（→ blend-heart）

> 每模块分析后追加。格式：模式 / 源码锚点 / 迁移建议 / 优先级。

## 索引（按优先级填）

| 优先级 | 模式 | 来源模块 | 迁移建议 |
|--------|------|----------|----------|
| P0 | Skill→MCP→Tool→Hook 优先级 | 00 | BH 扩展优先技能/Pack 正文，插件只做宿主胶水 |
| P0 | 插件装配顺序 config→managers→tools→hooks | 01 | 统一小插件启动编排，避免隐式依赖 |
| P1 | Core/Adapter 分层 | 00 | `lib` 纯逻辑 vs `.opencode/plugins` 宿主面 |
| P1 | Category 路由而非硬编码模型 | 00 | Pack/capabilities 增加「意图类」映射层 |
| P1 | PluginModule DI + dispose | 01 | 插件可测化；会话结束清理资源 |
| P0 | Handler 有序 await 链 | 03 | 会话编排用显式顺序，避免插件乱序互踩 |
| P1 | Idle 去重 + safe event runner | 03 | 续跑/欢迎类事件防抖与容错 |
| P2 | 重复插件硬停 | 01 | doctor/启动检测双挂载 |
| P2 | Background wait 禁 sleep | 03 | 若 BH 做并行子任务，定义完成通知协议 |
| P0 | Continuation 钩子桶 | 04 | BH 交付闭环优先学 enforcer/stop-guard/bg-notify |
| P1 | safeCreateHook + disabled_hooks | 04 | 插件能力可裁剪、单点失败隔离 |
| P0 | Intent Gate + 模型族 prompt 分叉 | 05 | Pack 编排 agent 可按模型校调；入口强制意图分类 |
| P1 | 动态能力表烘焙进 system | 05 | 可用 route/skills 写入 coordinator prompt |
| P0 | 规划产物落盘再 /start-work | 06 | Pack 开题与执行拆阶段，计划进 output 根 |
| P1 | 工人禁递归 task | 06 | 委托深度硬顶，防 agent 树爆炸 |
| P1 | AgentPromptMetadata | 06 | 结构化 use/avoid 喂编排 prompt |
| P0 | 委托选 category 不选 model | 07 | Pack/capabilities 加意图类→模型/技能映射 |
| P1 | 类别 prompt_append + fallback 链 | 07 | 同工人不同纪律；缺模型自动降级 |
| P0 | Skill 多源 merge + host 优先 | 08 | 文档化 paths 冲突规则；Pack 挂载与宿主 SSOT 对齐 |
| P1 | Agent-restricted skill 隐藏+执行校验 | 08 | 编排专用技能不对全员可见 |
| P0 | 命令模板绑定 agent + 计划状态机 | 09 | Pack 入口 command 切 conductor，状态进 output |
| P1 | task（委托）与 task_*（账本）分离 | 09 | 命名/文档拆清，避免一条工具包办 |
| P0 | Parent-wake 异步完成协议 | 10 | 并行子任务用 reminder+取结果，禁 sleep 空等 |
| P1 | 完成双信号 + 并发槽位 + maxDepth | 10 | 防早完成/打爆配额/委托树爆炸 |
| P1 | 团队资格表 + 共享任务锁 | 11 | 协作面只放可写角色；任务认领要原子 |
| P2 | Team Mode opt-in + bounds | 11 | 实验能力默认关，配额硬顶 |
| P1 | 多层配置 walk + disabled 并集 | 12 | 保持 Pack 分文件，吸收合并语义与容错 |
| P2 | omo.json 中立核与适配器双轨 | 12 | 新能力可先独立 schema，再接入宿主 |
| P1 | 三层 MCP 合并序 + disabled_mcps | 13 | capabilities 声明推荐/禁止 MCP |
| P2 | Skill MCP 与全局 MCP 分离 | 13 | Pack 技能自带工具勿污染全局 mcp |
| P0 | 模式文案与续跑引擎分离 | 14 | ulw 纪律 ≠ 自动循环；续跑单独 opt-in/易停 |
| P1 | Continuation 多重闸门 | 14 | cooldown/失败上限/后台互斥/用户打断 |
| P0 | 邻近 AGENTS 按需注入 | 15 | 根红线保持短；子树规则触达文件时注入 |
| P1 | 会话 dedup + 动态截断 | 15 | 防重复灌规则、控上下文 |
| P1 | Doctor 分类 + exit code + --json | 16 | 扩展 bh-doctor：重复插件、mount 一致性 |
| P2 | Install 步骤纯函数流水线 | 16 | 安装/修复脚本可非交互、可测 |
| P0 | Core/Adapter 分层 + 反过早抽象 | 17 | BH 深耕 OpenCode；逻辑进 lib，勿统一多宿主 API |
| P1 | Ultimate vs Light 能力切分 | 17 | 方法正文与编排引擎可解耦 |
| P0 | BH 对标：借编排纪律不借 agent OS | 18 | 见 modules/18-bh-crosswalk.md 迁移队列 |

## 明细

### E-001 Skill→MCP→Tool→Hook
- **锚点**：`omo/ROADMAP.md` Architecture Direction
- **迁移**：新能力默认写 SKILL；必须改 loop 再用 hook。

### E-002 单一装配入口 + DI
- **锚点**：`packages/omo-opencode/src/testing/create-plugin-module.ts`
- **迁移**：BH 可做 `createBhRuntime({ plugins })`，不必巨型单插件。

### E-003 Duplicate plugin → empty Hooks
- **锚点**：同上 `detectDuplicateOmoPlugin`
- **迁移**：`bh-doctor` 检查 `opencode.json` 重复 plugin 路径。

### E-004 managers→tools→hooks DAG
- **锚点**：`create-managers.ts` / `create-tools.ts` / `create-hooks.ts`
- **迁移**：BH 运行时若增「会话级状态」，先定 manager，再挂 tool/hook。

### E-005 Hooks 三分桶（core / continuation / skill）
- **锚点**：`plugin/hooks/create-*-hooks`
- **迁移**：把「续跑/强制完成」与「欢迎/挂载」分桶，避免全挤在一个插件。

### E-006 Handler 有序链
- **锚点**：`plugin/chat-message.ts` `runChatMessageHooks`；`plugin/tool-execute-before.ts`
- **迁移**：BH 若增多 hook，集中一个 dispatcher 写死顺序并单测。

### E-007 Background wait 协议
- **锚点**：`tool-execute-before.ts` `BACKGROUND_WAIT_BLOCK_MESSAGE`
- **迁移**：并行任务用 reminder，不靠模型 sleep 轮询。

### E-008 HookName 枚举 + disabled_hooks
- **锚点**：`config/schema/hooks.ts`（~56 名）
- **迁移**：BH 插件能力用稳定 ID + 配置裁剪，避免魔法开关。

### E-009 safeCreateHook
- **锚点**：`shared/safe-create-hook.ts`
- **迁移**：装配期 try/catch，失败返回 null 并打日志。

### E-010 Continuation 子集优先
- **锚点**：`plugin/hooks/create-continuation-hooks.ts`
- **迁移**：少人介入交付先做续跑/停止/后台通知，再堆 UX hooks。

### E-011 Intent Gate
- **锚点**：`agents/sisyphus/default.ts` Phase 0
- **迁移**：dev-coordinator / Pack 入口加「意图分类→路由口述」段，禁止未明示就实现。

### E-012 Prompt family 单源
- **锚点**：`agents/sisyphus-agent-factory.ts` `resolveSisyphusPromptFamily`
- **迁移**：若多模型，prompt 变体选择与运行时模型对账，避免「错族正文」。

### E-013 动态 delegation 表
- **锚点**：`dynamic-agent-prompt-builder` + Sisyphus prompt 组装
- **迁移**：coordinator system 列出当前 Pack 可用 skills/agents，减少幻觉调用。

### E-014 Plan → Execute 两阶段
- **锚点**：`docs/guide/orchestration.md`；Prometheus plans + Atlas `/start-work`
- **迁移**：dev-orch 明确「访谈/规格」与「实现推进」入口分离。

### E-015 Subagent 工具硬禁
- **锚点**：`sisyphus-junior/agent.ts` `BLOCKED_TOOLS = ["task"]`
- **迁移**：执行工人不允许再开 task 树。

### E-016 Agent metadata 驱动编排
- **锚点**：`oracle.ts` `ORACLE_PROMPT_METADATA`；`builtin-agents.ts` `agentMetadata`
- **迁移**：BH agents 增加 triggers/useWhen 供 coordinator 引用。

### E-017 Category 路由层
- **锚点**：`config/schema/categories.ts`；`merge-categories.ts`；`delegate-task/builtin-categories.ts`
- **迁移**：在 `capabilities.yaml` 或 Pack 增加 intent-class → 推荐 skill/model，编排话术只谈 class。

### E-018 Variant 经 chat.params 注入
- **锚点**：`shared/agent-variant.ts` + `plugin-interface` chat.params
- **迁移**：agent/Pack 默认 reasoning effort 统一走宿主参数钩子。

### E-019 计划强制 category+skills
- **锚点**：`delegate-task/constants.ts` PLAN prepend SECTION 3
- **迁移**：开题/计划模板要求写「推荐类别与技能」，执行侧同一词汇。

### E-020 Skill scope 优先级 + host 覆盖
- **锚点**：`skill-context.ts`；`skills-loader-core` `SCOPE_PRIORITY`
- **迁移**：BH 明确：`opencode.json` skills.paths vs Pack mount 谁赢；写进 doctor。

### E-021 Restricted skill 双闸
- **锚点**：`tools/skill/tools.ts` description 过滤 + execute agent check
- **迁移**：Pack 私有技能可标 owner agent，目录不可见、误调即拒。

### E-022 /start-work 协议
- **锚点**：`builtin-commands/templates/start-work.ts` + commands.ts `agent: atlas`
- **迁移**：dev-orch 增加「从开题产物开工」命令，绑定 coordinator，维护运行状态文件。

### E-023 Tool registry 分层
- **锚点**：`plugin/tool-registry.ts` core/gated/team + max_tools
- **迁移**：BH 工具增长时按开关挂载，设上限防 schema 膨胀。

### E-024 Parent wake 协议
- **锚点**：`background-agent/AGENTS.md`；`ParentWakeNotifier`；tool-before 禁 sleep
- **迁移**：BH 若做并行调研，先定完成通知与取结果工具，再写编排 prompt。

### E-025 并发与深度硬顶
- **锚点**：`ConcurrencyManager`；`subagent-spawn-limits` `DEFAULT_MAX_SUBAGENT_DEPTH=3`
- **迁移**：任何子代理生成必须带深度/扇出上限。

### E-026 Agent 协作资格表
- **锚点**：`team-mode/types.ts` `AGENT_ELIGIBILITY_REGISTRY`
- **迁移**：多 agent 协作入口显式名单；顾问/只读走委托不进共享写面。

### E-027 共享任务文件锁
- **锚点**：`team_task_update` + team-core tasklist
- **迁移**：若 BH 做并行 topic 子任务，认领/完成需原子更新。

### E-028 配置合并语义
- **锚点**：`plugin-config/config-merger.ts`；`layered-config-loader.ts`
- **迁移**：文档写清：对象深并、disabled 并集、数组替换；BH overrides 对齐。

### E-029 配置容错 diagnostics
- **锚点**：`omo-config-core` loader（坏层跳过、终检回默认）
- **迁移**：`bh-doctor`/挂载失败不静默、不致整插件空返回（除安全硬停）。

### E-030 MCP 三层合并
- **锚点**：`plugin-handlers/mcp-config-handler.ts`；`mcp/AGENTS.md`
- **迁移**：文档化 BH/宿主 mcp 覆盖序；公司默认 disabled 列表。

### E-031 Builtin MCP 最小集
- **锚点**：`createBuiltinMcps`（websearch/context7/grep_app/lsp/codegraph）
- **迁移**：按需引入 LSP；远程搜索默认评估合规后再开。

### E-032 Ultrawork ≠ Loop
- **锚点**：`keyword-detector` + ultrawork-edge-trigger tests；`goal/` 替 ralph
- **迁移**：Pack「全力推进」话术与「自动续跑」配置分开，避免误开死循环。

### E-033 Todo continuation 闸门
- **锚点**：`todo-continuation-enforcer/AGENTS.md`
- **迁移**：任何自动续跑必须：可停、cooldown、失败上限、识别用户打断。

### E-034 Proximity AGENTS 注入
- **锚点**：`directory-agents-injector`；`rules-injector/AGENTS.md`
- **迁移**：系统/模块目录可放局部 AGENTS；插件在 read 后注入；根 MUST 不膨胀。

### E-035 规则路径 jail
- **锚点**：`agents-md-core` `resolveFilePath`
- **迁移**：注入内容路径必须落在底座/项目根内。

### E-036 Doctor 分级退出码
- **锚点**：`cli/doctor` runner；exit 0/1/2
- **迁移**：bh-doctor 区分 error vs warn，便于 CI。

### E-037 Plugin 注册体检
- **锚点**：`checks/system-plugin.ts`（见 doctor AGENTS）
- **迁移**：确认 `opencode.json` plugin 路径存在且可加载。

### E-038 Core vs Adapter
- **锚点**：`packages/AGENTS.md`；`ROADMAP.md` Multi-Harness
- **迁移**：mount/topic/doctor 规则进无宿主 lib；plugins 只接线。

### E-039 勿统一插件抽象
- **锚点**：ROADMAP「We are skeptical of this abstraction」
- **迁移**：第二宿主出现前不做「万能 PluginInterface」。

### E-040 对标总则
- **锚点**：`modules/18-bh-crosswalk.md`
- **迁移**：Pack SSOT 不动；优先两阶段入口、Intent Gate、doctor、弱续跑闸门。
