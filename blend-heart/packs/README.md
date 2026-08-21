# packs/

**L2 工作方式 · 内容层**（Method Pack 的「怎么做」盒子）。

> **两层模型（冻结）**  
> - **登记层**：[`registry/packs.yaml`](../registry/packs.yaml) — 开题、挂载、产物根、技能路径  
> - **内容层**：本目录 `packs/<id>/` — README、doc-index、模板、自用 references  
> 详设：`design-blend-heart/specs/2026-07-28-pack层-登记与内容二分-设计.md`

## 形状（平铺）

```text
packs/<id>/
  README.md           # 必选
  doc-index.yaml      # 必选（可无 entries）
  system-capabilities.yaml  # 推荐：加载哪些系统基础能力
  compaction-preserve.yaml  # 推荐：压缩保全（系统提示 AI 按序 read）
  references/         # 推荐：自用内容；底座不扫描
  workflow-outline.md # 可选：有阶段时
  artifact-seed.yaml  # 可选：Pack 产物 seed（底座建 task-topic 后执行）
  welcome-after.md    # 可选：选 Pack 后追加口播；路径由 registry/packs.yaml 的 welcome_after 指定
  system-nudge.md     # 可选：Pack 叠加系统提示 → input.system；路径由 pack_system_nudge 指定
  dispatch.yaml       # 可选：有派工时
  _template/          # 可选：题内骨架
```

开题可选 Pack **一级一个**；不做嵌套子 Pack。子目录要进发现表须写入该 Pack 的 `doc-index.yaml`。

## 现有目录

| 目录 | 说明 |
|------|------|
| `bh-dev-assist/` | 默认流程 Pack（outline · dispatch · 模板） |
| `chat/` | 轻量无阶段 |
| `bmad/` · `superpowers/` | vendor 投影接入壳；技能在 `skills/pack/` |
| `_template/` | 脚手架（拷贝起点） |

**不是 Pack：** [`docs/stacks/`](../docs/stacks/) — 经 doc-index 按需读。

**维护：** [`docs/howto/新增-Pack.md`](../docs/howto/新增-Pack.md)
