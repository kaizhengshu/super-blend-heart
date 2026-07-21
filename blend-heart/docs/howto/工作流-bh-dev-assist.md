# 工作流：bh-dev-assist

主路径：**意图 → 澄清 → 规格 → 薄计划 → 批准 → `/bh-start-work` → 按系统干 → 验收**。  
真源：[`modules/bh-dev-assist/workflow-outline.md`](../../modules/bh-dev-assist/workflow-outline.md)。

| 用途 | 看 |
|------|-----|
| 开题 | `@bh-welcome` → **`1`** |
| 怎么做 | 上表 workflow-outline |
| 约定与地图 | [`base-index.yaml`](../../config/base-index.yaml) |

入口：`@bh-dev-assist`（薄壳）→ `@bh-plan` / `@bh-build`。上手：[`上手.md`](./上手.md)。

## FE↔BE 跨仓怎么选 Pack

| 情况 | 选 |
|------|----|
| 单仓几行 / 问答 | `0` chat |
| **FE + BE（或多仓）要交接、可验收** | **`1` bh-dev-assist（默认）** |
| 要从需求梳到落地、文档角色多 | `2` BMAD |
| 先想清楚再小步做（试验） | `3` Superpowers |

≥3 个 system_id 仍停在 chat 时，`bh-chat` 会提示改选 `1`。

## 跨系统（推荐）

1. 对齐意图（系统 ID、非目标、红线）——在 **bh-plan**（`align`）  
2. 澄清 → 规格 → 薄计划（仍属 **`plan` 阶段**）：researcher → `clarify.md`；analysis → `spec.md` + `specs/`；再落可勾选 `plan.md` / `plans/`  
3. 人批准（计划 **且** 规格）→ `stage=approved`  
   - 自检：`node scripts/bh-topic-gate.mjs --topic <题> --stage approve`  
   - 开工前：`node scripts/bh-topic-gate.mjs --topic <题> --stage start`  
4. **`/bh-start-work`** → **bh-build**（或 `bh_runtime_start_work`）进入 `execute`  
5. 一系统一工推进；验收波（`verify`）过后再收口（`deliver`）  

命令：`/bh-stop` · `/bh-handoff`。运行时：`bh-dev-runtime` 插件。

## 弱续跑（切片②，默认关）

在 [`bh-dev-assist.yaml`](../../config/bh-dev-assist.yaml) 打开：

```yaml
runtime:
  continuation:
    enabled: true
```

效果：`stage` 为 `execute`/`verify` 且 `plan.md` 仍有未勾 `- [ ]` 时，会话 `idle` 会短提醒继续（有去抖与冷却）。  
停：永远打 **`/bh-stop`**（会调 `bh_runtime_stop`）。

## 后台子会话（切片③，默认关）

```yaml
runtime:
  background:
    enabled: true
```

工具：`bh_runtime_bg_launch` / `bh_runtime_bg_status` / `bh_runtime_bg_cancel`。  
完成后会 **parent-wake** 注入父会话；有活跃后台或待唤醒时 **禁止纯 `sleep N` 空等**。  
日常一工一系统仍优先薄委托 `task`；Background 用于可并行的调研/只读子任务。

## 简单小改

对齐意图后可直接改；建议仍留几条待办方便交接。

## 配置

只改 [`config/bh-dev-assist.yaml`](../../config/bh-dev-assist.yaml)。

## 体检

```bash
node plugin/tools/bh-doctor/index.mjs
node plugin/tools/bh-doctor/index.mjs --json   # CI：exit 0 绿 / 1 错 / 2 仅警告
```

会查：重复 plugin、HOST_PLUGINS 是否齐全、`skills.paths` 与 `resolveMount` 是否一致。

## 压缩保全

`features.compaction_preserve`（默认开）由 `bh-dev-runtime` 处理：

1. **压缩前** `experimental.session.compacting`：写 `compaction-checkpoint.json`，并向压缩 prompt 注入 stage / 未勾待办。  
2. **压缩后** `experimental.compaction.autocontinue`（及 `session.compacted` 备份）：切回 `bh-plan`/`bh-build`，并注入 **恢复提示**（禁止编造已删聊天，先读盘再继续）。有冷却，防连打。
