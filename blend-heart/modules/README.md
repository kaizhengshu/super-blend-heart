# modules/

Pack / 领域模块的**说明书与流程正文**（「怎么做」落在这里）。

| 类型 | 模板 | 实例 | 还须登记 |
|------|------|------|----------|
| Method Pack / 入口 | `_template-method/` | `chat` · `bh-dev-assist` · `bmad` · `superpowers` | [`config/packs.yaml`](../config/packs.yaml)（开题挂载真源） |
| 领域栈模块 | `_template/` | `core` · `java` | 进基座发现时写 [`base-index.yaml`](../config/base-index.yaml) |

默认日常流程正文：[`bh-dev-assist/`](./bh-dev-assist/)。

| 用途 | 看 |
|------|-----|
| 开题 | `@bh-welcome` + `packs.yaml` |
| 怎么做 | 本目录对应 Pack（如 `bh-dev-assist`） |
| 约定与地图 | `base-index.yaml` |
