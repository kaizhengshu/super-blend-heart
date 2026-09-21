# blend-heart 业务开发底座规则

适用范围：`blend-heart/` 及其子目录，用于辅助业务系统开发。

## 开工前

- 修改底座前，先读 `../design-blend-heart/CURRENT.md` 和相关设计 spec。
- 任务涉及业务系统、系统 ID 或本机路径时，先读 `%USERPROFILE%\.config\blend-heart\project_map.md`。
- 跨项目修改前，先读目标业务系统根目录的 `AGENTS.md`。
- `bh-start-topic` 必须在 `blend-heart/` 下运行。

## MUST DO（必须执行）

- 业务系统本机路径只能从 `%USERPROFILE%\.config\blend-heart\project_map.md` 获取。
- Pack 和产物路由以 `registry/packs.yaml` 及当前题目/会话状态为准。
- 修改运行时或控制台代码后，运行对应检查并报告结果。
- 检查无法运行时，报告命令、失败原因和未验证范围。

## MUST NOT（禁止执行）

- 不得修改 `vendor/` 上游镜像。
- 不得提交用户目录配置、凭据、`.env` 或其他本机敏感信息。
- 不得把业务仓绝对路径写入受版本控制的文件。
- 未经用户明确要求，不得执行 `git push`。
- 公司电脑无 PowerShell；不得调用 `powershell.exe`、`pwsh.exe`、`.ps1`，也不得通过下载运行时或修改执行策略绕过限制。

## 检查入口

- 底座体检：`node tools/bh-doctor/index.mjs`
- 控制台构建：`cmd.exe /d /c call bh-build-web.bat`
- 验收检查：使用 `verification/README.md` 中对应业务开发任务的命令。

修改范围限于当前业务开发任务及其直接文档；架构或目录变化时同步设计文档。
