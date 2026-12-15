# /bh-start-topic 开题向导稳定性与体验优化 · 实机记录

> 时间：2026-08-21（UTC 13:05–14:50）· 环境：opencode 1.18.20 + DeepSeek V4 Flash（用户同款）· 工作区：`D:\super-blend-heart\blend-heart`
> 约束：**不改两轮向导设计**（intent → continue_pick / new_topic），只做稳定性与 UX 优化。

## 1. 背景：两类不稳定

1. **第二轮弹窗静默卡死**：选完 Pack 后，模型（deepseek-v4-flash）有时不调 `question` 而是调 `bh_choose_route` 或被守卫拦下后只说一句「已收到你的选择…」就停；宿主桥接只发一次、无重试，用户看到「没有然后了」。
2. **内部机器文案泄漏**：`tool.execute.before` 抛出的红字（「开题中：本回合只允许 question。立刻调用 question，对用户 0 字。」）直接显示给用户；弹窗问题文本含「Type your own / Confirm / Tab」等 UI 内部词；模型还把不存在的 `design-blend-heart/think/2026-08-15-topic-wordflow.md` 当成开题前必读文件（该路径全仓不存在，真实目录是 `design-blend-heart/thinking/`）。

## 2. 改动（不改变两轮向导设计）

| 文件 | 改动 |
|------|------|
| `.opencode/plugins/bh-session-welcome.js` | ① 桥接按步去重（8s 窗口，多钩子并发只发一次）；② 12s 超时自动重发（上限 2 次）；③ `bh_choose_route` / `bh_switch_agent` / `bh_list_primary_agents` 在向导期交由工具自身优雅返回（不再红字）；④ 向导期间模型文字全部抑制（text.complete）；⑤ 连续 3 轮未调 question 时给用户可操作提示；⑥ 被拦工具写调试日志 |
| `.opencode/lib/bh-host-boot-lib.js` | 桥接 system 明确禁止 `bh_choose_route` / `bh_switch_agent` / `read`，并说明每轮都要重新调 question |
| `.opencode/lib/bh-welcome-wizard-lib.js` | 四处弹窗文案去机器味（intent / 选择任务 / 业务系统 / 任务名），错误提示改为面向用户 |
| `.opencode/agents/bh-welcome.md` | 明示向导多轮、每轮只调一次 question、开题期间禁止读文件与调路由工具 |
| `verification/scripts/live-start-topic-smoke.mjs` | 新增两轮向导冒烟脚本（含无红字/弹窗次数断言） |

## 3. 连真实 OpenCode 实测（TUI 键盘驱动，与用户路径一致）

两次完整连跑，均 **2/2 弹窗弹出、0 次守卫红字、题契约正确、Agent 正确切换**：

| 轮次 | 会话 | 第一轮 | 第二轮 | 建题 | 切换 |
|------|------|--------|--------|------|------|
| 1 | `ses_fdb914058ffeWRSFGKuo0vU0Y7` | intent 弹窗 → Superpowers | new_topic 弹窗 → mall-admin + `qa-live-superpowers-01` | `task-topic.md` 契约正确（pack_id=superpowers, system_ids=[mall-admin]） | Bh-Superpowers + 技能树挂载 |
| 2 | `ses_fdb338522ffe2qx6vwHu94zoiR` | 同上 | 同上（`qa-live-superpowers-02`） | 同上 | 同上 |

日志证据（`bh-cold-start-debug.log`）：每轮 `bridge question-called step=intent n=1` → `step=new_topic n=2`，`start-topic guard blocked` 计数 = 0；`text.complete suppress wizard echo` 命中（消息层抑制生效）。

## 4. 已知边界

- **HTTP serve 路径（非用户路径）仍是缺口**：`opencode serve` + `/api/session/:id/prompt` 走 steer 通道，插件在 `next.prompt.admitted` 里 abort 后桥接会因 serverUrl 缺失/端点为空而静默失败（serve 实例插件 setup 拿不到 serverUrl）。用户实际使用的 TUI/Zen 路径不受影响，本报告两条实测均走 TUI。
- **deepseek 系模型会在工具调用前先写一段确认语**：`text.complete` 在消息层已抑制，但 TUI 会把流式输出先画出来，纯终端下无法完全遮住；该确认语为自然语言、无机器味，不影响流程。
- **弹窗仍显示「Type your own answer」列表项**：OpenCode 1.18 的 question 组件对 `custom:false` 仍渲染自由输入行，属平台行为；文案已引导用户「不用在输入框填写」。

