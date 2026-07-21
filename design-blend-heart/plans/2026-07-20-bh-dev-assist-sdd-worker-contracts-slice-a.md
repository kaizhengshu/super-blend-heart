# bh-dev-assist SDD 工人契约层（Slice A）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不改 stage id、不硬路由的前提下，落地 SDD 规格产物链与 `capabilities.yaml` 工人契约，并同步 plan/build/工人文案与模板（Slice A；不含 runtime 轻校验）。

**Architecture:** 扩展现有 `capabilities.yaml`（stages / inputs / outputs / parallel_allowed）；删除 history/report 工人；researcher 主聊澄清 + analysis 写规格；码农与 validation 以 `spec.md`/`specs/` 为准；`plan.md` 仍管待办。种子模板与 `module.yaml`/`workflow-outline.md` 追加产物说明。

**Tech Stack:** YAML、OpenCode agent markdown、现有 `bh-topic-contract-lib.js` 开题种子、`bh-doctor`、Node 校验脚本。

**Spec:** [`../specs/2026-07-20-bh-dev-assist-sdd-worker-contracts-design.md`](../specs/2026-07-20-bh-dev-assist-sdd-worker-contracts-design.md)

## Global Constraints

- 不新建平行流程真源；不改 `module.yaml` 的 stage id（`intent|plan|approved|execute|verify|deliver|done`）。
- 不做硬路由；Slice A **不做**派活前 runtime 校验（Slice B 另议）。
- 一 task 一系统；允许 backend ∥ frontend。
- 产物根仍为 `../design-docs/bh-dev-assist/<topic>/`。
- 自研表述，不引入 OmO 品牌痕迹。
- 仅在用户明确要求时 git commit（计划里的 commit 步默认跳过或征求确认）。

## File map

| 路径 | 职责 |
|------|------|
| `blend-heart/modules/bh-dev-assist/capabilities.yaml` | 菜单 + 契约 SSOT |
| `blend-heart/modules/bh-dev-assist/module.yaml` | workers 列表、artifact_map、plan outputs 追加 |
| `blend-heart/modules/bh-dev-assist/workflow-outline.md` | 人读：SDD、澄清链、FE∥BE、角色去留 |
| `blend-heart/modules/bh-dev-assist/_template/*` | clarify/spec/specs 模板；plan 引用规格 |
| `blend-heart/.opencode/lib/bh-topic-contract-lib.js` | 开题种子写出新模板 |
| `blend-heart/.opencode/agents/bh-plan.md` / `bh-build.md` / `bh-dev-assist.md` | permission + 派活纪律 |
| `blend-heart/.opencode/agents/default-dev-agents/*.md` | 工人职责与 I/O |
| `blend-heart/.opencode/lib/bh-dev-runtime/topic-stage-manager.js` | `WORKER_AGENTS` 集合 |
| `blend-heart/plugin/tools/bh-doctor/index.mjs` | 工人存在性检查列表 |
| `blend-heart/verification/scripts/assert-bh-dev-assist-capabilities.mjs` | 契约结构断言 |
| `blend-heart/standards/platform/naming.md` | 删 history/report 映射行或标废弃 |

**Out of scope (Slice B):** runtime 派活前路径校验、stage∉category 警告。

---

### Task 1: 扩展 `capabilities.yaml` + 结构断言脚本

**Files:**
- Modify: `blend-heart/modules/bh-dev-assist/capabilities.yaml`
- Create: `blend-heart/verification/scripts/assert-bh-dev-assist-capabilities.mjs`
- Test: 同脚本（可直接 node 跑）

**Interfaces:**
- Produces: `version: 2` capabilities，含 `defaults.parallel_allowed`、`defaults.one_task_one_system`；categories 含 `stages`/`inputs`/`outputs`（consult 可无 agents）
- Produces: 断言脚本 exit 0 当结构合法

- [ ] **Step 1: 写失败断言（先期望 version≥2 与必填字段）**

