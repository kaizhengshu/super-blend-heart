# OpenCode 全流程模拟 · 10 题 FE↔BE × 全 Pack（SDD）

**Status:** ✅ 完成（2026-07-21-febe-sdd-multipack）· 10/10 `topic-check` OK

**Goal:** 用本机 `project_map` 真实系统 ID，覆盖 `packs.yaml` 全部 Pack；默认 Pack 走满 SDD；每轮评分；落地提示词/结构优化。

**跑法:**

```bash
cd blend-heart && node verification/scripts/sim-opencode-10-febe-sdd.mjs
```

**Pack 分布:** chat×2 · bh-dev-assist×4 · bmad×2 · superpowers×2  

**系统:** `mall-admin`(FE) + `mallgoods`/`mallstock`(BE) — 来自本机 project_map  

**产物:** `design-docs/_sim-runs/2026-07-21-febe-sdd-multipack/`  

**旧脚本:** `sim-opencode-10-topics.mjs` / `sim-bh-dev-assist-5rounds.mjs` 已 deprecate。
