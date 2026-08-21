# 操作 1：OpenCode 下怎么开发

工作区打开 `blend-heart/`。宿主默认是普通 OpenCode（Build），不会一上来就建题。

控制台怎么点见[控制台操作](#console)。启动见[系统启动](#05)。仓库里还有 `docs/howto/上手.md`、`开题与续跑.md`、`工作流-bh-dev-assist.md`。

## 本机先有两份文件

```text
cp config/project_map.example.md config/project_map.md
cp control/pack-load.yaml.example control/pack-load.yaml   # 若尚无
```

编辑 `project_map.md` 的路径列。系统用稳定 ID，路径勿提交。目标业务仓根要有 `AGENTS.md`。开题勾选的系统必须先出现在这张表里。

可选体检：`node tools/bh-doctor/index.mjs`。

## 开题

1. 新开 session。弹出 toast「融核启动」即可，不必等向导。
2. 打 `/bh-start-topic`（或按提示用 `@bh-welcome`）。出现「融核 · 基座待命」后再选。
3. 第一轮：继续已有任务，或 0 闲聊 / 1 日常开发（默认） / 2 BMAD / 3 Superpowers。
4. 续跑：第二轮只选最近题或手输 `task_id`，不再填系统、题名。
5. 新开：第二轮勾系统、填题名。宿主建 `../design-docs/<pack>/<topic>/`。闲聊（0）不建题档案。
6. 同一 session 里本题已经建立后再打 `/bh-start-topic` 会被拒绝，请新开 session。同一 session 不要换 Pack。

```mermaid
flowchart TD
  sess[新开 OpenCode 会话] --> cmd["/bh-start-topic"]
  cmd --> round1{第一轮}
  round1 -->|继续已有任务| pick[选最近题或手输 task_id]
  round1 -->|0 闲聊| chat[不建题 当场改]
  round1 -->|1 2 3 新题| round2[勾系统 填题名]
  pick --> work[按该题已有 Pack 接着干]
  round2 --> dir[建题目录]
  dir --> assist{是日常开发?}
  assist -->|是| plan[澄清 规格 薄计划]
  plan --> ok{人批准计划和规格?}
  ok -->|否| plan
  ok -->|是| start["/bh-dev-assist-start-work"]
  start --> sys[一工一系统往下做]
```

## 日常开发主路径

选 `1` 之后走 `bh-dev-assist`。阶段真源：`packs/bh-dev-assist/workflow-outline.md`。

| 阶段 | 你做什么 | 命令 / 产物 |
|------|----------|-------------|
| 对齐 | 系统 ID、非目标、红线 | 未点头不改业务代码 |
| 澄清 / 规格 | 看 `clarify.md`、`spec.md`、`specs/` | 规划侧给默认方案，你改，而不是连环追问 |
| 薄计划 | `plan.md` / `plans/` 可勾待办 | 不要只写 plan 就开工 |
| 批准 | 计划和规格都点头 | 自检：`node tools/topic/bh-topic-gate.mjs --topic <题> --stage approve` |
| 开工 | `/bh-dev-assist-start-work` | 再 `--stage start` 可对照门禁 |
| 执行 | 一系统一工 | 工人不要再开子任务树 |
| 验收 / 收口 | 对照规格 | `/bh-handoff` |

跨仓（前端 + 后台，要交接）选 1。一两处问答选 0。要完整需求/架构材料选 2。方案未定、想先想清楚选 3。

## 进度写在题目录，不写在聊天里

```text
../design-docs/bh-dev-assist/<topic>/
  task-topic.md      身份证（题名、Pack、系统 ID）
  topic-progress.md  账本：summary / next / native_hint
  clarify.md spec.md specs/ plan.md plans/
```

换班或夜间续跑读账本的 next。控制台研发任务详情就是这个目录。失败后续跑优先改 next，不要指望压缩前的对话。

## 常用命令

| 命令 | 何时 |
|------|------|
| `/bh-start-topic` | 开始任务、选 Pack 或续跑 |
| `/bh-dev-assist-start-work` | 日常开发，人批准后开工 |
| `/bh-handoff` | 收口交接 |
| `/bh-start-work` | 其它 Pack 若提供了开工命令，以该 Pack 为准 |

助手没建目录、或要在脚本里登记时，可手动：

```text
node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic <题名> --system-ids a,b
```

结案前：`bh-topic-check.mjs --topic <题> --audit`。

## 切 Pack

Pack 是插在装载环境上的方法包，换哪一套不要改宿主插件。正确做法：新开 session，再 `/bh-start-topic` 另选（现在常见是 0–3，以登记册为准）。也可以改 `control/pack-load.yaml` 的 `active_pack` 后新开 session。不要在当前会话中途改 Pack 指望技能树立刻变干净。

试用 BMAD / Superpowers：新开 session 再 `/bh-start-topic` 选 2 或 3。diagram-design 是 hourly 技能，不是 Pack，要显式启用。

一条可照着点的跨仓需求（开题 → 账本 → 续跑 → 失败再跑）见[全流程案例](#06)。
