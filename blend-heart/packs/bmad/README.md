# Method Pack：bmad（薄接入壳）

官方 BMAD Method 投影 —— **内容在技能树与 vendor**；本目录只做底座接入壳。

| | |
|--|--|
| 登记 | `registry/packs.yaml` → `route_id: "2"` · `entry: bmad-help` · `agent: bh-bmad` |
| 产物 | `../design-docs/bmad-output/` |
| 技能投影 | `skills/pack/bmad/`（`packs.yaml.skills` 挂载；不设 `allow`，挂载集内含 common） |
| 上游镜像 | `vendor/_bmad/`（或 `vendor/BMAD-METHOD/`）；根 `_bmad` → vendor 的 junction |
| 发现 | [`doc-index.yaml`](./doc-index.yaml) |

## 边界

- 不吃 `bh-dev-assist` runtime / outline / dispatch。  
- 同会话不换 Pack；换 Pack 须新开 session。  
- 方法论正文勿改 `vendor/`；升级见下方。

## 升级 / 重装（Maintainer）

```bash
npx bmad-method@6.10.0 install --yes --directory . --modules bmm --tools opencode,cursor ^
  --set core.project_name=blend-heart ^
  --set core.communication_language=Chinese ^
  --set core.document_output_language=Chinese ^
  --set core.output_folder=../design-docs/bmad-output ^
  --set bmm.project_knowledge=docs
# 若生成根目录实体 _bmad：移到 vendor\_bmad，再保证根 `_bmad` → vendor\_bmad
```

试用：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md#试用-bmad-2)。