在 `blend-heart/verification/scripts/assert-bh-dev-assist-capabilities.mjs` 写入：

```js
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const capPath = path.join(ROOT, "modules/bh-dev-assist/capabilities.yaml");
const text = fs.readFileSync(capPath, "utf8");

function fail(m) {
  console.error("FAIL:", m);
  process.exit(1);
}

if (!/^version:\s*2\s*$/m.test(text)) fail("capabilities.yaml must have version: 2");
if (!/one_task_one_system:\s*true/.test(text)) fail("missing defaults.one_task_one_system");
if (!/parallel_allowed:/.test(text) || !/backend/.test(text) || !/frontend/.test(text)) {
  fail("missing parallel_allowed backend/frontend");
}
for (const id of ["research", "design", "backend", "frontend", "gateway_test", "validate", "consult"]) {
  if (!new RegExp(`id:\\s*${id}\\b`).test(text)) fail(`missing category ${id}`);
}
for (const gone of ["analysis-history-agent", "report-agent"]) {
  if (text.includes(gone)) fail(`removed agent still listed: ${gone}`);
}
if (/id:\s*history\b/.test(text) || /id:\s*deliver\b/.test(text)) {
  fail("history/deliver categories must be removed");
}
// required contract fields on coding categories
for (const id of ["research", "design", "backend", "frontend", "validate"]) {
  const block = text.split(new RegExp(`- id:\\s*${id}\\b`))[1]?.split(/\n  - id:/)[0] || "";
  if (!/stages:/.test(block)) fail(`${id}: missing stages`);
  if (!/inputs:/.test(block)) fail(`${id}: missing inputs`);
  if (!/outputs:/.test(block)) fail(`${id}: missing outputs`);
}
console.log("OK: capabilities contract shape");
```

- [ ] **Step 2: 跑脚本确认当前 FAIL**

Run（在 `blend-heart` 下）:

```bash
node verification/scripts/assert-bh-dev-assist-capabilities.mjs
```

Expected: `FAIL: capabilities.yaml must have version: 2`（或同类）

- [ ] **Step 3: 重写 `capabilities.yaml`**

替换为完整内容（与 spec 对齐）：

```yaml
# 派活意图类 → 工人 + I/O 契约（bh-dev-assist）
# stage id 必须 ∈ module.yaml.workflow.stages
# 维护时同步 bh-plan / bh-build / bh-dev-assist 的 permission.task

version: 2

defaults:
  one_task_one_system: true
  parallel_allowed:
    - [backend, frontend]

categories:
  - id: research
    title: 需求澄清 / 摸现状
    summary: 主聊澄清（含历史摸底）；产出 clarify.md
    stages: [intent, plan]
    agents: [requirement-researcher]
    inputs: [topic_dir, system_hints, modifying_existing]
    outputs: [clarify.md]

  - id: design
    title: 写规格（SDD）
    summary: 根据澄清写总/分规格；编码以此为准
    stages: [plan]
    agents: [analysis-agent]
    inputs: [clarify.md, system_ids, base_index]
    outputs: [spec.md, "specs/<system_id>.md"]

  - id: backend
    title: 后端改代码
    summary: 一系统一工；对照规格实现
    stages: [execute]
    agents: [backend-coding-agent]
    inputs: [spec.md, "specs/<system_id>.md", "plans/<system_id>.md", agents_md, system_id]
    outputs: [repo_code, change_notes, short_conclusion]

  - id: frontend
    title: 前端改代码
    summary: 一系统一工；对照规格实现；可与 backend 并行
    stages: [execute]
    agents: [frontend-coding-agent]
    inputs: [spec.md, "specs/<system_id>.md", "plans/<system_id>.md", agents_md, system_id]
    outputs: [repo_code, change_notes, short_conclusion]

  - id: gateway_test
    title: 网关假处理 / 后端单测
    summary: 按待办；gateway optional；unit-test 偏 JUnit
    stages: [execute]
    agents: [gateway-agent, unit-test-agent]
    inputs: [spec.md, "specs/<system_id>.md", system_id]
    outputs: [stub_or_tests, short_conclusion]

  - id: validate
    title: 对照规格验收
    summary: 对照 spec 与验收波
    stages: [verify]
    agents: [validation-agent]
    inputs: [spec.md, specs_dir, plan_acceptance, change_summary]
    outputs: [validation_record, short_conclusion]

  - id: consult
    title: 约定 / 影响咨询
    summary: 不改代码；读栈约定或按需 cross-impact
    stages: [intent, plan, execute]
    agents: []
    notes: base-index / docs/stacks + bh-hourly-cross-impact
```

