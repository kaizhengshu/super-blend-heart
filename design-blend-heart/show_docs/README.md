# blend-heart 设计分享

打开 [`index.html`](./index.html)。图**正交**：图内总览 + 页下明细表。  
**目录对齐（2026-08-17）：** `config/` · `control/`（含 **batch/**）· `registry/` · `packs/` · `skills/` 四槽 · `bh-web/` · `bh-agent/` · `.opencode/lib`。  
**已退役：** `systems/` · `control/runtime/` · `systems-graph`（见 [`2026-07-30-目录清理`](../specs/2026-07-30-目录清理-systems与runtime退役.md)）。跑批以 `control/batch/` 重设计为准，非旧 P8 v1。

| 序 | 侧重点 | 图型 | 文件 |
|----|--------|------|------|
| 01 | 长什么样 | **层→目录** + 清单表 | [完整底座结构](./diagrams/01-base-architecture.html)（投影至控制台帮助/架构图） |
| 02 | 怎么用 | 流程分叉 + 用法表 | [开发流程](./diagrams/02-dev-flow.html) |
| 03 | 配置进宿主 | LoadResult 管道 + 能力表 | [配置加载](./diagrams/03-config-loading.html) |
| 04 | 谁干活 | 职责泳道 + 接口表 | [插件能力](./diagrams/04-plugin-capabilities.html) |
| 05 | 默认 Pack | 全流程三图 + dispatch 表 | [bh-dev-assist 全流程](./diagrams/05-bh-dev-assist.html) |

边界：02 给四 Pack 分叉；**05 专画 assist**。03 不重画开题步骤；04 不重画全流程。

配套：[`底座清单-具体有什么.md`](./底座清单-具体有什么.md) · [`真实接口与运行态.md`](./真实接口与运行态.md) · [`CURRENT.md`](../CURRENT.md)
