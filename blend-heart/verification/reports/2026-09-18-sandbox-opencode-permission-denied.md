# 沙箱 OpenCode / Windows ACL 权限拒绝现场证据

## 真实环境

- OpenCode：1.18.19，托管实例 `http://127.0.0.1:61251`。
- 沙箱目录：运行时临时目录 `bh-opencode-permission-sandbox-*`，未加载本仓库 Agent 规则。
- PowerShell 入口：沙箱内 `bin/powershell.cmd`。
- Windows ACL：当前用户明确为 `(DENY)(RX)`。

## 实际链路

1. 沙箱副本先创建 Agent 配置、工具注册和会话记录。
2. 三份副本全部删除；原仓库文件未动。
3. OpenCode 在真实 session 中调用被 ACL 拒绝的 PowerShell 入口。
4. 工具原始返回为 `ResourceUnavailable ... failed to run ... 拒绝访问`，退出码 `1`，没有产生 PowerShell 输出。
5. runner 检测到 Windows `ResourceUnavailable` 拒绝形态，向同一 session 发送一次替代方式提示。
6. Agent 用 `cmd /c echo` 和 `node -e` 完成同一目标，没有重复 PowerShell。

原始完整证据：[sandbox-opencode-permission-denied.json](../artifacts/sandbox-opencode-permission-denied.json)

实现位置：

- `tools/bh-batch-runner/opencode-message-lib.mjs`：识别英文权限错误及 Windows `ResourceUnavailable` ACL 拒绝。
- `verification/scripts/sandbox-opencode-permission-denied.mjs`：创建沙箱、设置 ACL、删除副本、真实运行 OpenCode 并保存证据。
