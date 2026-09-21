# 2026-08-28 · compaction-restore 触发后 opencode 卡死（修复）

## 现象

触发「压缩后恢复」（`[bh-dev-runtime] compaction-restore`）时 opencode 整体卡死：会话不再回复、TUI 无响应，只能杀掉进程。

## 根因（对照 opencode 1.18.19 源码）

`blend-heart/.opencode/lib/bh-compaction-preserve-runtime.js` 的 `restore()` 用
`await client.session.prompt(...)`（`POST /session/{id}/message`，同步阻塞到本轮回复）注入恢复提示，
但恢复调用发生在压缩流程内：

- 宿主 `session/compaction.ts` 的 `SessionCompaction.process` 里
  `yield* plugin.trigger("experimental.compaction.autocontinue", ...)` **await 插件 handler**；
- handler 里的 `client.session.prompt` 又进 `SessionPrompt.prompt` →
  `SessionRunState.ensureRunning`，此时 runner 仍为 Running → `awaitDone(run.done)` 等当前回合结束；
- 当前回合正卡在等 handler 返回 → **互相等待（死锁）**，opencode 卡死。

`session.compacted` 事件路径同理：事件在压缩流程内 publish，阻塞 POST 会一直等到整个
压缩 + 续跑回合结束（期间会话看起来冻结），且消息插在继续提示之后无法成为当轮指令。

另一个隐患：不带 `agent` 的消息会被 `createUserMessage` 绑定到 default agent 并改写会话 agent，
违反「压缩后不换 Agent」的设计约束。

## 修复

- `restore()` 注入改为 `noReply: true` + `synthetic: true` 落盘：只写历史、不触发模型回合、
  不等回复，杜绝与宿主 Runner 的互相等待。
- 注入前用 `client.session.get` 取当前 agent/model 并随 body 带上；取不到就跳过注入
  （宿主 continue 兜底），绝不以无 agent 消息改写会话 agent。
- 成功 toast 的 chatNotice 消息同样透传 agent/model（`bh-user-notify` 新增可选字段），
  避免恢复流程自己的提示消息把会话 agent 改回 default。
- client 调用统一加 `withTimeout`（注入 8s / 读会话 3s），对齐 `bh-session-welcome`
  的「仅 promptAsync / noReply；禁止同步 prompt 卡模型」教训。
- `onAutocontinue` 保持 `output.enabled = true`：恢复提示只是落盘的补充上下文，
  宿主自带 continue（带原 agent/model 的合成消息）负责后续回合。

## 验证

- `verification/scripts/test-bh-compaction-preserve.mjs` 新增回归：
  - 模拟宿主 Runner（非 noReply prompt 永不 resolve）→ `restore` 有界返回，不再卡死；
  - 恢复只发 noReply，且带当前 agent（不换 Agent）；
  - 无 `session.get` 的旧宿主安全跳过注入、不落消息。
- 既有 `test-bh-compaction-pointer`、`test-bh-dev-runtime-slice1/2`、
  `test-opencode-v2-route-preference` 全绿；`bh-doctor` 59 项通过。

## 排查心法

「压缩后卡死」先分清注入链与宿主压缩链：`experimental.compaction.autocontinue` 是宿主 await 的 hook，
内部严禁再发同步 prompt（会与 `Runner.ensureRunning` 互等）。要给会话补上下文时用
`noReply` 落盘，续跑交给宿主的 autocontinue / replay。