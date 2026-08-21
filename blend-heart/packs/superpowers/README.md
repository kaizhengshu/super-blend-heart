# Method Pack：superpowers（薄接入壳）

官方 **superpowers** 投影 —— **内容在技能树与 vendor**；本目录只做底座接入壳。

| | |
|--|--|
| 登记 | `registry/packs.yaml` → `route_id: "3"` · `entry: using-superpowers` · `agent: bh-superpowers` |
| 产物 | `../design-docs/superpowers/` |
| 技能投影 | `skills/pack/superpowers/`（`packs.yaml.skills` 挂载） |
| 上游镜像 | `vendor/superpowers/` |
| 发现 | [`doc-index.yaml`](./doc-index.yaml) |

## 边界

- 不吃 `bh-dev-assist` runtime / outline / dispatch。  
- 入口 skill `using-superpowers` 由 Agent 用 `skill` 工具按需加载（宿主不再自动灌 bootstrap）。  
- 同会话不换 Pack；换 Pack 须新开 session。  
- 勿改正文 `vendor/superpowers/`。

试用：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md#试用-superpowers-3)。