- [ ] **Step 4: 再跑断言期望 PASS**

```bash
node verification/scripts/assert-bh-dev-assist-capabilities.mjs
```

Expected: `OK: capabilities contract shape`

- [ ] **Step 5: Commit**（仅当用户要求）

```bash
git add blend-heart/modules/bh-dev-assist/capabilities.yaml blend-heart/verification/scripts/assert-bh-dev-assist-capabilities.mjs
git commit -m "$(cat <<'EOF'
feat(bh-dev-assist): add worker I/O contracts to capabilities.yaml

EOF
)"
```

---

### Task 2: 模板 + 开题种子 + module/outline

**Files:**
- Create: `blend-heart/modules/bh-dev-assist/_template/clarify.md`
- Create: `blend-heart/modules/bh-dev-assist/_template/spec.md`
- Create: `blend-heart/modules/bh-dev-assist/_template/specs-system.md`
- Modify: `blend-heart/modules/bh-dev-assist/_template/plan.md`
- Modify: `blend-heart/modules/bh-dev-assist/_template/plans-system.md`
- Modify: `blend-heart/modules/bh-dev-assist/module.yaml`
- Modify: `blend-heart/modules/bh-dev-assist/workflow-outline.md`
- Modify: `blend-heart/modules/bh-dev-assist/README.md`
- Modify: `blend-heart/.opencode/lib/bh-topic-contract-lib.js`（`seedBhDevAssistSkeleton`）

**Interfaces:**
- Consumes: Task 1 capabilities 语义
- Produces: 开题后 topic 目录可有 `clarify.md`、`spec.md`、`specs/<id>.md` 骨架；`artifact_map` 含 spec

- [ ] **Step 1: 新增三份模板**

`clarify.md`：

```markdown
# 需求澄清 · {{topic}}

## 问题与目标

-

## 非目标

-

## 现状 / 历史要点（改已有能力时必填）

-

## 涉及系统 ID

-

## 开放问题（已关闭的划掉）

-

## 人确认

- [ ] 澄清完成，可写规格
```

`spec.md`：

```markdown
# 总规格（SDD）· {{topic}}

> 编码与验收真源。推进与待办见 [plan.md](./plan.md)。

## 范围与非目标

-

## 跨系统契约

-

## 分系统规格

| 系统 ID | 规格 |
|---------|------|
| | [specs/xxx.md](./specs/xxx.md) |

## 验收标准（可测）

-
```

`specs-system.md`：

```markdown
# 分系统规格 · {{system_id}}

> 本仓编码真源。总规格：[../spec.md](../spec.md)

## 行为与边界

-

## 接口 / 数据

-

## 非目标（本系统）

-

## 本系统验收

- [ ]
```

- [ ] **Step 2: 改 `plan.md` 模板**

在「接口 / 契约要点」与「待办」之间（或目标后）增加：

```markdown
## 规格（编码真源）

- 总规格：[spec.md](./spec.md)
- 分规格：`specs/<系统ID>.md`
- 澄清记录：[clarify.md](./clarify.md)
```

「涉及系统」表可增加一列「分规格」指向 `specs/`，或保留分计划列并在说明里写「行为看规格、执行备忘看 plans」。

- [ ] **Step 3: 改 `plans-system.md` 顶部加一句**

