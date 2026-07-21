# Topic 契约硬化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让每个 Pack topic 的目录名、`task-topic.md` frontmatter、当前 `active_pack` 三者可脚本校验，开题/结案不靠模型口说。

**Architecture:** 规范定契约 → Node 脚本 `init`/`check`/`lock` 执行 → `bh-doctor` 与结案钩子调用脚本 → Agent 只调脚本、不手写 YAML。产物仍在 `../design-docs/<pack-root>/`。

**Tech Stack:** Node ESM（对齐现有 `plugin/tools/bh-doctor`、`bh-pack-mount-lib`）、`packs.yaml` / `user.yaml` / `project_map.md` 只读解析。

## Global Constraints

- 不改 OpenCode 宿主；硬化全在 blend-heart 脚本 + 规范。
- `chat` Pack：允许无 topic 或仅 optional check（`--require-contract=false` 默认对 chat）。
- 目录名 **等于** frontmatter `topic` 字符串（允许中文；禁止 `/ \ : * ? " < > |`）。
- 同一 topic 中途改 `workflow`：check 失败；需新 topic 或新 session。
- 脚本零 LLM、可进 CI；Agent 调用脚本即可，避免烧 token 校验。

---

## 0. 契约（先锁死，后写码）

### 0.1 必选落盘形状

```
../design-docs/<pack.output 末段>/
  <topic>/                 # 目录名 === frontmatter.topic
    task-topic.md               # 唯一契约文件（YAML frontmatter + 短标题）
    …其余产物（design.md 等）
```

`packs.yaml` 的 `output` 即 Pack 唯一根（相对 blend-heart），例如：

| workflow | output → 绝对 topic 父目录 |
|----------|---------------------------|
| chat | `../design-docs/chat` |
| dev-orch | `../design-docs/dev-orch` |
| bmad | `../design-docs/bmad-output` |
| superpowers | `../design-docs/superpowers` |

### 0.2 `task-topic.md` 最小 schema（机器可解析）

```yaml
---
workflow: dev-orch          # 必填；∈ packs.yaml
topic: 商品规格查询接口        # 必填；=== 目录名
system_ids:                 # 建议；每个 id ∈ project_map
  - mall-meta
mode: new                   # new | modify
intensity: full             # express | full
sensitivity: normal         # normal | gated
contract_version: 1         # 新增；脚本识别
locked: true                # init 后默认 true；改 workflow 须 --force 解锁（审计）
---

# <topic>
```

### 0.3 校验规则（check 退出码）

| 规则 ID | 条件 | 失败时 |
|---------|------|--------|
| T01 | topic 目录存在且在对应 Pack output 下 | exit 2 |
| T02 | 存在 `task-topic.md` 且可解析 frontmatter | exit 2 |
| T03 | `topic` === 目录 basename | exit 2 |
| T04 | `workflow` ∈ packs.yaml | exit 2 |
| T05 | `workflow` 与父 Pack 根一致（由路径反查） | exit 2 |
| T06 | 若 `--expect-active`：`workflow` === `user.active_pack` | exit 2 |
| T07 | `mode`/`intensity`/`sensitivity` 枚举合法 | exit 2 |
| T08 | `system_ids[*]` ⊆ project_map（有列表时） | exit 2 |
| T09 | `locked: true` 时禁止与磁盘上已存 `workflow` 不一致（改文件对比） | exit 2 |
| T10 | 结案模式 `--audit`：对照 delivery-audit 可脚本化子集（见下） | exit 2 |

结案可脚本化子集（`--audit`）：T01–T08 + 产物均在 Pack 根下（扫 topic 外软链/绝对路径引用可选，V1 只扫「文件是否都在 topic 目录内」）。

### 0.4 闭环流程（人 + Agent + 脚本）

```mermaid
flowchart LR
  A[开题选 Pack] --> B[bh-topic-init]
  B --> C[写产物]
  C --> D[bh-topic-check]
  D -->|fail| C
  D -->|ok| E{结案?}
  E -->|是| F[bh-topic-check --audit]
  F -->|ok| G[delivery-audit 其余人项]
```

1. Welcome：**续跑**（`c1`… / `task_id`，按 mtime 倒序）或**新开** Pack（`0`–`3`）→ reload + 切 Agent。  
2. **开题登记**：`node scripts/bh-topic-init.mjs --workflow <id> --topic <名> [--system-ids a,b]` → 建目录 + `task-topic.md`。  
3. 作业中：Agent **禁止**手改 `workflow`/`topic`；改需求则新建 topic。  
4. 阶段门 / 结案前：`node scripts/bh-topic-check.mjs --topic <名> [--workflow <id>] [--expect-active] [--audit]`。  
5. `bh-doctor`：扫各 Pack 根下所有 topic，跑 check（chat 可 skip）。  
6. 人勾 `delivery-audit` 里脚本盖不住的项（人批、验证摘要等）。

---

## Task 1: 共享解析库（给脚本复用）

**Files:**
- Create: `blend-heart/.opencode/lib/bh-topic-contract-lib.js`
- Test: `blend-heart/verification/scripts/test-topic-contract.mjs`

- [ ] 实现：`loadPackOutputs(root)`（读 packs.yaml → workflow→abs output）
- [ ] 实现：`parseIndexFrontmatter(text)`（复用/抽离 mount-lib 的简单 YAML 或最小 frontmatter 解析）
- [ ] 实现：`resolveTopicDir(root, workflow, topic)` / `inferWorkflowFromPath(absTopicDir)`
- [ ] 实现：`checkTopic(root, { topic, workflow?, expectActive?, audit? }) → { ok, errors[] }`
- [ ] 实现：`initTopic(root, opts) → { dir, created }`（已存在且 locked 则拒绝，除非 `--force`）
- [ ] 写 `test-topic-contract.mjs`：用临时目录 fixture 覆盖 T03/T05/T06
- [ ] 跑通：`node verification/scripts/test-topic-contract.mjs`

