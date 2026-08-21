# 跑批重设计 · 讨论记录

> 2026-08-06 起  
> 流程：澄清目标 → 方案对比 → 分节设计 → 升格 `specs/`

---

## 已完成

- [x] 源样例还原 → [`00-source-llm-scheduler.md`](./00-source-llm-scheduler.md)
- [x] 与 P8 / 现行底座对照 → [`01-gap-vs-p8.md`](./01-gap-vs-p8.md)

## 进行中

- [x] 澄清 v1 成功标准与范围 → **C**
- [x] GitHub 跑批对标 → [`02-github-benchmark.md`](./02-github-benchmark.md)
- [x] 控制台架子对标 → [`03-console-shell-benchmark.md`](./03-console-shell-benchmark.md)
- [x] Q2 澄清：要**大控制台架子**，首期内容可只有跑批
- [x] 锁定控制台壳技术（Q4）→ **A · Vue Vben Admin 裁剪**
- [ ] 锁定跑批主参考轮子（Q3，可与 Q5 一并）
- [x] 用户审阅 spec → **方案完善版已写入 spec**
- [x] 题目进度 ↔ Job 关联交互 → [`../specs/2026-08-06-控制台-题目进度与作业关联-design.md`](../specs/2026-08-06-控制台-题目进度与作业关联-design.md)
- [x] 全分支闭环模拟 → spec §13
- [ ] 实现计划细化（plans 草案已有，开工前逐 Task 展开）
- [ ] 实现 P0→P1

## 方案文档

- **Spec：** [`../specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md)
- **Plan（草案）：** [`../plans/2026-08-06-控制台与跑批-plan.md`](../plans/2026-08-06-控制台与跑批-plan.md)

---

## Q1 — v1 范围

### 决议（2026-08-06）

**选 C：按已签收 P8 全开设计**

- `prompt` + `workflow` / BatchContract + Pack 批跑适配③ + 运维台面
- **运维台是框**（控制面独立产品壳）；**跑批是框内模块**（不是独立小站）
- 产品约束：跑批管理 UI **挂在运维台内**，不另起一套管理站（区别于 LLM Scheduler 样例的独立 Vue 站）

### 范围含义（设计目标，非一次实现切片）

| 层 | 本次设计要覆盖 |
|----|----------------|
| ② 底座跑批 | 作业表、调度、启停、立即跑、跑史、投递声明 |
| ① Runner SPI | 可插拔；首实现 OpenCode SDK（吸收样例工程细节） |
| ③ Pack 适配 | BatchContract、可批跑入口登记、流程型编辑表单数据 |
| 运维台 | 壳内「跑批」模块：CRUD / 启停 / 立即跑 / 最近记录；workflow 编辑走 ③ |

---

## Q2 — 运维台框现状

### 决议（2026-08-06）

用户澄清：**需要大的控制台架子**；内容现在可以只有跑批。  
即：一并设计 **Console Shell（模块槽）+ Batch 为首个 live 模块**；其它模块侧栏占位。  
→ 对应原选项 **A**（壳 + 跑批模块同设计）。

---

## Q4 — 控制台壳技术

### 决议（2026-08-06）

**选 A：Vue Vben Admin 裁剪作壳**

- 侧栏 + 顶栏 + 模块路由槽；首期只实装 Batch 模块
- 其它模块（Docs / Review / System）侧栏占位
- 实现策略：**裁剪脚手架**，不背 Vben 全量 demo
- UI 套件：优先 **Element Plus** 变体（与桌面样例栈一致）；也可 Ant Design Vue 变体

---

## Q5 — 整体架构取向

### 决议（2026-08-06）

**选方案 1（推荐）：分层单体 · 控制面真相 + 独立调度守护**

- `bh-web/` — 单层 Vite 壳（控制台页面；可迁仓外）
- `tools/bh-console-api/` — BFF + 托管 bh-web/dist
- `control/batch/` — 作业 SSOT
- `tools/bh-scheduler/` — Hermes 式 tick 守护
- `tools/bh-batch-runner/` — Runner SPI；首实现 OpenCode
- `.opencode/lib/bh-batch-*` — Pack 适配③

跑批参考轮子默认锁定：Hermes + opencode-scheduler + Cronicle IA。

**定稿 spec：** [`../specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md)

---

## 进行中

- [x] 2–3 种架构取向 → 方案 1
- [x] 分节设计 → 已写入 specs
- [ ] 用户审阅 spec
- [ ] 升格后写 implementation plan


- 用户要求：基于样例写**更好**的进 blend-heart 方案；设计先放本目录。
- 协议基线 P8.1–P8.13 仍有效作意图；实现路径可重开，勿复活 `batch-jobs.yaml` / `bh-batch*` 旧路径除非新设计明确沿用。
- 仓库内尚未检出运维台实现代码；目前多为协议/图占位——以用户「打的框」表述为准，Q2 澄清。
- **不造轮子：** 用户强调先对标高星再设计；建议三层借：Hermes（语义）+ opencode-scheduler（Runner/触发）+ Cronicle（运维台模块 UX）。
