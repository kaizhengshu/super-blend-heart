# Lessons 回流

> 治理层：结案反馈如何变成团队资产。灵感来自「主契约越用越聪明」，真源是本仓 Git 中的 `docs/` / `standards/`。

## 来源

- 结案 `feedback.md`（或 Pack 等价文件）
- 试点笔记、复盘会决议

## 分流

| 类型 | 处置 |
|------|------|
| 一次性、不可复用 | 留在该 topic 反馈即可 |
| 可复用的踩坑 | 写入 `docs/pitfalls/`（目录不存在则**首篇创建**该目录与文件） |
| 应成为红线/必守 | 升格到 `standards/dev/` 或 `standards/platform/`，走 [`../platform/maintenance.md`](../platform/maintenance.md) |

## 纪律

1. 不把单个业务仓的实现细节写进底座，除非已抽象为跨仓约定。
2. 升格规范须可执行（人/Agent 能判断遵没遵守），避免空话。
3. Pack 内部阶段细节变更 **不属于** 本文；那是 Pack 模块自己的变更。
4. 回流后若影响开题字段或门禁 ID，须同步 [`pack-routing.md`](./pack-routing.md) / [`../platform/gates.md`](../platform/gates.md)。
5. 新增可复用能力时遵守 [`../platform/co-building.md`](../platform/co-building.md)（先搜后建）。
