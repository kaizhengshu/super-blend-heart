# Windows 命令环境约束

适用范围：工作区根目录及其所有子目录。本文是根 `AGENTS.md` 指向的执行环境规则。

## 目标环境

公司电脑按“无 PowerShell”环境处理。可执行操作必须能在没有 `powershell.exe`、`pwsh.exe` 和 `.ps1` 的情况下完成。

## 命令选择

1. Windows 命令使用 `cmd.exe` 语法；批处理文件使用 `.bat` 或 `.cmd`。
2. 跨平台脚本优先使用仓库已提供的 Node.js 或 Python，并从现有配置读取路径和参数。
3. 文件编辑使用编辑工具或 Node.js/Python；不要把 PowerShell here-string、执行策略或 PowerShell 专用重定向写入脚本。
4. 运行前先检查命令是否依赖 PowerShell；`.bat`、`.cmd`、npm 脚本和维护工具中的间接调用也算依赖。

## 替代与阻塞

- 能改写时，将 PowerShell 命令改成等价的 `cmd.exe`、Node.js 或 Python 操作，并验证退出码与输出。
- 不能改写时，停止该步骤，报告依赖的具体命令、阻塞原因和可行替代方案；不通过下载便携版、修改执行策略或切换启动方式绕过限制。

## 验证标准

- 新增或修改的 Windows 脚本必须在无 PowerShell 前提下完成一次非破坏性检查。
- 文档中的命令示例必须标注正确的 shell；本工作区的示例使用 `bat`、`cmd`、`node` 或 `python`。