---

## Task 2: CLI — init / check

**Files:**
- Create: `blend-heart/scripts/bh-topic-init.mjs`
- Create: `blend-heart/scripts/bh-topic-check.mjs`

- [ ] `bh-topic-init.mjs`：参数 `--workflow` `--topic` `--system-ids` `--mode` `--intensity` `--sensitivity`；stdout 打印建好的相对路径
- [ ] `bh-topic-check.mjs`：`--topic` 必填，或 `--all` 扫全部 Pack 根；`--json` 输出机器可读
- [ ] 退出码：0 通过；2 契约失败；1 用法/IO 错误
- [ ] 手工跑：
  - `node scripts/bh-topic-init.mjs --workflow dev-orch --topic _fixture-topic-x --system-ids mall-meta`
  - `node scripts/bh-topic-check.mjs --topic _fixture-topic-x --expect-active`
  - 故意改目录名或 workflow → 必须 exit 2
  - 清理 fixture

---

## Task 3: 接入 doctor + 规范改写

**Files:**
- Modify: `blend-heart/plugin/tools/bh-doctor/index.mjs`
- Modify: `blend-heart/standards/dev/task-frontmatter.md`
- Modify: `blend-heart/standards/dev/paths.md`
- Modify: `blend-heart/standards/dev/delivery-audit.md`
- Modify: `blend-heart/standards/dev/README.md`
- Modify: `blend-heart/docs/howto/切换-Method-Pack.md`（或新建 `docs/howto/开题登记-topic.md` 短 howto）

- [ ] doctor：对每个非 chat（或全部）Pack output 下一级目录跑 `checkTopic`；失败 `fail(...)`
- [ ] `task-frontmatter.md` 改为：契约说明 + **必须用脚本 init** + 指向 check 命令；删除「只靠 Agent 手写」暗示
- [ ] `paths.md`：写明必有 `task-topic.md`；目录名 === topic
- [ ] `delivery-audit` #1/#2/#4/#5：注明「脚本 `bh-topic-check --audit` 已覆盖 / 未覆盖」
- [ ] 短 howto：开题三步（选 Pack → init → 干活 → check）

---

## Task 4: Agent / 模块提示（省 token）

**Files:**
- Modify: `blend-heart/.opencode/agents/dev-coordinator.md`
- Modify: `blend-heart/.opencode/agents/bh-bmad.md`
- Modify: `blend-heart/.opencode/agents/bh-superpowers.md`
- Modify: `blend-heart/.opencode/agents/bh-chat.md`（注明 chat 可不建 topic；若建则同样 init）
- Modify: `blend-heart/modules/dev-orch/workflow-outline.md`（S1 开题：先跑 init）

- [ ] 各流程入口 Agent 增加固定三行（勿长文）：
  1. 新 topic：先 `node scripts/bh-topic-init.mjs ...`，勿手写 frontmatter  
  2. 阶段门/结案前：`node scripts/bh-topic-check.mjs --topic … [--audit]`  
  3. 禁止改 `task-topic.md` 的 `workflow`/`topic`
- [ ] chat：小改可不建；若落盘到 `design-docs/chat/<topic>` 则同样走脚本

---

## Task 5: 存量迁移（一次性脚本）

**Files:**
- Create: `blend-heart/scripts/bh-topic-migrate.mjs`

- [ ] 扫描 `design-docs/**` 下无 `task-topic.md` 的 topic 目录
- [ ] 按父目录推断 workflow；`--topic` 用目录名；缺省 `system_ids: []`、`locked: false` 以便人补
- [ ] dry-run 默认；`--write` 才落盘
- [ ] 存量若仍是 `index.md`：改名为 `task-topic.md`，并补 `contract_version` / `locked`（若缺）
- [ ] 跑 dry-run 输出清单；人工确认后 `--write`；再 `bh-topic-check --all`

---

## Task 6: 验收夹具对齐（L1）

**Files:**
- Modify: `blend-heart/docs/ops/验收体系计划.md`（L1 勾「脚本已落地」）
- Optional: `test-blend-heart` 或 `verification/scenarios/` 加一条「init→篡改→check fail」

- [ ] 文档标明 L1 流程契约门 = `bh-topic-check`（非 LLM）
- [ ] 最小场景脚本或文档步骤可重复执行

---

## 非目标（本轮不做）

- 不在 OpenCode 插件里每条消息解析 frontmatter（贵、脆）。
- 不强制中文 topic 改成 kebab-case slug（保持「目录名 === topic」）。
- 不自动改 `user.active_pack`（仍走 welcome / apply-pack-route）。
- 不把 delivery-audit 12 项全部自动化（人批/验证摘要仍人工）。

---

## 成功标准

1. 新 topic 只能通过 `bh-topic-init` 合法创建（或 migrate）。  
2. `bh-topic-check --all` 在干净契约下 exit 0；篡改目录名/`workflow` 必 fail。  
3. `bh-doctor` 失败能指出哪个 topic 哪条规则。  
4. Agent 提示只引用命令，不再让模型「生成一段 YAML 保证合法」。  
5. 存量至少 dry-run 清单一份；核心 topic 补齐后 check 绿。

---

## 建议落地顺序

Task 1 → 2 → 3 → 4 → 5 → 6。  
每 Task 结束：跑对应 node 命令；不要只改文档。