## 5. 回归

- `test-welcome-flow-policy` / `test-welcome-wizard` / `test-welcome-boot-file` / `test-welcome-boot-trigger`：全绿。
- `node tools/bh-doctor/index.mjs`：51 OK；2 项 FAIL 为 `../design-docs/chat`、`../design-docs/bh-dev-assist` 输出目录缺失（工作区搬移带出的环境项，与本次改动无关）。

## 6. 补记：完整引导后未自动切换 Agent（任务名纯数字）

### 现象
用户实测会话 `ses_fdb221e3effeYWNNE7lHH9e6zi`（15:08Z）：两轮弹窗均填完（Superpowers / mallgoods / 任务名 `42343`），但结束后**没有自动切换 Agent**，`bh-welcome-session.json` 无该会话登记。

### 根因（两层叠加）
1. 任务名 `42343` 为纯数字，被 `parseTopicNameAnswer` 的原有校验 `/^\d+$/` 拒绝 → 插件进入「重问任务名」分支（业务系统保留，仅重问任务名）。
2. 重问桥接发出后，模型（deepseek-v4-flash）该回合未再调 `question`；12s 自动重试兜底恰逢用户 npm 升级 opencode（1.18.20→1.18.21）导致实例中断，重问弹窗未出现 → 无 finalize、无切换。

### 修复
- `parseTopicNameAnswer`：任务名槽位（`fromTopicSlot`）放行纯数字（长度 ≥ 2），非任务名槽位仍拒绝纯数字（防串题）。
- 桥接自动重试提前到 10s（`BRIDGE_RETRY_MS=10000`），更快兜底「模型未弹 question」。
- `test-welcome-wizard` 新增断言：任务名槽位接受 `42343`；非槽位仍拒绝。

### 复测（opencode 1.18.21 · 真实 TUI · DeepSeek V4 Flash）
会话 `ses_fdb1aba59ffeWPgEhwAAxz9wiP`：Superpowers → mall-admin + mallgoods → 任务名 `42343` → 建题成功（`design-docs/superpowers/42343-t20260821-be95`，已清理）→
`finalize switch=bh-superpowers uiSynced=true reload ok=true` → `bh-welcome-session.json` 登记 `bh-superpowers/superpowers` → TUI 底栏显示 Bh-Superpowers、技能树挂载。**完整引导后自动切换恢复。**

### 备注
`restore switch … uiSynced=false` 在 reload 后仍会出现（底栏 UI 恢复的已知小问题），不影响会话 agent 与 Pack 状态（会话登记、题契约均正确）。

## 7. 补记：开发过程中 Agent 从 bh-superpowers 回落 build

### 现象
开题完成后进入 Superpowers 开发，用户发「澄清完毕。按 brainstorming 流程…」等开发消息时，`opencode.log` 的 process 从 `agent=bh-superpowers` 变成 `agent=build`（会话 `ses_fdb1174afffepEnNK6KJbeOanT`，15:27:39 起）。插件 `bh-switch-debug.log` 无任何 `switch=build` 记录——不是插件主动切的。

### 根因
finalize 触发 reload（`disposing instance` → `creating instance`），新实例里 `restore switch=bh-superpowers uiSynced=false ok=false` 三次失败 → **OpenCode 会话 agent 回落默认 build**；插件只在开题阶段改写消息 agent，进入开发阶段后不再钉住，于是工具结果/后续消息用 build 执行。

### 修复
[bh-session-welcome.js](D:/super-blend-heart/blend-heart/.opencode/plugins/bh-session-welcome.js) `chat.message` 钩子：对**已路由会话**（`routed` 或盘上 `bh-welcome-session.json` 已登记）且未开题武装时，强制把每条消息的 `output.message.agent` 钉回 `pinnedAgent`（bh-superpowers 等），并写 `chat.message pin-agent` 调试日志。这落实了「会话内钉死主 Agent」的设计，同时兜住 restore 失败。

### 复测（opencode 1.18.21 · 真实 TUI · DeepSeek V4 Flash）
会话 `ses_fdb0b0105ffeFOeybl71rOEal2`：开题完成后发开发消息「看一下 mallgoods 的代码结构」→ 全部 process 均为 `agent=bh-superpowers`（含工具结果回合），cold-start 日志出现 `chat.message pin-agent bh-superpowers`，**无一次回落 build**，bh-superpowers 正常读仓并给出结构要点。
