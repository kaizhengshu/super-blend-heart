# blend-heart 设计分享

打开 [`index.html`](./index.html)。四张图**正交且全量**：图内总览 + 页下明细表，覆盖底座目录、Pack、阶段、配置、插件与验证。

| 序 | 侧重点 | 图型 | 文件 |
|----|--------|------|------|
| 01 | 长什么样 | 分区架构 + 清单表 | [完整底座结构](./diagrams/01-base-architecture.html) |
| 02 | 怎么用 | 流程分叉 + 用法表 | [开发流程](./diagrams/02-dev-flow.html) |
| 03 | 配置进宿主 | 数据管道 + 开关表 | [配置加载](./diagrams/03-config-loading.html) |
| 04 | 谁干活 | 职责泳道 + 接口表 | [插件能力](./diagrams/04-plugin-capabilities.html) |

边界：02 不展开 `resolveMount` 公式；03 不重画开题步骤；04 不重画全流程。压缩保全已实现，挂在 ③ 内。

配套：[`底座清单-具体有什么.md`](./底座清单-具体有什么.md) · [`真实接口与运行态.md`](./真实接口与运行态.md)
