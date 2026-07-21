# 全 Pack 稳定性模拟 · 2026-07-21-allpacks-stability-12

平均分：**17.8** / 20

topic-check 全过：**是**

Pack 往返切换：**稳定**

## Pack 覆盖（各 3 题）

```json
{
  "chat": 3,
  "bh-dev-assist": 3,
  "bmad": 3,
  "superpowers": 3
}
```

## 挂载矩阵

| Pack | ok | skillPaths |
|------|----|------------|
| chat | true | 1 |
| bh-dev-assist | true | 1 |
| bmad | true | 2 |
| superpowers | true | 2 |

## 每轮

| # | Pack | 题 | 分 | check |
|---|------|----|----|-------|
| 1 | chat | 类目显示名小改 | 17/20 | OK |
| 2 | chat | 库存不足文案微调 | 17/20 | OK |
| 3 | chat | 列表一次拉商品与可售库存 | 17/20 | OK |
| 4 | bh-dev-assist | 低库存横幅（默认 Pack 全流程） | 20/20 | OK |
| 5 | bh-dev-assist | 新建商品初始化库存 | 20/20 | OK |
| 6 | bh-dev-assist | 商品-库存对账视图 | 20/20 | OK |
| 7 | bmad | 品牌 CRUD 契约对齐 | 17/20 | OK |
| 8 | bmad | 删商品级联清库存 | 17/20 | OK |
| 9 | bmad | 类目树编辑与后端持久化 | 17/20 | OK |
| 10 | superpowers | 库存批量调整 | 17/20 | OK |
| 11 | superpowers | 详情页实时库存 | 17/20 | OK |
| 12 | superpowers | SKU 可售状态聚合 | 17/20 | OK |

## 稳定性结论

- 路由 / 挂载 / 开题契约 / 形态产物生成在本轮全部通过。

## 需关注

- #1 chat 类目显示名小改 17/20
- #2 chat 库存不足文案微调 17/20
- #3 chat 列表一次拉商品与可售库存 17/20
- #7 bmad 品牌 CRUD 契约对齐 17/20
- #8 bmad 删商品级联清库存 17/20
- #9 bmad 类目树编辑与后端持久化 17/20
- #10 superpowers 库存批量调整 17/20
- #11 superpowers 详情页实时库存 17/20
- #12 superpowers SKU 可售状态聚合 17/20

## 生成效果观察

- **chat**：轻量纪要 + 跨三仓升级提示。
- **bh-dev-assist**：SDD 全套（clarify/spec/plan/派活/验收/交接）+ stage=done。
- **bmad**：prd/architecture/epics/stories 文档链。
- **superpowers**：clarifying/design-plan/tasks/verification。

产物根：`design-docs/_sim-runs/2026-07-21-allpacks-stability-12/` + 各 Pack output 下 `stab-*` topic。
