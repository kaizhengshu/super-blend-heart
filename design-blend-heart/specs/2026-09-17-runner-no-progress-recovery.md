# Runner 在途无进展收口

## 已核实与未核实

代码中无 completed 的 assistant 恒为在途，阻断 zeroOutput 的静默处理；busy 状态和在途标记还可延长软截止。工具指纹只包含名字、状态和 ID，漏掉 input/output/error/content 的变化。用户图片是事故线索，尚无同事端原始消息或远程复现证据。

## 行为约定

- 不根据输出里包含 Permission denied/error 等字符串把工具判为完成，也不把工具完成等同于 assistant 完成。
- 工具 output/error/content 明确出现 `Permission denied`、`Access is denied`、`EACCES`、`EPERM` 或中文权限拒绝时，当前 session 只注入一次替代方式提示；提示要求保留已有结果、不要重复原命令、不要提权或修改安全策略，并优先使用已允许的文件工具、cmd、Node.js 或 Python。命令 input 中的同名文字不触发检测；进度中引用“之前的 Permission denied”也不视为新失败。
- 首次提示后，同一工具错误保持不变时不重复发送；新工具或新的权限错误指纹再次出现，记录 `permission_denied_retry_exhausted` 并失败收口。恢复提示发送失败记录 `permission_denied_recovery_failed`。两条路径都保留工具证据与 `permissionRecoveryUsed` 诊断字段。
- 真实 runner 轮询以消息正文、工具输入/输出/错误/状态等变化计进展。running/busy 和 runner 自己的 heartbeat 不算进展。
- 连续在途且无进展达到现有 stuckInFlightMs（默认 300000ms），返回 incomplete / stalled_in_flight，尝试 abort 并保留诊断。对纯空壳、已有文字、已有工具结果、重连后残留都适用。
- 持续有可见进展的长任务可继续等待；完全静默的长命令无法与卡死自动区分，应按业务提高 stuckInFlightMs。超时只代表观测无进展，不证明工具已经退出。
- 不自动重发可能已有副作用的任务，不把操作系统权限拒绝误当认证失效。现有明确认证恢复流程保留。
- 实时显示工具内容与状态；同一消息变化必须更新已有展示行，不能被 ID 去重吞掉。
- OpenCode 普通 HTTP 请求（包括读取响应体）最多等待 15 秒，随后走已有有界断连恢复。异步/同步提示词请求保留各自原有的超时预算。

## 验证要求

隔离临时 root，模拟 OpenCode 传输边界、托管重启和时间，调用实际 executeRun/runOpencodeAgent；验证无输出僵尸、固定权限错误、权限拒绝一次替代方式提示、第二次权限拒绝失败、重连残留、长任务输出变化、正常完成、取消、abort 失败。检查 run 落盘终态、活动注册释放、同 job 的重叠判定恢复。用例先在修复前失败，再在修复后通过。测试不调用公司模型，不启动真实 OpenCode，不执行 PowerShell。

命令（cwd 为 blend-heart，Node 24）：

```bat
node --experimental-test-module-mocks verification/scripts/test-runner-stalled-inflight.mjs
node verification/scripts/test-batch-tool-observation.mjs
```

修复前 7 个卡住场景未在 5 分钟预算内退出；修复后在虚拟时间约 302 秒以 incomplete/stalled_in_flight 收口，记录 abort 结果、清除活动注册与 runtime-load，下一轮同 job 可起跑。权限拒绝场景注入一次替代方式提示后成功；第二个新的权限拒绝指纹以 `permission_denied_retry_exhausted` 失败。连续输出（包括同长度 metadata.output）超过 10 分钟后正常完成。HTTP 响应体挂起在约 104 秒以 opencode_disconnected 退出。上述时间为测试虚拟时钟；托管重启被替换成计数桩，不代表同事端认证/登录已实测恢复。

验收边界：abort 失败有明确 diagnostics.aborted=false，不能据此声称上游工具已经停止；本次不自动重放任务，也不修改操作系统权限。综合旧测试中 bmad/bh-dev-assist core agent 两个现有失败与本次消息/runner 改动分开记录。
