# Method Pack：mattpocock（薄接入壳）

官方 **mattpocock/skills** 投影 —— **内容在技能树与 vendor**；本目录只做底座接入壳。

| | |
|--|--|
| 登记 | `registry/packs.yaml` → `route_id: "4"` · `entry: ask-matt` · `agent: bh-mattpocock` |
| 产物 | `../design-docs/mattpocock/` |
| 技能投影 | `skills/pack/mattpocock/`（`packs.yaml.skills` 挂载） |
| 上游镜像 | `vendor/mattpocock-skills/`（commit `5b15a47`） |
| 发现 | [`doc-index.yaml`](./doc-index.yaml) |

## 边界

- 不吃 `bh-dev-assist` runtime / outline / dispatch。
- 入口 skill `ask-matt` 由 Agent 用 `skill` 工具按需加载（宿主不再自动灌 bootstrap）。
- 同会话不换 Pack；换 Pack 须新开 session。
- 勿改正文 `vendor/mattpocock-skills/`。

## 底座纪律适配

- `setup-matt-pocock-skills` / `to-spec` / `to-tickets` / `triage` 等追踪类技能一律 **local files 模式**：spec / tickets / CONTEXT / ADR 落在当前题目录；不配置 GitHub / Linear，不写仓库根可提交文件。
- 技能内 `/x` 斜杠写法在 OpenCode 中等价于按技能名调用；不依赖未挂载的斜杠命令。
- 与「产物只写当前 Pack output」冲突时以底座纪律为准。

试用：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md#试用-mattpocock-4)。
