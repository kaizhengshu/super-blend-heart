# BH Mission Studio · 可操作编排 DEMO

> 先读：[单文件架构说明](../architecture.html)（讲清楚四层、六个对象、状态机与落地路线）
> 单文件零依赖：双击 `index.html`（或 `open-demo.bat`）即可用。不需要装 Node、不需要起服务。
> 目的：把「Mission + Mandate + Report + Attention + Eval」这套概念，落成一个**能连线、能配置、能跑、能审批、能重试**的东西。

![编排画布](./preview-simple.png)

> 默认「简洁」：左侧任务清单 + 中间画布 + 右侧计划/审批；点右上「详细」才展开 Pack 目录、报告、覆盖矩阵、授权/上下文/异常策略等。

### 交互

- **Pack 拖入画布**：左侧切到「Pack」，拖卡片到画布即创建任务；也可点卡片上的「＋」或点选高亮同类节点。
- **Pack 搜索**：输入关键词过滤。
- **撤销 / 重做**：↶ / ↷ 或 Ctrl+Z / Ctrl+Shift+Z。
- **多选**：Ctrl / ⌘ 点击节点多选；右侧出现批量审批、批量删除。
- **右键菜单**：节点上右键可查看、复制、删除；画布右键可添加任务、自动布局、适应窗口。
- **缩放**：左下 − / % / ＋ / ⤢，滚轮缩放，节点吸附 10px 网格。
- **缩略图**：右下角小地图，点击可跳转视野。
- **空状态**：画布没有节点时提示「从左侧 Pack 拖一个任务到这里」。
- **任务 / Pack 双栏**：默认任务清单，需要装配时切到 Pack。
- **简洁 / 详细**：默认简洁；详细模式才显示高级设置。

![Pack 拖入](./preview-pack.png)

融融接管（1 点 / 2 点 / 3 点计划 + 人工验收）：

![融融的计划](./preview-mission-approval.png)

团队模板一键应用：

![团队模板](./preview-templates.png)

运行中（阶段泳道 + 活跃连线 + 状态）：

![运行中](./preview-running.png)

---

## 1. 它是什么

一个可以**手动编辑 DAG + 模拟运行**的编排工作台：

- 左侧：**Pack 目录**（7 个，标了 GitHub 出处与 star）、添加节点、DAG 校验
- 中间：**可操作画布**——按阶段分列（调研 / 设计 / 实现 / 验证 / 发布），拖节点、从右侧圆点拖到目标节点连线、滚轮缩放、空白拖动平移
- 右侧：**节点详情 / 事件流 / 报告 / 覆盖矩阵**——改 Pack、写范围、Brief；闸门到了在这里审批
- 顶部：运行 / 单步 / 重置 / 速度 / 自动通过 / 自动布局 / 适应窗口 / 导出 / 导入

### 界面上的几个设计

- **阶段泳道**：每列一个阶段，顶部有颜色条和标签，DAG 一眼能看出走到哪一步。
- **正交连线**：跨阶段走列间通道（先横、再竖、再横），不穿过卡片；同阶段走左侧绕行。
- **状态可视化**：节点边框/底色/底部进度条 + 右下角图例（未开始 / 执行中 / 待审批 / 完成 / 失败）。
- **注意力优先**：闸门一到，画布上该节点变琥珀色脉冲，右侧直接给结构化选项，头部出现「N 项待你决定」。

### 快捷参数

| URL | 作用 |
|---|---|
| `index.html?autoplay=1&auto=1` | 自动跑完整场景（演示/录屏） |
| `index.html?autoplay=1&auto=0` | 跑到闸门 / 卡壳停下，展示人工交互 |
| `index.html?scenario=stuck&autoplay=1&auto=0` | 直接看卡壳的五种处理 |
| `index.html?scenario=mission&autoplay=1&auto=0` | 看融融按 1:00 / 2:00 / 3:00 派工，并在设计完成时停下等你验收 |
| `index.html?node=design` | 打开时选中「迁移方案设计」，看开题与进度文件 |
| `index.html?tab=coverage` | 直接打开 40 条覆盖矩阵 |
| `index.html?tab=events` | 直接打开事件流 |

### 能验证的十一件事

