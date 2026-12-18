# 融融宝箱工具箱

独立的预设工具目录与确定性查询；查询不调用模型、不写个人或跑批状态。

- `registry.mjs`：工具 ID、标题、说明、分组及类型。
- `queries.mjs`：查询实现与现有数据读取。
- `format.mjs`：动态文本编码、北京时间及安全本地详情路由。
- `index.mjs`：校验、执行与统一快照结果。
- `../routes.mjs`：继承个人 API 防护的薄路由。

新增 query：在登记中添加唯一 ID，再在 `queryHandlers` 添加同名函数，返回 `{ body, actions? }`。动态信息先用 `markdownText` 编码，动作路径只能是明确的本地路由；详情入口须确认记录仍存在。不得添加任意 Shell、提示词或路径参数。

新增 form：登记 `kind: 'form'` 及已有前端表单类型。表单工具不会通过查询执行端点保存信息；提交继续走原个人 API。新增表单类型需同步前端映射。

本轮有 5 个 query 与 3 个 form。查询只展示有来源的快照，工作小结为近 168 小时草稿；执行索引最多 500 条且不扫描归档。个人事项与 BH 执行各自保留现有真源。

验证（仓库根，Node）：

```bat
node blend-heart/verification/scripts/test-rongrong-toolbox.mjs
```

完整设计见 `design-blend-heart/specs/2026-12-15-融融宝箱工具箱-设计.md`。
