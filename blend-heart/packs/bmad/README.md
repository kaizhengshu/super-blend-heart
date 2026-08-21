# Method Pack：bmad

官方 BMAD Method 投影（v6.10.0）——本目录为接入说明；**开题挂载**见 `packs.yaml`（`route_id: "2"`），入口 `bmad-help`。

| 路径 | 内容 |
|------|------|
| `vendor/_bmad/` | 安装实体 |
| `_bmad/` | → `vendor/_bmad` 的 junction（若缺失，自行 junction/symlink） |
| `plugin/hourly-skills/bmad/` | 技能投影（Pack paths 挂载，非默认扫描） |
| `vendor/BMAD-METHOD/` | 源码镜像 |
| `../design-docs/bmad-output/` | 产物根 |

试用：[`docs/howto/试用-BMAD.md`](../../docs/howto/试用-BMAD.md)。

### 升级 / 重装（Maintainer）

```bash
npx bmad-method@6.10.0 install --yes --directory . --modules bmm --tools opencode,cursor ^
  --set core.project_name=blend-heart ^
  --set core.communication_language=Chinese ^
  --set core.document_output_language=Chinese ^
  --set core.output_folder=../design-docs/bmad-output ^
  --set bmm.project_knowledge=docs
# 若生成根目录实体 _bmad：移到 vendor\_bmad，再保证根 `_bmad` → vendor\_bmad
```

离线：`cd vendor/BMAD-METHOD && npm install --omit=dev`，再用 installer（`--directory` 指向 `blend-heart/`）。
