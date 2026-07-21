# Method Pack：bh-dev-assist

公司默认 **跨系统日常开发助手**（意图 → 澄清/规格 → 计划 → 批准 → 开工 → 交付）。

- 挂载 / 开题：`config/packs.yaml`（`route_id: "1"`）→ `@bh-dev-assist` 薄壳 → `bh-plan` / `bh-build`
- 能力开关：`config/bh-dev-assist.yaml`（含 `runtime.*`）
- 运行时插件：`.opencode/plugins/bh-dev-runtime.js`
- **流程真源**：[`workflow-outline.md`](./workflow-outline.md)
- 派活菜单 / I/O 契约：[`capabilities.yaml`](./capabilities.yaml)（v2）
- 开题：`node scripts/bh-topic-init.mjs --workflow bh-dev-assist --topic <题> --system-ids a,b`
- 产物门禁：`node scripts/bh-topic-gate.mjs --topic <题> [--stage artifacts|approve|start]`
- 上手：`docs/howto/上手.md`、`docs/howto/工作流-bh-dev-assist.md`
- 产物：`../design-docs/bh-dev-assist/<topic>/`（含 `clarify.md`、`spec.md`、`specs/`、`plan.md`、`plans/`）
- 工人：`.opencode/agents/default-dev-agents/`（无 history/report；deliver 由 build）

## 引导

1. 开题选 1 → 意图闸门  
2. researcher 澄清 → analysis 写规格 → 薄计划落盘 → **人批准**  
3. `/bh-start-work` → **bh-build** 按系统执行（可 backend∥frontend）→ 验收波 → 交付 / `/bh-handoff`  
4. 小改可走「简单路径」  

进度真相在盘上（`plan.md` / `agent_status.json`）；编码与验收真源是 `spec.md` + `specs/`，不靠聊天记忆。
