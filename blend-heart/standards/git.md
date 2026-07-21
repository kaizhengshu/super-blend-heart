# Git 与协作规范

1. 底座（blend-heart）与业务仓分开提交；勿把业务代码提交进底座。
2. 底座变更（规范、角色、Skill）需告知团队，避免 silently 破坏约定。
3. 不强制统一业务仓分支模型；实现说明中写清分支与 PR 路径即可。
4. 禁止提交：`.env`、密钥、`config/project_map.md`、本地 IDE 隐私文件。
5. 本机系统节点与路径只在私有 `project_map.md`；共享拓扑改 `systems-graph.md` 走底座 PR。
6. **Agent 产出**只写工作区旁挂 `../design-docs/`，**禁止提交进 blend-heart**；底座内不应存在产出目录。
7. 路径约定见 `standards/dev/paths.md`。
8. 变更路径模型 / 产物契约 / 分层目录视为底座大版本，需告知全员。
