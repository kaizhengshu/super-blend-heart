# 工作区说明

| 路径 | 角色 |
|------|------|
| **`blend-heart/`** | 底座（运行时；被测） |
| **`design-blend-heart/`** | 底座**长期设计记忆**（规格 / 计划 / 思考；改造前先读） |
| **`test-blend-heart/`** | 测试仓（用例 + 检查 + 模拟业务 + **设计图纸**） |
| `design-docs/` | 任务产物旁挂 |

```bash
# 跑验收
cd test-blend-heart && node run.mjs

# 改造底座前
# 先读 design-blend-heart/CURRENT.md 与相关 specs/
```

说明：[`test-blend-heart/README.md`](./test-blend-heart/README.md) · [`design-blend-heart/README.md`](./design-blend-heart/README.md)
