# /bh-start-topic 全矩阵实机记录

- 时间：2026-08-17T19:48:00Z（UTC）
- 预定：`docs/howto/开题与续跑.md` · `design-blend-heart/specs/2026-08-13-开题两步向导-设计.md`
- 实机：`opencode serve` 1.18.18 + HTTP `POST /api/session/:id/prompt`（模拟人工打 `/bh-start-topic`）

## 结论（给检查用）

冷启动策略符合预定。开题菜单四 Pack 已从本机误禁用中恢复。HTTP 开题仍未达到「贴基座待命 + 弹出向导 question」——根因是 OpenCode 1.18.18 的 HTTP prompt 不走旧 `chat.message`/`message.updated`，改走 `session.next.prompt.admitted`；口播 POST 到 V1 时间线，HTTP 会话读的是 V2，两边对不上；且 1.18 没有 `POST /question/ask`，必须等模型调 `question`。已接上新事件、中断原 Build 回合、补桥接「开始任务。」，但口播仍未出现在 V2 列表、桥接后模型未调 question。Pack×系统全矩阵因此未能在向导弹窗上点选完成。

TUI 斜杠命令路径（命令文件展开为 `# /bh-start-topic` + `开始任务。`）在历史 `bh-cold-start-debug.log` 里是能 `start-topic arm+rewrite` 的；本次矩阵走的是 headless serve + HTTP，与人在 Zen 里打斜杠不是同一条钩子链。

## 预定对照

| 步骤 | 预定 | 实机（HTTP serve） |
|------|------|-------------------|
| 冷启动 | 默认 Build；toast「融核启动」；不口播、不向导 | **符合**（C1） |
| `/bh-start-topic` | 贴「融核 · 基座待命」 | **不符合**（V2 时间线无此文案） |
| 第一轮 | 继续已有任务 + 四 Pack | 选项表 **符合**（C3，清禁用后 5 项）；弹窗 **未弹出** |
| chat | 一轮完成、不建题 | 未测到弹窗回复 |
| 新开 Pack | 第二轮系统 + 任务名 → initTopic | 未测到弹窗回复 |
| 续跑 | 第二轮最近 3 题或手输 task_id | 未测到弹窗回复 |
| 同会话再开题 | 拒绝、请新开 session | 未测到（chat 未锁定） |

## 场景表

| ID | 场景 | 选择 | 预定 | 实际 | 符合 | 备注 |
|----|------|------|------|------|------|------|
| S0 | 启动 OpenCode | 自启 serve 1.18.18 | health 成功 | healthy 1.18.18 | 是 | 多轮复测均过 |
| CFG0 | 开题 Pack 菜单 | 本机 disabled_packs | 四 Pack 均可选 | 修复前只剩 chat；已清禁用 | 是 | 见修复 1 |
| C1 | 冷启动 | 发「你好」（Build） | 不弹向导、不贴基座待命 | asked=false guideSpoken=false | 是 | 多轮复测均过 |
| C2 | `/bh-start-topic` 第一轮 | 命令原文 | 口播 + 开发方式弹窗 | prompt=true；无 qid；spoken=false | 否 | 见「C2 证据」 |
| C3 | 第一轮选项（盘上规格） | 五选文案 | 继续 + chat + 日常 + BMAD + Superpowers | 5 项 | 是 | 测的是规格不是弹窗 UI |
| P0 及以后 | chat / 三 Pack×系统 / 续跑 / 同会话拒绝 | 全矩阵 | 按向导走完 | 因无 question 未点选 | 否 | 第一轮空转后已停，避免烧模型 |

## 本轮修复（代码已落地，可用 git diff 核对）

1. **`control/pack-load.yaml`**：`disabled_packs` 曾禁用 `bh-dev-assist` / `bmad` / `superpowers`（active 却是 assist）。已改为 `[]`。否则开题菜单只有继续+闲聊。
2. **`bh-session-welcome.js`**
   - HTTP 1.18.18 真源事件是 `session.next.prompt.admitted`（properties：`sessionID` + `prompt.text`），不是旧 `message.updated`。
   - 识别 `/bh-start-topic` 后武装；`abort`/`interrupt` 打断默认 Build 乱翻文档；再 `handleStartTopicCommand({ skipPrompt: false })` 贴口播并桥接「开始任务。」。
   - `chat.params` 在未武装时也可武装；Build 武装后仍灌 question system（但 HTTP 本回合经常不进 `chat.params`）。
   - 口播 POST 同时打 `/session/:id/message` 与 `/api/session/:id/message`。
   - 插件 `export default` 增加 `setup` 别名；模块求值写入 `.opencode/bh-plugin-eval.log`（已确认 serve 会 load 插件）。
3. **`live-start-topic-matrix.mjs`**：双轨读消息；从 `content[].name === question` 取 reply id；POST 超时 180s；health 2s 超时；测前清禁用；笛卡尔：3 Pack × 4 系统 + 多选 + chat + 续跑点选/手输。
4. **契约测试**：`test-welcome-flow-policy` / `test-host-boot-lib` / `test-welcome-wizard` 全绿。

## C2 证据（最后一轮 serve :50711，session `ses_feebf662cffeCm0iLz2MHVs3A6`）

1. `session.next.prompt.admitted`：`prompt.text="/bh-start-topic"`，`delivery=steer`。
2. 插件日志：`start-topic params/event arm`。
3. 随后桥接：`prompt.text="开始任务。"`，`delivery=queue`。
4. `GET /api/session/:id/message`（新→旧）：`开始任务。`（user）→ agent-switched `bh-welcome` → `/bh-start-topic`（user）→ Build 对「你好」的回复。 **没有「融核 · 基座待命」，没有 question 工具。**
5. `GET /session/:id/message` 对 HTTP 会话为空（V1/V2 分裂）。
6. 桥接后约 110s 无 `session.next.tool.called`，矩阵 C2 超时失败。

## 第一轮（修复前，18:48Z，:56373）

- C1 过；C2/C3/P0/R1/P1a 失败。
- Build 把 `/bh-start-topic` 当普通聊天，grep `packs.yaml`。
- 矩阵只读 V1 消息接口；question part id 不是 `que_`。

## 未跑完的矩阵（待 C2 变绿后重跑脚本）

脚本会覆盖：chat 一轮；日常/BMAD/Superpowers ×（暂不指定、mall-admin、mallgoods、mallstock）+ 日常多系统；续跑点选最近题；续跑手输 task_id；同会话二次 `/bh-start-topic` 拒绝。

```text
cd blend-heart
node verification/scripts/live-start-topic-matrix.mjs
```

## 建议的下一步（未做）

- 口播改走 HTTP `POST /api/session/:id/prompt` 且能写成 **assistant** 气泡（现在 noReply 的 V1 POST 人在 HTTP 列表里看不见）。
- 桥接「开始任务。」必须带上 `system`/`tools`（HTTP prompt 可能忽略 body.system）；或等 `chat.params` 对本回合生效后再送模。
- `abort` 与后续 prompt 排队竞态：中断后应等 `session.idle` 再口播/桥接（已加 800ms sleep，未再实机验证）。
- 人在 Zen TUI 里打 `/bh-start-topic` 仍应用 TUI 再验收一轮（与 HTTP 不是同一钩子）。
