# 迭代 B · registry 层（toolsets + capabilities INDEX）

> 状态：**完成** · 2026-07-27  
> 对齐：架构 §3 · §5.11 序 1–4

## 交付

| 项 | 路径 |
|----|------|
| toolset 定义 | `registry/toolsets.yaml` |
| 能力 INDEX | `registry/capabilities-index.yaml`（map 格式，兼容解析器） |
| 读取/校验 | `.opencode/lib/bh-registry-lib.js` |
| LoadResult.tools | `resolveToolsets()` → `toolsets_detail` |
| doctor | 校验 INDEX 与 packs/skills/tools 路径 |
| 测试 | `verification/scripts/test-registry-index.mjs` |
| P8 批跑表 | ~~`registry/batch-jobs.yaml`~~ → **2026-07-30 已删**，待重设计 |

## 纪律

- INDEX **v2**：只登记 **团队 Tools**（`team_tools`）；不替代 `packs.yaml` 挂载真源
- Pack / `common_skills` / Pack skills / doc-index 路径由 doctor 从真源推导校验
- 列表型 YAML 避免 list-of-objects（`parsePackYaml` 限制）
- 基座 Tools 不进 INDEX；宿主钩子不进 INDEX（运行时见 `control/runtime` + 插件）

## 验证

```bash
node verification/scripts/test-registry-index.mjs
node tools/bh-doctor/index.mjs --json
```

## 迭代 C

→ [`2026-07-27-迭代C-P8-gates.md`](./2026-07-27-迭代C-P8-gates.md) ✅
