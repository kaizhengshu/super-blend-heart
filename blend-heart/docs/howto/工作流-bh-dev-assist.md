# 工作流：bh-dev-assist



主路径：**意图 → 澄清 → 规格 → 薄计划 → 批准 → `/bh-dev-assist-start-work` → 按系统干 → 验收**。  

真源：[`packs/bh-dev-assist/workflow-outline.md`](../../packs/bh-dev-assist/workflow-outline.md)。



| 用途 | 看 |

|------|-----|

| 开题 | `@bh-welcome` → **`1`** |

| topic 脚本 | [`开题与续跑.md`](./开题与续跑.md) |

| 约定与地图 | [`doc-index.yaml`](../../registry/doc-index.yaml) |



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



1. 对齐意图（系统 ID、非目标、红线）—— **bh-plan**（`align`）  

2. 澄清 → 规格 → 薄计划（仍属 **`plan` 阶段**）：researcher → `clarify.md`；analysis → `spec.md` + `specs/`；再落可勾选 `plan.md` / `plans/`  

3. 人批准（计划 **且** 规格）→ `stage=approved`  

   - 自检：`node tools/topic/bh-topic-gate.mjs --topic <题> --stage approve`  

   - 开工前：`node tools/topic/bh-topic-gate.mjs --topic <题> --stage start`  

4. **`/bh-dev-assist-start-work`** → **bh-build**（或 `bh_runtime_start_work`）进入 `execute`  

5. 一系统一工推进；验收波（`verify`）过后再收口（`deliver`）  



命令：`/bh-update-topic-progress`。运行时：`bh-dev-runtime` 插件。



## 弱催办（默认关）

跨 Pack 共用。**挂不挂**与**怎么催**分工：

1. **挂不挂** — `registry/system-capabilities.yaml` default ⊕ `packs/<id>/system-capabilities.yaml` → `weak_continuation`
2. **怎么催** — `control/continuation/continuation.yaml`（次数 / 冷却 / incomplete / 文案）；Pack 可另写 `packs/<id>/continuation.yaml` 只盖 `nudge.message` / `nudge.agent`

未完成信号默认看会话 **open todos**（不是 plan.md）。

- 停：工具 `bh_continuation_stop`
- 再开工 / 真人发言（若 `clear_on_user_message`）：解除 stop
- 防循环：ready（busy 后才催）· 防抖 · 冷却 · 次数顶 · auto 催办不能 reset

旧字段 `runtime.continuation.enabled` 映射为「挂」覆盖（迁移期兼容）。

验证：`node verification/scripts/test-continuation-should-nudge.mjs`
改后**新开 session** 生效。

## 简单小改



对齐意图后可直接改；建议仍留几条待办方便交接。



## 配置

共用能力：[`packs/bh-dev-assist/system-capabilities.yaml`](../../packs/bh-dev-assist/system-capabilities.yaml)。  
弱催办见 `control/continuation/continuation.yaml`；压缩保全见 `control/compaction-preserve/`。  
门禁 / 开工纪律由提示词约束。



## 体检



```bash

node tools/bh-doctor/index.mjs

node tools/bh-doctor/index.mjs --json   # CI：exit 0 绿 / 1 错 / 2 仅警告

```



## 压缩保全

**挂不挂**：`compaction_preserve`（`registry/system-capabilities.yaml` ⊕ `packs/*/system-capabilities.yaml`）。  
**怎么恢复**：`control/compaction-preserve/`（本机）⊕ Pack 可选 overlay。由 `bh-dev-runtime` 装配。

1. **压缩前** `experimental.session.compacting`：按配置把 stage / 未勾待办等注入压缩 prompt。  
2. **压缩后** `experimental.compaction.autocontinue`：切回 `bh-plan`/`bh-build`，并按 `read_in_order` + `resume_hint` 提示先读盘再继续。

详见 `control/compaction-preserve/README.md`。