```markdown
> 行为定义以 `../specs/{{system_id}}.md` 为准；本页是执行备忘与必读路径。
```

- [ ] **Step 4: 扩展 `seedBhDevAssistSkeleton`**

在 `bh-topic-contract-lib.js` 的 `seedBhDevAssistSkeleton` 中，于写完 `plans/` 之后追加（与写 plan 同样「不存在才写」）：

1. 从 `_template/clarify.md` / `spec.md` 写到 topic 根（替换 `{{topic}}`）。  
2. `fs.mkdirSync(specsDir)`；对每个 `system_id` 用 `specs-system.md` 写 `specs/<id>.md`。  
3. 若改 plan 表要链到 specs，与现有 systems 行生成逻辑一并更新。

- [ ] **Step 5: 更新 `module.yaml`**

- `provides.workers`：去掉 `analysis-history-agent`、`report-agent`。  
- `artifact_map` 追加：`clarify: clarify.md`、`spec: spec.md`、`system_specs: specs/`。  
- `stages` 里 `plan.outputs` 追加 clarify/spec/specs 路径。  
- `execute.notes` 可改为：`一 task 一系统；允许 backend∥frontend；工人禁递归 task`。

- [ ] **Step 6: 更新 `workflow-outline.md` + `README.md`**

outline 必补：

- SDD：规格真源 vs plan 推进。  
- 规划链：researcher 主聊 → clarify → analysis → spec → 人批 → start-work。  
- 删除 report/history；deliver 由 build。  
- FE∥BE；capabilities 契约。  
- 派活菜单仍链到 `capabilities.yaml`。

README 同步一句产物与契约。

- [ ] **Step 7: 手工抽检种子（可选）**

```bash
node scripts/bh-topic-init.mjs --workflow bh-dev-assist --topic sdd-seed-smoke --system-ids demo-a,demo-b
```

Expected: topic 下出现 `clarify.md`、`spec.md`、`specs/demo-a.md`、`specs/demo-b.md`（测完可删该 topic）。

- [ ] **Step 8: Commit**（仅当用户要求）

---

### Task 3: 编排 Agent permission 与纪律文案

**Files:**
- Modify: `blend-heart/.opencode/agents/bh-plan.md`
- Modify: `blend-heart/.opencode/agents/bh-build.md`
- Modify: `blend-heart/.opencode/agents/bh-dev-assist.md`

**Interfaces:**
- Consumes: Task 1 category → agents
- Produces: plan 仅允许 research/design 相关工人；build 允许编码/测/验；双方均无 history/report

- [ ] **Step 1: `bh-plan.md` permission.task**

只 allow：

- `requirement-researcher`
- `analysis-agent`

去掉 `analysis-history-agent`。正文改为：派 researcher 主聊 → 收 `clarify.md` → 派 analysis 写规格 → 落薄 plan → 人批；不写业务实现；读 `capabilities.yaml`。

- [ ] **Step 2: `bh-build.md` permission.task**

Allow：`backend-coding-agent`、`frontend-coding-agent`、`gateway-agent`、`unit-test-agent`、`validation-agent`。  
去掉 history/report。派活表与 capabilities 对齐；写明 FE∥BE、对照规格、deliver 自写 handoff、禁大改规格。

- [ ] **Step 3: `bh-dev-assist.md`**

薄壳 permission 与 plan 对齐（或仅保留会在 intent 用到的工人）；去掉 history。

- [ ] **Step 4: Commit**（仅当用户要求）

---

### Task 4: 重写/删除工人 Agent + WORKER_AGENTS + doctor