1. **并行**：`maxParallel` 控制同时跑几个，超出排队。
2. **依赖**：上游没完成，下游不会启动；连线会做环检测。
3. **写冲突**：两个节点写范围重叠时，调度器会串行（如 `src/**` 与 `src/api/**`）。
4. **人工闸门**：跑到闸门停下来，右侧给出结构化问题 + 选项 + 影响；通过才解锁下游。
5. **失败重试**：`test` 节点第一次故意失败，只重跑它和下游，上游结果保留。
6. **不同场景用不同 Pack**：迁移、白皮书、故障应急、卡壳四套场景，节点按需选 Pack。
7. **BH 任务矩阵**：右侧「覆盖」页签直接跑 40 个用例，覆盖 prompt/workflow/script × manual/cron/retry × 18 种终态。
8. **开题与进度**：节点详情能看 `task-topic.md`、`topic-progress.md` 的真实字段和可直接跑的开题命令。
9. **触发与模板**：节点只写「依赖 + 不早于时刻」，不单独 cron；job 片段为一次性（`runOnce`）。
10. **卡壳处理**：卡住时给五种选择——继续等 / 催办 / 强制完成 / 转人工重做 / 重规划。
11. **上下文记录**：每个节点/ Mission 有一条隔离记录（contextId、装载清单、证据、收件箱、检查点）；父只读报告与证据。

---

## 2. 五个场景

| 场景 | 节点 | 关键路径 | 用到的 Pack |
|---|---|---|---|
| 支付网关 v2 迁移 | 13 | 调研并行 → 设计 → 评审闸门 → 实现/审计/文档并行 → 联调（首次失败）→ 发布评审 → 归档 → 复盘 | research / superpowers / mattpocock / addy / anthropic / core |
| 行业白皮书调研 | 8 | 文献 + 数据并行 → 提纲 → 初稿 → 合规闸门 → 排版 → 发布 | research / science / anthropic / core |
| 融融接手的迁移任务 | 5 | 1 点调研 + 脚本并行 → 2 点设计（人工）→ 3 点实现（人工）→ 3:30 验证；融融收口 | research / core / superpowers / mattpocock / core |
| 线上故障应急 | 7 | 告警 → 影响面 → 取证 → 修复（首次失败）→ 验证 → 是否全量闸门 → 复盘 | addy / superpowers / mattpocock / anthropic / core |
| 卡住的研发任务 | 4 | 复现 → 修复（卡住）→ 验证 → 复盘；演示五种卡壳处理 | research / superpowers / mattpocock / core |

> 「首次失败」是刻意加的，用来看「失败 → 只重跑失败节点及下游」的交互。不想看可以在 `engine.js` 里把对应节点的 `failOnce` 去掉。

---

## 3. Pack 目录（含出处）

