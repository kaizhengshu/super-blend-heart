# GitHub 跑批对标调研

> 日期：2026-08-06  
> 目的：高星 / 高相关开源对标，**优先参考改造，避免自造轮子**  
> 星数来源：GitHub API / 公开页（约 2026-08-06）

---

## 1. 结论（先看这个）

对 blend-heart（运维台框 + 跑批模块 + P8 全开）建议 **三层借轮子**：

| 层 | 主参考（建议） | 星数量级 | 借什么 | 不借什么 |
|----|----------------|----------|--------|----------|
| **② 作业语义 / 调度协议** | [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) Cron | ~226k（整仓） | `jobs.json` 模型、tick、新会话、投递、`no_agent`、禁 cron 内递归建作业、技能挂载、model pin / drift guard | 整仓 Gateway / 平台绑定；不照搬 API 字段名（P8.9） |
| **① OpenCode Runner 工程** | [different-ai/opencode-scheduler](https://github.com/different-ai/opencode-scheduler) | ~462 | OS 原生调度（launchd/systemd/schtasks）、`opencode run`、作业文件+日志真相、立即跑/日志工具面 | 把作业真相放进 `~/.config/opencode`；绕过控制面 LoadResult |
| **运维台模块 UX** | [jhuckaby/Cronicle](https://github.com/jhuckaby/Cronicle) | ~5.8k | Web 作业 CRUD、立即跑、跑史、实时日志、REST、启停语义 | 把整站当运维台；插件=裸 shell 模型不够 Agent |

**次参考（按需）：**

| 项目 | 星数 | 何时看 |
|------|------|--------|
| [RunMaestro/Maestro](https://github.com/RunMaestro/Maestro) | ~3.2k | `workflow` / Playbook：清单批跑、每任务新会话、支持 OpenCode |
| [Kocoro-lab/Shannon](https://github.com/Kocoro-lab/Shannon) | ~2.2k | 需要 Temporal 级可靠编排 / schedules API 时 |
| [Mintplex-Labs/anything-llm](https://github.com/Mintplex-Labs/anything-llm) #5349 | ~64k（整仓） | 产品面：并发上限、超时、冷启动恢复、Run Now、跑史 UX |
| 桌面样例 LLM Scheduler | — | SDK 直连 / 任务目录落盘细节（已还原） |

**明确不作为主轮子：** 低星 OpenCode 插件（`opencode-tasks` ~6★、多数 routines fork）、纯 GitHub Actions 编译器（gitcron ~9★）——可扫一眼，不宜当架构真源。

---

## 2. 候选清单（按相关度）

### A. Agent 定时作业（最贴 P8）

#### A1. Hermes Agent Cron — **主对标**

- Repo: https://github.com/NousResearch/hermes-agent (~226k★)
- Docs: [Scheduled Tasks](https://hermes-agent.nousresearch.com/docs/user-guide/features/cron) · [Cron Internals](https://hermes-agent.nousresearch.com/docs/developer-guide/cron-internals)
- 本地已有：`design-blend-heart/hermes/` · P8 已声明「模仿 Hermes Cron 语义」

**架构要点：**

```text
jobs.json（作业真相）
    ↑↓
cron/scheduler.py  ← tick（默认 60s）或 Chronos one-shot
    ↓
新 agent session（默认无白天闲聊）或 no_agent 脚本
    ↓
delivery（原聊天 / 本地文件 / 平台）
```

| 可抄模式 | 说明 |
|----------|------|
| 统一生命周期 | create / list / update / pause / resume / run / remove |
| 两类执行 | agent（prompt+skills）‖ no_agent（脚本 stdout）↔ P8 `exec=agent\|script` |
| 新会话隔离 | cron 跑独立 session |
| 投递声明 | 结果送到何处，不是「只写 result.txt」 |
| 反递归 | cron 执行内禁用再建 cron（P8.8） |
| 技能挂载 | 作业挂 skill，不把全文塞进 prompt |
| workdir | 可选项目目录；有 workdir 时串行防 cwd 互踩 |
| 模型钉扎 | per-job / cron.model / drift guard（防无人值守烧钱） |
| 可插拔 tick | 内置 ticker ‖ Chronos webhook（闲置可 scale-to-zero） |

**对 BH：** ② 层语义几乎应对齐 Hermes；字段用我们的 P8 名。底座已有 `hermes/` 学习笔记，重设计应 **精读 cron/ 源码目录**（`jobs.py` / `scheduler.py` / `cronjob_tools.py`），而不是再发明作业模型。

---

#### A2. AnythingLLM Scheduled Jobs（产品需求级）

- Repo: https://github.com/Mintplex-Labs/anything-llm (~64k★)
- Issue: [#5349 Scheduled Jobs](https://github.com/Mintplex-Labs/anything-llm/issues/5349)

**可抄产品清单（即使实现未全落地，需求列表本身是成熟清单）：**

- CRUD + enable/disable + Run Now
- 每作业工具/技能选择
- 执行轨迹 + 跑史已读未读
- 并发上限、超时、冷启动孤儿 run 标记失败
- 完成后可 fork 进对话线程 / push 通知

**对 BH：** 运维台「跑批」模块验收清单可直接改编；不必 fork 其仓库。

---

### B. OpenCode 生态调度（贴 Runner①）

#### B1. opencode-scheduler — **OpenCode 侧主对标**

- Repo: https://github.com/different-ai/opencode-scheduler (~462★，npm 有周下载)
- 机制：自然语言/cron → 写 job 文件 → **OS 原生定时器** → supervisor → `opencode run`

| 平台 | 后端 |
|------|------|
| macOS | launchd |
| Linux | systemd --user（无则 crontab fallback）|
| Windows | schtasks |

工具面：`schedule_job` / `list_jobs` / `update_job` / `delete_job` / `run_job` / `job_logs` …

**优于桌面样例处：** 不常驻 Node cron 进程；重启/睡眠后由 OS 负责；跨平台；社区在用。

**对 BH：** Runner 实现应优先评估 **「控制面 tick 触发 → 调 OpenCode」** vs **「控制面只登记、触发交给 OS timer」**。样例的进程内 croner 是弱形态。

#### B2. 其它 OpenCode 调度（参考，非主轮子）

| 项目 | 星数 | 备注 |
|------|------|------|
| tessellate-digital/opencode-routines | ~17 | 自托管 routines + Web UI + cron/fs/API 触发 |
| EmilioEsposito/opencode-routines | ~0 | scheduler 硬分叉；同会话 loop + 独立 schedule |
| jdormit/opencode-tasks | ~6 | md frontmatter 任务 + 60s daemon |

---

### C. 多 Agent 批跑 / 编排

#### C1. Maestro (~3.2k★)

- https://github.com/RunMaestro/Maestro
- Auto Run & Playbooks：markdown 清单批跑；**每任务新会话**；CLI 可挂 cron/CI
- 支持 Claude Code / Codex / **OpenCode** 等

**对 BH：** `workflow` 型「按清单推进」可参考 Playbook；AGPL 许可 → **只借鉴模式，不整仓引入**。

#### C2. Shannon (~2.2k★)

- https://github.com/Kocoro-lab/Shannon
- Temporal 工作流；`/api/v1/schedules` CRUD + pause/resume/runs
- 生产向：token budget、人审、time-travel

**对 BH：** 若未来要「跨机器可靠跑批」，借鉴 schedules API + Temporal；v1 不必上 Temporal（过重）。

---

### D. 经典作业调度 UI（运维台壳模块）

#### D1. Cronicle (~5.8k★)

- https://github.com/jhuckaby/Cronicle
- Node 分布式 cron + **Web UI** + 实时日志 + REST + webhook
- 事件：定时 / 重复 / 立即跑；插件任意语言

**对 BH：** 运维台「跑批」页的信息架构（作业列表、最近运行、live log、API Key）可对标；执行体换成 Runner+LoadResult，不是 shell plugin。

---

## 3. 与桌面样例 / P8 三角对照

| 能力 | LLM Scheduler 样例 | Hermes | opencode-scheduler | Cronicle | P8 目标 |
|------|-------------------|--------|--------------------|----------|---------|
| 作业真相 | 任务目录 | jobs.json | ~/.config/opencode/jobs | 服务端 DB | 控制面作业表 |
| 触发 | 进程内 croner | gateway tick | OS timer | 多机 scheduler | 底座调度② |
| 执行 | OpenCode SDK | AIAgent | `opencode run` | shell/plugin | Runner① |
| 新会话 | session 策略 | 默认新会话 | 每次 run | N/A | P8.3 |
| 投递 | result.txt | 多目标 delivery | 日志文件 | webhook | 投递声明 |
| 管理 UI | 独立 Vue | CLI/工具/部分 dashboard | 无独立台 | 成熟 Web | **运维台模块** |
| Pack/workflow | 无 | 弱（skill） | 无 | 无 | BatchContract③ |
| 反递归 | 未见 | 有 | 未见 | N/A | P8.8 |

---

## 4. 建议改造策略（不造轮子）

```text
协议与作业模型  ←── 精读 Hermes cron/（已是 P8 意向）
         │
调度触发策略    ←── 二选一深挖：Hermes tick  ‖  opencode-scheduler OS timer
         │
Runner(OpenCode)←── 吸收样例 SDK 韧性 + scheduler 的 opencode run/日志
         │
运维台模块 UX   ←── Cronicle 信息架构 + AnythingLLM #5349 验收清单
         │
workflow 形态   ←── Maestro Playbook（模式）+ 自有 BatchContract
```

**禁止：** 再设计一套与 Hermes 无关的「全新作业状态机」；再写一个独立 Vue 跑批站（样例路径）；把 OpenCode 细节写进②层契约。

---

## 5. 下一步深挖清单（设计前必读）

优先级从高到低：

1. Hermes：`cron/jobs.py` · `cron/scheduler.py` · delivery · no_agent · 反递归  
2. opencode-scheduler：job 文件 schema · supervisor · Windows schtasks 限制  
3. Cronicle：事件/作业 UI 与 REST 资源划分（只看产品结构）  
4. Maestro：Playbook / Auto Run 与「每任务新会话」  
5. 样例：仅作 SDK 连接与任务目录落盘补充  

---

## 6. 调研缺口

- 本机 `gh` CLI 不可用，星数以 API/网页为准，后续可再核一次。  
- AnythingLLM Scheduled Jobs 以 Issue 需求为主，需再确认主分支是否已合入实现。  
- Hermes 星数极高、issue 量极大，对标应 **盯 cron 子系统**，勿被整仓体量带偏。
