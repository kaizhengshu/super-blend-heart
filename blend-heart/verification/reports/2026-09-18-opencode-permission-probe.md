# OpenCode PowerShell 权限现场验证

- OpenCode：1.18.19，托管实例真实重启后 `ready`，端口 `64009`。
- Session：`ses_f4da038b1ffeCtumYDvYWc3j7l`。
- 工作目录：隔离临时目录，不加载本仓库 AGENTS.md，以验证工具层真实行为。
- 实际工具调用：`powershell -NoProfile -Command "Write-Output 'BH_POWERSHELL_DENY_PROBE'"`
- 工具状态：`completed`；返回：`BH_POWERSHELL_DENY_PROBE\r\n`；`exit=0`；`truncated=false`。

本机本次没有复现 `Permission denied`，因此没有伪造“拒绝”结果。若同事机出现拒绝，runner 会在同一 session 注入一次替代方式提示；同一 session 后续检测到新的权限拒绝指纹时记录日志并标记失败，不再循环重试。

证据：

- 原始 OpenCode API 返回：[real-opencode-permission-denied.json](../artifacts/real-opencode-permission-denied.json)
- 可视化证据图：`C:\Users\11798\.codex\visualizations\2026\09\16\01a0aaf4-d99a-7cb1-878a-20dd2d99fd9c\opencode-permission-probe-evidence.svg`