| Pack | 出处 | Stars（2026-11-22） | 适合 |
|---|---|---|---|
| superpowers | [obra/superpowers](https://github.com/obra/superpowers) | 323,978 | 方案设计、TDD、评审、复杂迁移 |
| mattpocock | [mattpocock/skills](https://github.com/mattpocock/skills) | 330,256 | 前端、TypeScript、测试、联调 |
| anthropic | [anthropics/skills](https://github.com/anthropics/skills) | 198,878 | 文档/表格/PDF/演示稿 |
| addy | [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills) | 119,717 | 安全审计、性能、可访问性、上线检查 |
| research | [Imbad0202/academic-research-skills](https://github.com/Imbad0202/academic-research-skills) | 58,080 | 调研、文献、白皮书、方案对比 |
| science | [K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills) | 58,099 | 数据分析、统计、图表 |
| core | BH 自带 | — | 脚本、闸门、归档、复盘 |

**已装 vs 候选**：`superpowers`、`mattpocock` 是 BH 现有 Pack；其余四个是这次挑选的**候选 Pack**（有出处、有适用场景），演示里用来验证「按任务挑最合适的 Pack」。要真正落进 BH，需要把上游 skills 投影到 `skills/pack/<id>/` 并在 `registry/packs.yaml` 登记，属于下一步集成，不在本 DEMO 里伪造。

---

## 4. 和 BH 概念的对应

| DEMO | BH 里的位置 | 说明 |
|---|---|---|
| Mission | 题 + 运行记录之上的一层（提案） | 演示里是一张 plan；真实落地是父题 + 子题 |
| Mandate | 右侧 Mission 概览里的「授权单」 | 范围 / 强度 / 策略版本 / 命中规则 |
| Eval | 场景里的 `admit` 节点 | 演示只做了脚本化准入；真实是 Gate + 研判 |
| Report | 事件流 + 报告 tab + 节点详情 | 真实对应 `batch_completion` 扩展六态 |
| Attention | 闸门停下来时的结构化提问 | 真实对应可恢复的审批闸门 |
| Assignment | 一次派工 / 一个 run | 真实对应现有 run |
| Pack | 左侧目录 + 节点 Pack | 真实对应 `registry/packs.yaml` |
| 写范围 | 节点 `writeScope` | 真实可用于并行写冲突守卫 |

---

## 5. 自测（已跑通）

```bash
# 1) 逻辑引擎：9 项
node tests/engine.test.mjs

# 2) BH 任务矩阵：40 个用例 / 18 种终态 / 27 个错误码
node tests/bh-matrix.test.mjs

# 3) BH 契约兼容：用 BH 真实解析器读回开题文件与进度账本
node tests/bh-contract.test.mjs

# 4) DOM 交互：需要 jsdom（临时安装即可）
#   npm install jsdom --prefix %TEMP%\bh-jsdom
set JSDOM_PKG=%TEMP%\bh-jsdom
node tests/ui.smoke.mjs
```

最近一次结果：

```text
engine tests : 21 passed
bh matrix   : 40/40 cases passed
bh contract : 6 checks passed
ui smoke    : all ui checks passed
  - 迁移场景 13 节点渲染 / 增删节点 / 点击详情
  - 覆盖页签渲染 40 行、0 失败
  - 跑到闸门 -> waiting_human -> 点击通过 -> 解锁
  - 自动通过 -> 跑完，进度 100%，报告 14 条，含 1 次失败 + 1 次重试
  - 白皮书、故障应急场景均跑通
```

矩阵覆盖的任务语义：

![闸门等待人工](./preview-gate.png)

| 维度 | 覆盖 |
|---|---|
| 任务类型 | prompt、workflow（带题目录）、script |
| 触发 | manual、cron、retry |
| 完成 | success、incomplete（询问用尽）、forceComplete + 环境阻塞 |
| 失败 | error（权限拒绝 / load error / 契约缺失 / 校验失败 / 题目录不存在 / 输出不一致）、timeout、cancelled、orphan_failed |
| 人工/监看 | question_blocked、needs_user、supervisor_exhausted、supervisor_rejected |
| 并发/资源 | skipped_overlap、skipped_topic_busy、skipped_global_busy、skipped_pack_busy、skipped_opencode |
| 研发题状态 | 契约缺失 / 校验失败（T03 类）/ 锁定 / 系统 ID 为空 / 续跑 / 输出目录不一致 |
| 预算/闸门 | budget_exceeded（paused）、gate approve、gate reject → replanning |

---

## 6. 文件说明

| 文件 | 作用 |
|---|---|
| `index.html` | 页面骨架（经典 script，file:// 可直接开） |
| `styles.css` | 样式 |
| `engine.js` | 场景、Pack、图校验、布局、Mission 模拟器（Node/浏览器通用） |
| `app.js` | 画布交互、详情面板、运行控制 |
| `tests/engine.test.mjs` | 纯逻辑测试 |
| `tests/ui.smoke.mjs` | jsdom 交互冒烟 |
| `open-demo.bat` | 双击打开 |

---

## 7. 参考了哪些实践

- **DeepSeek Super-agent 原型**（`docs/000–003`）：Ticket/Mandate/Assignment/Report/Attention/Eval 的语义，`observe/auto`，订阅直通。
- **React Flow / n8n / Dify**：连线画布、节点详情抽屉、执行状态画在节点上的交互形态（本 DEMO 用原生 SVG 实现，不引依赖）。
- **Vibe Kanban / Factory**：任务状态与「在等谁」优先的呈现。
- **GitHub 高星 skills 仓库**：上表六个 Pack 的出处。

> 关于小红书：这类内容多为二次转述、且没有出处；本次按「小红书看线索、GitHub 找源码」的方式处理，Pack 与机制都以仓库/官方文档为准。
