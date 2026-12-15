# Method Pack：bmad（薄接入壳）

官方 BMAD Method 投影 —— **内容在技能树与 vendor**；本目录只做底座接入壳。

| | |
|--|--|
| 登记 | `registry/packs.yaml` → `route_id: "2"` · `entry: bmad-help` · `agent: bh-bmad` |
| 产物 | `../design-docs/bmad-output/` |
| 技能投影 | `skills/pack/bmad/`（`packs.yaml.skills` 挂载；不设 `allow`，挂载集内含 common） |
| 上游镜像 | `vendor/_bmad/`（或 `vendor/BMAD-METHOD/`）；根 `_bmad` → vendor 的 junction |
| 运行时桥 | `tools/bh-bmad/index.mjs`（Node，环境无关：config/custom/memlog/context/project-context） |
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

## 运行时（2026-08-23 桥接）

- 本机可能无 Python/uv：一切 bmad 配置/定制/memlog/上下文解析走
  `node tools/bh-bmad/index.mjs`（协议注入 `.opencode/agents/bh-bmad.md`）。
- 根 `_bmad` junction 丢失时：`node scripts/link-bmad-root.mjs（不依赖 PowerShell）` 幂等重建。
- 项目上下文：`node tools/bh-bmad/index.mjs project-context` 按本机
  `config/project_map.md` 自动生成 `../design-docs/bmad-output/project-context.md`。

## 使用说明（对人展示）

- 依赖与使用方式见 [`usage.md`](./usage.md)（`registry/packs.yaml → usage_note: usage.md`，
  选 Pack 后由口播管线自动念给用户；纯展示，不做强制校验）。

试用：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md#试用-bmad-2)。
