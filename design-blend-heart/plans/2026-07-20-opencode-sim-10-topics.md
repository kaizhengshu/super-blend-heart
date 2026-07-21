# OpenCode 全流程模拟 · 10 个跨系统新需求

**Status:** ✅ 多 Pack 重跑完成（2026-07-20-multipack）· 10/10 check OK

**Goal:** 不写业务仓代码；每轮切换 Pack（chat / bmad / dev-orch / superpowers），走契约+形态产物，复盘底座。

**跑法:** `cd blend-heart && node verification/scripts/sim-opencode-10-topics.mjs`

**Pack 分布:** chat×2 · bmad×3 · dev-orch×2 · superpowers×3

**产物根:**
- 题：`design-docs/{chat|dev-orch|bmad-output|superpowers}/sim-<NN>-<slug>/`
- 复盘/总评：`design-docs/_sim-runs/2026-07-20-multipack/`

**每轮:** `applyPackRoute(pack)` → topic-init → Pack 形态产物桩 → topic-check --expect-active → 复盘
