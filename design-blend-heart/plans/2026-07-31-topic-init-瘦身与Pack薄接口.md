# topic-init 瘦身与 Pack 薄接口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 最小契约 + `pack_id` + 可选 `topic-init.yaml` seed；硬切去掉 workflow/intensity；gates 删除；结案四条薄清单。

**Architecture:** `initTopic` 写契约后调用通用 `runPackTopicInit`；无 Pack 名分支；无旧字段兼容层。

**Tech Stack:** Node ESM · parsePackYaml/loadYaml · verification scripts

**Spec:** [`../specs/2026-07-31-topic-init-瘦身与Pack薄接口-设计.md`](../specs/2026-07-31-topic-init-瘦身与Pack薄接口-设计.md)（含 grilling §0）

## Global Constraints

- 禁止 `seedBhDevAssist*` / Pack 名分支 / `workflow` 读写兼容
- 契约必填：`task_id` · `pack_id` · `topic` · `contract_version` · `locked`；可选 `system_ids`
- 禁止契约字段：`workflow` · `mode` · `intensity` · `sensitivity`
- CLI 仅 `--pack`（无 `--workflow` 别名）
- 删除 `standards/platform/gates.md`；**重写**（非删除）`delivery-audit.md` 为四条
- seed：`inject_blocks`（锚点+row），非内置 systems_plan 正则
- `merge_status` 只合并 pack_id/topic/task_id（+ systems/active_system）
- 不改 plugin[]；不自动 git commit

---

## File map

| 路径 | 职责 |
|------|------|
| `.opencode/lib/bh-topic-init-seed-lib.js` | 新建：yaml seed 引擎 |
| `.opencode/lib/bh-topic-contract-lib.js` | pack_id、最小/可选字段、去 T07、硬切、调 seed |
| `tools/topic/bh-topic-*.mjs` | CLI `--pack` |
| `packs/bh-dev-assist/topic-init.yaml` + `_template/*` | assist 配置与锚点 |
| `standards/platform/gates.md` | **删除** |
| `standards/dev/delivery-audit.md` | **重写**四条 |
| `standards/**` · howto · sim | 硬切清理 |

---

### Task 1: Seed 引擎 + 契约测试（TDD）

**Files:**
- Create: `blend-heart/.opencode/lib/bh-topic-init-seed-lib.js`
- Modify: `blend-heart/verification/scripts/test-topic-contract.mjs`
- Modify: `blend-heart/.opencode/lib/bh-topic-contract-lib.js`

**Interfaces:**
- `runPackTopicInit(root, packId, topicDir, meta, { system_ids? }) → { seeded, warnings }`
- `initTopic(root, { pack_id, topic, system_ids?, summary?, force? })`

- [ ] **Step 1: 改写测试（硬切）**
  - 新契约无 `workflow`/`intensity`/`mode`；有 `--system_ids` 时契约含 `system_ids`
  - demo-pack + topic-init + 锚点模板：seeded 正确
  - 无 yaml → seeded `[]`
  - 契约写 `workflow` 或缺 `pack_id` → check **失败**（不兼容）
  - `pack_id` 与路径不一致 → T05 失败

- [ ] **Step 2: 跑测见红**

```bash
cd blend-heart && node verification/scripts/test-topic-contract.mjs
```

- [ ] **Step 3: 实现 seed lib**（once / per_system / inject_blocks / merge_status 按 spec §5）
- [ ] **Step 4: 改 initTopic**；删除 `seedBhDevAssistSkeleton`；去掉 INTENSITIES/T07/workflow 兼容
- [ ] **Step 5: 测绿**

---

### Task 2: CLI + check/migrate 文案

**Files:** `bh-topic-init.mjs` · `bh-topic-check.mjs` · `bh-topic-migrate.mjs` · `tools/topic/README.md`

- [ ] **Step 1:** init 仅 `--pack`；去掉 mode/intensity/sensitivity/workflow
- [ ] **Step 2:** check/migrate 参数与错误文案全面 `pack_id`；migrate 不再回填旧字段
- [ ] **Step 3:** 跑 `test-topic-contract.mjs`

---

### Task 3: assist topic-init + 模板锚点

**Files:**
- Create: `packs/bh-dev-assist/topic-init.yaml`
- Modify: `_template/plan.md` · `spec.md`（加入 `<!-- bh-topic-init:systems -->` 锚点）
- Modify: `_template/agent_status.json`（`pack_id`；保留模板内 `stage`）
- Modify: Pack README；可选 `_template/topic-init.yaml.example`

- [ ] **Step 1–2:** 配置与模板
- [ ] **Step 3:** 冒烟 init 后删 `_plan-smoke`

```bash
cd blend-heart && node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic _plan-smoke --system-ids mall-meta --summary smoke
```

---

### Task 4: standards / howto

- [ ] **Step 1:** 删除 `gates.md`
- [ ] **Step 2:** 重写 `delivery-audit.md`（四条）；重写 `task-frontmatter.md`
- [ ] **Step 3:** 清 pack-routing / isolation / extensibility / design-phase / README / howto / java 协作等死链与 intensity/workflow
- [ ] **Step 4:**

```bash
cd blend-heart && rg -n "gates\.md|intensity:|sensitivity:|workflow:" --glob "*.md" standards docs packs AGENTS.md
```

（允许无关业务用语；禁止链已删 gates；契约样例禁止 workflow）

---

### Task 5: 调用方与 sim 硬切

- [ ] **Step 1:** `rg` `workflow`/`intensity`/`initTopic(` 于 blend-heart（排除 vendor）
- [ ] **Step 2:** 全改 `pack_id`；删旧入参
- [ ] **Step 3:**

```bash
cd blend-heart && node verification/scripts/test-topic-contract.mjs
cd blend-heart && node verification/scripts/test-continue-topic-branches.mjs
cd blend-heart && node verification/scripts/sim-bh-dev-assist-cross-system-io.mjs
```

修到绿。

---

### Task 6: 验收

- [ ] `rg seedBhDevAssist|modules/bh-dev-assist` → 无
- [ ] `rg workflow` 于 contract-lib/init CLI → 无（除历史注释若必要则删）
- [ ] spec §7 清单勾完；向用户汇报；**不**自动 commit

---

## Execution note

**已执行完毕（2026-07-31）。** 验收：test-topic-contract ✅ · continue-branches 390/390 ✅ · cross-system-io ✅ · gates.md 已删 · delivery-audit 四条 · assist topic-init 已挂。