**Files:**
- Modify: `blend-heart/.opencode/agents/default-dev-agents/requirement-researcher.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/analysis-agent.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/backend-coding-agent.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/frontend-coding-agent.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/gateway-agent.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/unit-test-agent.md`
- Modify: `blend-heart/.opencode/agents/default-dev-agents/validation-agent.md`
- Delete: `blend-heart/.opencode/agents/default-dev-agents/analysis-history-agent.md`
- Delete: `blend-heart/.opencode/agents/default-dev-agents/report-agent.md`
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/topic-stage-manager.js`（`WORKER_AGENTS`）
- Modify: `blend-heart/plugin/tools/bh-doctor/index.mjs`
- Modify: `blend-heart/verification/scripts/sim-bh-dev-assist-5rounds.mjs`（`next_agent: report-agent` → `validation-agent` 或 `bh-build`）
- Modify: `blend-heart/standards/platform/naming.md`（history/report 行删除或标废弃）

**Interfaces:**
- Consumes: Task 1–2 产物路径名
- Produces: 工人 I/O 与 spec 一致；runtime/doctor 列表无已删工人

- [ ] **Step 1: 重写 `requirement-researcher.md`**

要点（写入文件正文）：

- 主聊澄清；纪律对齐 Superpowers brainstorm：一次一问、先探索再给方案、人确认前不写规格/代码。  
- 改已有能力时摸历史/现状，写入 `clarify.md`。  
- 输出：`clarify.md` + 短结论；不改业务仓；禁再开 task。  
- 完成后交回 `@bh-plan`。

- [ ] **Step 2: 重写 `analysis-agent.md`**

- 输入必读 `clarify.md`。  
- 输出 `spec.md` + `specs/<系统ID>.md`；短结论。  
- 不改业务仓；禁 task。

- [ ] **Step 3: 重写前后端 / gateway / unit-test / validation**

- backend/frontend：必读总/分规格 + 分计划备忘 + 仓 `AGENTS.md`；一系统；短结论。  
- gateway：optional 假处理/桩。  
- unit-test：后端 JUnit（或仓约定）。  
- validation：对照规格与验收波；**不要**再交 report-agent；交回 `@bh-build`。

- [ ] **Step 4: 删除 history/report 两个 md**

- [ ] **Step 5: 更新 `WORKER_AGENTS` 集合**

仅保留：

```js
const WORKER_AGENTS = new Set([
  "requirement-researcher",
  "analysis-agent",
  "backend-coding-agent",
  "frontend-coding-agent",
  "gateway-agent",
  "unit-test-agent",
  "validation-agent",
]);
```

- [ ] **Step 6: doctor 列表与 sim 脚本同步去掉 history/report**

- [ ] **Step 7: 跑校验**

```bash
node verification/scripts/assert-bh-dev-assist-capabilities.mjs
node plugin/tools/bh-doctor/index.mjs
```

Expected: capabilities OK；doctor 绿（或仅剩与本改动无关的既有问题——若有，记在 PR 说明，不借机大扫除）。

- [ ] **Step 8: Commit**（仅当用户要求）

---

## Spec coverage (self-review)

| Spec 要求 | Task |
|-----------|------|
| capabilities 契约 + parallel | Task 1 |
| 删 history/report 类别与工人 | Task 1, 4 |
| clarify/spec/specs 产物 + 模板种子 | Task 2 |
| module/outline 兼容追加 | Task 2 |
| plan/build 编排纪律与 permission | Task 3 |
| researcher brainstorm / analysis 规格 / 码农认规格 | Task 4 |
| FE∥BE、一 task 一系统 | Task 1 defaults + Task 3 文案 |
| 不做硬路由 / Slice A 无 runtime 校验 | Global Constraints（无 Task 实现校验） |

**Placeholder scan:** 无 TBD。  
**Slice B** 未纳入本 plan（符合 spec Non-Goals / 分期）。

---

## Execution handoff

Plan 已保存到 `design-blend-heart/plans/2026-07-20-bh-dev-assist-sdd-worker-contracts-slice-a.md`。

**两种执行方式：**

1. **Subagent-Driven（推荐）** — 每 Task 新开子代理，Task 间复查  
2. **Inline Execution** — 本会话按 executing-plans 连续做，设检查点  

选哪个？
