# config/

这里仅保存可提交的默认模板。用户配置位于 `%USERPROFILE%\.config\blend-heart\`，不进入仓库。

| 文件 | 用途 | 提交 |
|------|------|------|
| [`project_map.example.md`](./project_map.example.md) | `project_map.md` 默认模板 | 可提交 |
| [`local-env.yaml.example`](./local-env.yaml.example) | `local-env.yaml` 默认模板 | 可提交 |

首次保存时由控制台或开题流程自动创建用户文件；迁移期会把旧版 `config/` 文件复制到用户目录并删除旧文件。

以后同类本机硬依赖（如工具链路径）也可进本目录；**不要**把 Pack 选择、弱催办等可默认项塞进来（那些在 `control/`）。
