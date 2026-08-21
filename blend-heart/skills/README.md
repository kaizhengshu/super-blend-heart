# skills/

L2 **技能正文**统一根（与 L4 宿主解耦）。

| 桶 | 路径 | 加载 |
|----|------|------|
| global | `global/` | 全局加载 |
| hourly | `hourly/<name>/` | 不自动加载，用户主动调用 |
| local | `local/user/` | 个人沉淀，本机试写 |
| pack | `pack/<pack>/` | 工作方式需要，随 Pack 加载 |

实现细节（`common_skills` / `pack_common_skills` / `local_skills` 等）见 [`standards/platform/skills.md`](../standards/platform/skills.md)。

## 快速判断

1. **全局加载、开题就要** → `skills/global/`
2. **不自动加载、用户主动调用** → `skills/hourly/`
3. **个人沉淀、先自己测试** → `skills/local/user/`
4. **工作方式需要** → `skills/pack/<pack-id>/`

判定细则：[`standards/platform/skills.md`](../standards/platform/skills.md)
