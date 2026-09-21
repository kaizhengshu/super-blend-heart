# blend-heart 融核进化——万法皆插件提效实践

# 一、为什么做：方法千变万化，底座一以贯之

## 痛点：方法常换，环境易踩踏

业界主流的 AI 开发工作方式更新很快，会换、也会淘汰，各有适用场景：

| 典型场景 | 需要的方式 |
|----------|-----------|
| 一两处小改、问一句 | 轻量问答 |
| 完整需求 / 架构材料、多角色协作 | BMAD |
| 方案没定，想先想清楚再写码 | Superpowers |
| 真工程技能组合（grill / TDD / 规格化，小步可组合） | Matt Pocock |
| ……（更多场景） | ……（更多方式，持续接入） |

除了以上举例，还有更多优秀工作方式和不同类型的工作模块会持续接入；随着环境变化，这些方式与模块还会被持续替换，大家也都有尝试新功能的需求。

一个团队往往白天用一套，晚上运行代码审查又切另一套，还会不断引入新的。不同方法各带一套环境，还容易互相踩踏。问题不在方法太多，而在缺一个稳定的底座去承接这些变化。

## 解法：把可变的都做成插件

blend-heart 是一套面向 OpenCode 的 AI 开发底座，把工作方式包、能力、参考文档、技能统一插件化。解法是：把可变的都做成插件，由底座统一管理——底座负责装载、进度、定时任务与监控，以不变应万变。

| 插件化对象 | 插入方式 | 底座统一管什么 |
|-----------|--------|----------------|
| 工作方式 | 登记层 + 内容层 | 装载结果唯一出口 |
| 能力 | 能力清单 + 每套声明挂不挂 | 运行时按当前方式接线 |
| 参考文档 | 文档登记 + 全局索引 ⊕ 方法索引 | 只读该读的，不整包塞 |
| 技能 | 四槽 | 各槽按时机挂载 |

## 三个关键设计

**工作方式定制。** 每种工作方式带独有的一套环境——系统提示词、技能、参考文档。底座为每种方式留一个独立插槽：选哪套装配哪套，未选的不进会话，互不干扰。

**进度统一。** 各工作方式阶段不同，底座用两个统一文件控制进度：

| 文件 | 作用 | 关键字段 |
|------|------|----------|
| `task-topic.md` | 需求契约：需求是什么 | 需求名、工作方式、系统 ID |
| `topic-progress.md` | 进度记录：做到哪、下一步 | `summary` / `next` / `native_hint` |

**横切能力。** 有一类能力与具体方法无关但每套都用得到（改文件读附近约定、压缩还原、空闲提醒续跑）。做成能力插件化：登记 + 声明 + 运行时接线，不必逐套复制。

## 统一带来的五件事

| 统一带来的 | 具体含义 |
|-----------|----------|
| 断点续跑 | 不同工作方式的任务，按同一套进度记录接续执行 |
| 输出管理 | 产物写到各自工作方式的目录，谁产出的一目了然 |
| 能力插件化 | 横切能力登记 + 声明 + 运行时接线，一次接入、处处复用 |
| 监控加强 | 晚上无人值守时的自动监控、失败告警 |
| 充分利用算力 | 晚上机器和算力空闲，把可自动化的任务排到夜间 |

**底座只做一件稳定的事：把插进来的东西算成统一的一份结果，交给运行宿主。**

# 二、架构解析：分层结构与运行机制

## 2.1 文件树：每层放什么

从磁盘视角看。下面这棵树相对 `blend-heart/`，`#` 后面是注释：

```text
blend-heart/                       # 底座仓库（控制面）
├── config/                        # 本机配置
│   └── project_map.md             # 本机：系统ID ↔ 仓库路径（不进 Git）
├── control/                       # L1 入口面：你的选择 + 定时任务
│   ├── pack-load.yaml             #   当前选中的工作方式
│   ├── continuation/              #   空闲提醒的参数
│   ├── compaction-preserve/       #   压缩还原的参数
│   └── batch/                     #   定时任务：模板 / 作业 / 执行历史 / 队列
├── registry/                      # L2 登记册：三张登记表
│   ├── packs.yaml                 #   工作方式登记
│   ├── system-capabilities.yaml   #   横切能力登记
│   └── doc-index.yaml             #   文档登记
├── packs/<id>/                    # L2 工作方式正文：阶段、提示词、派活
├── skills/                        # L2 技能四槽
│   ├── global/  pack/  hourly/  local/
├── standards/  docs/              # L3 规范、手册、技术栈
├── .opencode/                     # L4 运行宿主：3 个插件 + 逻辑库
├── bh-web/  bh-agent/             # L4 观测面：控制台 · 融融
├── tools/  verification/          # 维护命令 · 调度 · 接口 · 测试
└── vendor/                        # 上游工作方式的只读镜像
```

一句话记住分层：**改哪一层，问的是「这属于什么」；不是什么都往全局塞。**

## 2.2 全套架构图（运行层）

```mermaid
flowchart TD
  subgraph L1[L1 入口面]
    A[你的选择<br/>pack-load.yaml] --> B[定时任务<br/>control/batch]
  end
  subgraph L2[L2 控制面核心]
    C[登记册 registry] --> D[装载 resolveLoadResult]
    D --> E[技能四槽 · 文档地图 · 产物根]
    F[调度器 bh-scheduler] --> G[执行器 Runner + OpenCode]
  end
  subgraph L3[L3 支撑内容]
    H[规范 standards · 手册 docs · 本机地图]
  end
  subgraph L4[L4 适配与观测]
    I[运行宿主 .opencode 3 插件]
    J[控制台 bh-web]
    K[融融 bh-agent]
  end
  subgraph L5[L5 任务现场（仓库外）]
    L[需求产物 ../design-docs]
    M[业务仓库]
  end
  A --> D
  B --> F
  D --> I
  I --> L
  G --> L
  C --> H
  F --> J
  G --> K
  L --> J
```

读图方法：每层只承担本层职责。上层的选择流进登记册，登记册算出「装载结果」交给运行宿主；定时任务走自己的调度和执行，夜间不修改白天的选择。

## 2.3 通用能力的登记与装载

底座用三张表登记「可插拔」的东西：

| 登记表 | 文件 | 登记什么 |
|--------|------|----------|
| 工作方式登记 | `registry/packs.yaml` | 名字、入口 Agent、产物目录、挂哪些技能、选择编号 |
| 横切能力登记 | `registry/system-capabilities.yaml` | 有哪些共用能力、默认挂不挂 |
| 文档登记 | `registry/doc-index.yaml` | 约定、路径、本机地图、常用手册的入口 |

**登记的意义**：把「会变的内容」和「稳定的底座」解耦。底座只认登记册这个固定接口，不认具体哪套方法。

| 登记解决什么 | 没有登记会怎样 | 有登记之后 |
|-------------|---------------|-----------|
| 统一发现 | 方法/能力/文档散在代码里 | 底座统一从登记册读「有什么」 |
| 插拔 | 加、减、换方法都要改运行宿主 | 只改登记 + 建内容目录 |
| 统一装载 | 底座不知道当前有哪些东西 | 按登记册统一算一份装载结果 |
| 统一管理 | 各自为政，无法统一续跑/监控 | 底座统一监控所有插入的东西 |

```mermaid
flowchart LR
  subgraph BASE[稳定的底座]
    REG[登记册<br/>packs.yaml<br/>system-capabilities.yaml<br/>doc-index.yaml]
  end
  subgraph PLUG[会变的内容]
    P[packs/ 正文]
    S[skills/ 技能]
    D[docs/文档]
  end
  REG --- P
  REG --- S
  REG --- D
```

发起需求时，选中一个工作方式，底座算出**一份装载结果**（技能路径、权限、入口 Agent、产物根、文档地图），交给运行宿主。运行宿主只认这一份结果，不认「我是哪套方法」。

```mermaid
flowchart TD
  P[人选工作方式] --> W[写入 active_pack]
  W --> R[resolveLoadResult 计算装载结果]
  subgraph REGS[三张登记表]
    R1[工作方式登记 packs.yaml]
    R2[能力登记 system-capabilities.yaml]
    R3[文档登记 doc-index.yaml]
  end
  R1 --> R
  R2 --> R
  R3 --> R
  R --> O[运行宿主 OpenCode 只读消费]
```

这条白天通道只有一个出口。插件不许自己拼技能路径；运行宿主只读结果。

## 2.4 工作方式包（Pack）的登记、装载与运行

每个工作方式分两层：

- **登记层**（`registry/packs.yaml`）：插座。一行一个 Pack，登记 `label`、`entry`、`entry_type`、`agent`、`output`、`skills`。发起需求时从这里显示名字，选中后写入 `active_pack`。
- **内容层**（`packs/<id>/`）：插头。它是一层「薄接入壳」，只放入口说明、发现表、能力开关、压缩保全；方法正文不重写在这里，而是投影到技能树并只读上游镜像。

加一套方法 = 多登记一条 + 建一个薄接入壳 + 投影一份技能树，**不是多一个运行宿主插件**。

```mermaid
flowchart LR
  subgraph REG[登记层 · registry/packs.yaml]
    A1[superpowers<br/>entry: using-superpowers · agent: bh-superpowers<br/>skills: skills/pack/superpowers]
    A2[bmad<br/>entry: bmad-help · agent: bh-bmad<br/>skills: skills/pack/bmad]
  end
  subgraph SHELL[内容层 · packs/&lt;id&gt;/ 接入壳]
    B1[README.md<br/>入口 skill / 产物根]
    B2[doc-index.yaml<br/>发现与参考文档]
    B3[system-capabilities.yaml<br/>能力挂不挂]
    B4[compaction-preserve.yaml<br/>压缩保全参数]
  end
  subgraph BODY[方法正文 · 只读投影]
    C1[skills/pack/superpowers<br/>vendor/superpowers]
    C2[skills/pack/bmad<br/>vendor/BMAD-METHOD]
  end
  A1 --> K[发起需求]
  A2 --> K
  B1 --> RUN[运行]
  B2 --> RUN
  B3 --> RUN
  B4 --> RUN
  C1 --> RUN
  C2 --> RUN
```

官方方法 Superpowers 与 BMAD 的对照如下（它们就是底座通用的接入壳，正文来自上游 `vendor/`，底座不绑定任何一套）：

| 层 / 文件 | Superpowers | BMAD |
|-----------|-------------|------|
| 登记层 `registry/packs.yaml` | `entry: using-superpowers` · `agent: bh-superpowers` · `skills: skills/pack/superpowers` · `output: ../design-docs/superpowers` | `entry: bmad-help` · `agent: bh-bmad` · `skills: skills/pack/bmad` · `output: ../design-docs/bmad-output` |
| 接入壳 `packs/<id>/README.md` | 入口 skill 与产物根说明 | 入口 skill 与产物根说明 |
| 发现 `packs/<id>/doc-index.yaml` | `superpowers-workflow-map → README` | `bmad-workflow-map → README` |
| 能力 `packs/<id>/system-capabilities.yaml` | 就近读约定 / 压缩还原开，空闲提醒关 | 就近读约定 / 压缩还原开，空闲提醒关 |
| 压缩保全 `packs/<id>/compaction-preserve.yaml` | 本 Pack 覆盖（当前为空） | 本 Pack 覆盖（当前为空） |
| 正文投影 | `skills/pack/superpowers/` + `vendor/superpowers/` | `skills/pack/bmad/` + `vendor/BMAD-METHOD/` |

此外还有一份官方 Pack **Matt Pocock**（route `4`）：`entry: ask-matt`、`agent: bh-mattpocock`、`skills: skills/pack/mattpocock`、`output: ../design-docs/mattpocock`，把 mattpocock/skills 的 grill / TDD / 规格化 / 拆票等真工程技能作为小步可组合的技能集接入。

## 2.5 Skill的分层管理与按需挂载

技能不会一次性全部挂载。它们分四个槽，各有各的加载时机：

| 槽 | 目录 | 什么时候挂 |
|----|------|------------|
| 全局 | `skills/global/` | 始终挂载，每个会话都在 |
| 随工作方式 | `skills/pack/<id>/` | 选中对应工作方式后投影 |
| 按需 | `skills/hourly/` | 默认不自动加载，可按需常挂或写进定时任务 |
| 本机草稿 | `skills/local/user/` | 只有你这台机器，不提交 |

## 2.6 横切能力的配置与加载

横切能力（改文件读附近约定、压缩还原、空闲提醒）不写进运行宿主插件列表，而是登记在能力清单里，再让每个工作方式声明「挂不挂」。

目前以三项能力为例：

| 能力 | 干什么 | 默认 |
|------|--------|------|
| 就近读约定 | 改文件后注入附近的 `AGENTS.md` | 关 |
| 压缩还原 | 会话压缩前保全进度、压缩后恢复 | 关 |
| 空闲提醒 | 会话空闲时弱催办续跑 | 关 |

```mermaid
flowchart TD
  D[registry/system-capabilities.yaml<br/>全局底线] --> M[合并 default + 该工作方式覆盖]
  P[packs/id/system-capabilities.yaml<br/>这套方法挂不挂] --> M
  M --> E[platform.effective]
  E --> H[运行宿主按结果挂 hook 或工具]
```

以后新增横切能力，只需登记并让各工作方式声明，不必复制插件。

## 2.7 定时任务设计

白天在 IDE 里工作，晚上机器空闲。定时任务把可自动化的任务排到夜间继续执行，且**不修改白天的选择**。

```mermaid
flowchart TD
  subgraph UI[控制台]
    A1[任务模板（平台 + 自定义）]
    A2[我的任务 jobs.yaml]
    A3[立即执行 / cron 到点]
  end
  subgraph SCHED[调度]
    B1[触发队列 trigger-queue]
    B2[调度器 bh-scheduler<br/>过闸门 / 回收心跳]
    B3[执行历史 runs]
  end
  subgraph RUN[执行]
    C1[执行器 Runner]
    C2[OpenCode 新会话]
    C3[需求产物目录]
  end
  subgraph WATCH[监控]
    D1[提示词验收]
    D2[融融监看]
  end
  A1 --> A2
  A2 --> A3
  A3 --> B1
  B1 --> B2
  B2 -->|通过闸门| C1
  B2 --> B3
  C1 --> C2
  C2 --> C3
  C2 --> D1
  C2 --> D2
```

这里的关键是**还原任务的执行环境**：一次夜间任务不在白天的会话上继续，而是按作业定义，把该需求的工作方式、技能、参考文档、入口 Agent、产物目录**重新装配成一份完整环境**，再新开会话执行。夜间装载走 `resolveBatchLoadResult()`，读的是作业上的 `packId` 或 `skillPaths`，**绝不修改白天的 `active_pack`**。

```mermaid
flowchart LR
  J[作业定义<br/>packId / skillPaths / 研发 Id] --> R[resolveBatchLoadResult<br/>重新装配执行环境]
  R --> E[技能 + 文档 + Agent + 产物目录]
  E --> S[新开会话执行]
  S --> O[只写需求产物目录]
```

### 2.7.1 职责划分

| 进程 | 职责 |
|------|------|
| 控制台接口 | 托管页面、接收操作；写作业定义、自定义模板与入队 |
| 调度器 | 每 60 秒扫一轮、过闸门、回收心跳；写执行历史 |
| 执行器 | 调用 OpenCode 新建会话执行任务；写本次日志、心跳与投递报告 |
| OpenCode | 执行 AI 会话；写需求产物目录 |

```mermaid
flowchart TD
  U[你点立即执行 / cron 到点] --> API[控制台接口]
  API --> Q[入队 trigger-queue]
  Q --> S[调度器下一轮 tick]
  S --> G{过闸门?}
  G -->|否| SK[写 skipped 执行历史，不投递]
  G -->|是| RN[写入 running 并启动执行器]
  RN --> R[Runner 新会话执行]
  R --> HB[每 30 秒写一次心跳]
  R --> D[终态 success 或 error]
  S --> ST{running 且心跳过期}
  ST -->|是| OF[标 orphan_failed 释放占用]
```

### 2.7.2 关键参数

```text
control/batch/scheduler.yaml   # 定时任务关键参数，可调
```

| 参数 | 默认值 | 控制内容 |
|------|--------|------------------|
| 调度周期 `tickIntervalMs` | 60 秒 | 调度器多久扫一轮：看 cron 是否到点、过闸门、回收过期心跳 |
| 全局并发上限 `globalMaxRunning` | 2 | 全站同时「运行中」的任务上限 |
| 心跳间隔 `heartbeatIntervalMs` | 30 秒 | 执行方多久写一次存活时间（`lastHeartbeatAt`） |
| 心跳过期 `heartbeatStaleMs` | 120 秒 | 多久没心跳就判定「已死」，标 `orphan_failed` 并释放占用 |
| 全局满员策略 `onGlobalBusy` | queue | 全局并发满时的处理方式：`queue` 排队，`skip` 跳过 |

### 2.7.3 并发与纪律

| 规则 | 值 / 行为 |
|------|-----------|
| 不同需求并行 | 允许，受全局上限（默认 2）约束 |
| 同一个需求并发 | 禁止，同一需求同时只允许一个执行 |
| 续跑作业数 | 每个需求最多一条；再配返回 `422` |

### 2.7.4 任务类型与用法

| 类型 | 绑定 | 执行方式 |
|------|------|--------|
| 续跑任务 | 一个需求的研发 Id | 读进度记录的 `next` 继续推进 |
| 新任务（Pack 任务） | 不绑具体需求 | 按所选工作方式执行 |
| 提示词任务 | 不绑工作方式 | 按行声明技能，直接发提示词 |

### 2.7.5 模板：定义执行内容

底座预置三条模板，**仅作示例，请按团队实际情况调整调度与提示词**：

| 模板 | 类型 | 示例调度 | 说明（举例） |
|------|------|----------|--------------|
| Code Review | 提示词任务 | 每天 02:00 | 挂代码审查技能，审查当前改动 |
| 单元测试 | Pack 任务 | 每天 03:00 | 按日常开发（团队默认）方式补单元测试 |
| 续跑推进 | 续跑任务 | 每天 04:00 | 读进度记录按 next 推进 |

模板是样板，作业是实例，执行历史记录每一次执行。点模板的「创建」只是预填编辑页，落盘仍是作业文件。**模板不能直接点「立即执行」。**

底座预置模板（只读）在 `control/batch/platform-templates.yaml`；自定义模板在 `control/batch/templates.yaml`；作业实例落盘到 `control/batch/jobs.yaml`。要改预置口径，正确做法是在控制台点模板「创建」生成自定义模板或作业后再改，不建议直接改预置文件。

## 2.8 定时任务的监控：提示词验收 + 融融监看

晚上没人值守，任务可能停在半路。底座做了两层自动监控，作业上二选一：

1. **提示词验收（提示词级验收）**：执行空闲后发一条「完成问询」，执行方必须回结构化 JSON，`completed: true` 才算完成。成本低，适合「做完说一声」的短任务。
2. **融融监看（AI 代答级监控）**：执行空闲后把最新回复交给融融，由她代答、确认缺口、拦住危险操作（规则在「定时任务 → 融融监看」页配置）。

| 模式 | 成本 | 能力范围 | 适合 |
|------|------|----------|------|
| 提示词验收 | 低 | 只判断是否完成 | 「做完说一声」的短任务 |
| 融融监看 | 高（多一轮模型调用） | 代答、判缺口、拦红线 | 需要监控的长任务 |

```mermaid
flowchart TD
  E[执行会话空闲] --> SW{本作业开了融融监看?}
  SW -->|否| L1[提示词完成问询]
  SW -->|是| RR[融融读最新回复]
  L1 --> J{completed true?}
  J -->|是| OK[本轮完成，写执行历史]
  J -->|否| MORE[按 summary 继续或记阻塞]
  RR --> ACT{融融判一个动作}
  ACT -->|verified| OK
  ACT -->|confirm| ANSWER[融融核对需求与进度<br/>回复问题让执行 Agent 继续]
  ACT -->|needs_user| STOP[停，等人看对话]
```

# 三、控制台：全局看板

启动：在 `blend-heart/` 根目录双击 `start-bh-web.bat`（启动控制台网页并打开浏览器）：

| 系统 | 命令 |
|------|------|
| Windows | `start-bh-web.bat` |

控制台地址 `http://127.0.0.1:8787`，顶栏需显示「OpenCode 已连接」。下面截图来自示例需求「全流程演练0818」。

## 3.1 控制台侧栏结构

按左侧导航的目录结构，逐项说明（`#` 后是注释）：

```text
融融助手                    # 问答入口：询问底座用法、某需求当前进展
├── 做事                    # 日常高频操作分组
│   ├── 研发任务             # 需求列表：看进度、改进度、加入定时
│   └── 定时任务             # 定时 / 夜间任务分组
│       ├── 任务模板         # 只读样板（Code Review / 单元测试 / 续跑推进，举例）
│       ├── 我的任务         # 作业实例：启停、立即执行
│       ├── 执行历史         # 每一次 Run：日志、融融报告
│       └── 融融监看         # 夜间监控口径：轮次、空闲多久问询
├── 设置                    # 底座配置分组
│   ├── 工作方式(Pack)       # 工作方式配置
│   │   ├── pack列表         # 已登记的几套方法、各自详情
│   │   └── 加载配置         # 当前选中的工作方式、禁用清单
│   └── 环境与能力           # 环境与横切能力
│       ├── Skills           # 四槽里的技能
│       ├── 平台能力         # 横切能力的开关与参数
│       ├── 系统仓库         # 本机地图：系统 ID ↔ 路径
│       └── 本机环境         # 本机工具链（mvn / JAVA_HOME / MySQL）配置与探测
└── 帮助                    # 文档分组
    ├── 使用说明             # 术语与三条常用路径
    └── 架构图               # 分层图与层→目录对照
```

日常高频操作集中在「做事」分组，其余页面围绕它展开：

| 操作目标 | 打开 |
|------|------|
| 询问底座用法 | 融融助手 |
| 查看需求、修改进度 | 研发任务 |
| 配置定时或立即执行 | 定时任务 → 我的任务 / 任务模板 |
| 失败后重新执行 | 执行历史 → 研发任务改 `next` → 我的任务 |
| 调整夜间监控口径 | 定时任务 → 融融监看 |
| 查看当前装载的工作方式 | 设置 → 加载配置 |

## 3.2 研发任务：查看进度、修改下一步

默认首页是研发任务。可搜索需求名或研发 Id。

![图 3-1  研发任务列表：进展、下一步、定时续跑状态同屏。](/assets/01-topics.png)

1. 进入一个需求，确认「需求契约」和「进度记录」都在。
2. `summary` 写成当前阶段一句话；`next` 写成下一步可执行动作。
3. 有 spec/plan 后，在 `native_hint` 填写 1–3 条最常读取的路径。
4. 需要夜间继续：顶栏「加入定时」。

![图 3-2  任务详情：进度记录与产出分列；顶栏可加入定时。](/assets/02-topic-detail.png)

## 3.3 任务模板：定义执行内容

模板不绑定研发 Id，也不能直接执行。底座的三条只读样板（Code Review、单元测试、续跑推进）**仅作示例，可按实际情况调整**；自定义模板可另建。

![图 3-3  任务模板。点创建进入作业编辑，落盘仍是作业文件。](/assets/03-templates.png)

## 3.4 我的任务：两类作业

- **Pack 任务**：填写研发 Id 表示续跑（工作方式随需求只读）；留空表示新任务。
- **提示词任务**：不填工作方式，按行填写 `skillPaths`。

我的任务列表支持行内单删，也支持勾选多条后批量删除；有 running / queued 跑次的作业会被拦截，不能直接删。

![图 3-4  我的任务列表：启停与立即执行在行内。](/assets/04-jobs.png)

给已有需求加每日续跑：

1. 研发任务详情 →「加入定时」。
2. 确认类型为 Pack 任务、研发 Id 已填、续跑打开。
3. 调度按团队约定填写（截图示例是每天 04:00），启用打开，保存。
4. 先点一次立即执行，到执行历史看结果。

![图 3-5  编辑 Pack 任务：类型、工作方式、研发 Id、续跑、融融监看。](/assets/05-job-edit-pack.png)

提示词任务：新建 → 类型选「提示词任务」，`skillPaths` 每行一个目录，前缀必须是 `skills/global/`、`skills/hourly/`、`skills/local/`、`skills/pack/<pack-id>/`。

![图 3-6  编辑提示词任务：不绑工作方式，按行声明技能。](/assets/06-job-edit-prompt.png)

## 3.5 执行历史：失败处理

一次触发一条 Run。失败时：先修改进度记录的 `next`，再执行**同一条**作业，不要靠修改提示词试错。

![图 3-7  执行历史：按需求或研发 Id 筛选。](/assets/07-runs.png)

打开一条记录，看日志里装载了哪个工作方式、哪些技能；开了融融就看她给的结论。

![图 3-8  执行详情：日志、融融报告、对话留痕。](/assets/08-run-detail.png)

执行历史支持单条删除与勾选批量删除；运行中（running / queued / 融融监看中 / 等待用户）的记录不能删，需先取消或等终态。删除会连同日志目录一起移除，不可恢复。

## 3.6 融融：AI 底座助手

融融是底座内置的核心智能体（`bh-rongrong`），定位是**导引与陪伴**——帮助用户用好底座。

目前承担两项职责：

| 作用 | 入口 | 干什么 |
|------|------|--------|
| 问答导引 | 融融助手（右下角浮窗是同一会话） | 解释底座、引导到事实文件、回答「怎么发起需求 / next 是什么 / 控制台怎么用」 |
| 夜间监控 | 定时任务 → 融融监看（作业上的开关） | 执行空闲后由融融判一个动作：代答、指出缺口、判定完成，或拦下危险操作 |

其中「夜间监控」只是融融的一项能力，监控口径在「定时任务 → 融融监看」页配置；作业不开监控时走提示词验收，不调用融融。

![图 3-9  融融助手：问底座用法、需求进度。](/assets/10-companion.png)

![图 3-10  融融监看：监控说明、轮次、空闲多久发问询。](/assets/09-supervisor.png)

## 3.7 设置页：工作方式、技能、能力、系统

| 页 | 看什么 |
|----|--------|
| 加载配置 | 当前选中的工作方式、禁用清单 |
| 工作方式 | 已登记的几套方法、各自详情 |
| 技能 | 四槽里有哪些技能 |
| 平台能力 | 横切能力的全局底线与参数 |
| 系统仓库 | 本机地图（系统 ID ↔ 路径） |
| 本机环境 | 本机工具链（mvn / JAVA_HOME / MySQL）的配置与可用性探测 |

「本机环境」把本机的 mvn、JAVA_HOME、MySQL 连接信息登记到 `config/local-env.yaml`（模板 `config/local-env.yaml.example`），控制台做只读探测（mvn / java 找路径、MySQL 探端口），并把「可用 / 缺失」作为环境约束注入会话、批跑和融融监看提示词；缺失的工具会被标记为环境阻塞，执行 Agent 跳过而不误判为失职。

![图 3-11  帮助 → 使用说明。](/assets/18-help-usage.png)

## 3.8 OpenCode 连接：开启、关闭与检测

顶栏的「OpenCode 已连接」指示灯，代表底座与 OpenCode 之间这条唯一的执行链接：融融对话和定时跑批共用它，链接断开时两者都会暂停。

实连模式下，控制台会托管一个专用的 OpenCode `serve`（动态端口，与你自己开的 IDE 实例隔离），并每 60 秒自动探测一次 `/health`。

| 状态 | 含义 |
|------|------|
| OpenCode 已连接 | 实连正常，融融和定时任务可用 |
| OpenCode 未连接 | 链接不可用，融融和定时跑批暂停 |
| OpenCode 模拟 | stub 模式：不调用真实 OpenCode，只写日志、不产生业务产物 |

点状态旁的 ⓘ 可看详情：控制台模式（模拟 stub / 实连 live）、连接地址、端口、进程 pid、版本、错误信息，以及上次检测时间。

实连模式下，详情里提供三个动作：

| 动作 | 作用 |
|------|------|
| 开启链接 | 重新启动托管的 OpenCode 链接 |
| 关闭链接 | 关闭托管的 OpenCode 链接 |
| 检测状态 | 立即重新探测一次 |

说明：stub 是模拟模式，方便不连 OpenCode 时演示界面与流程；要实连，设 `BH_BATCH_STUB=0` 后重启 Console API（可用 `tools/bh-console-api/start-live.ps1`）。

# 四、全流程实践举例：一个需求从白天到夜间

**目标**：白天在 OpenCode 把需求说清楚并开工；进度写入进度记录；控制台配置续跑；夜间按 `next` 继续推进；失败时修改进度记录再执行同一条作业。

## 4.1 需求案例

后管改商品库存后，商品详情里的 `quantity` 必须马上和库存服务一致；同步失败要可见，不能静默丢。

| 系统 ID | 角色 |
|---------|------|
| mall-admin | 后管前端，改库存的入口 |
| mallgoods | 商品主数据，调库存服务 |
| mallstock | SKU 库存，契约字段 `productId` / `quantity` |

## 4.2 白天：发起需求 → 说清楚 → 开工

OpenCode 打开 `blend-heart/` 后读取 `.opencode/opencode.json`，只加载三个插件，顺序固定：

```text
① bh-pack-skills      按装载结果注入技能路径 / 权限 / 系统提示
        ↓
② bh-session-welcome  发起需求选工作方式 · 写 active_pack · 切入口 Agent
        ↓
③ bh-dev-runtime      接入横切能力；仅日常开发方式额外装配开发用 topic 工具
```

发起需求的两步向导 `/bh-start-topic`：第一轮选「继续已有任务」或选工作方式（0–4）；新需求第二轮勾选系统、填需求名。底座创建 `../design-docs/<pack>/<task_id>/`。

```mermaid
flowchart TD
  S[新开 OpenCode 会话] --> C["/bh-start-topic"]
  C --> R1{第一轮}
  R1 -->|继续已有任务| P[选最近需求或手动输入 task_id]
  R1 -->|0 闲聊| CH[不建需求，直接改]
  R1 -->|1/2/3/4 新需求| R2[勾选系统、填需求名]
  P --> W[按该需求已有工作方式继续]
  R2 --> DIR[建需求目录]
  DIR --> RUN[按所选工作方式推进<br/>各方法自带阶段与命令]
  RUN --> EXE[产出 + 更新进度记录]
```

> 本节后续将补充截图（发起需求向导、OpenCode 会话内的工作方式切换）。

1. 新开会话，打 `/bh-start-topic`，第一轮选 **3 Superpowers**（举例，可换成你团队的工作方式），第二轮勾选三个系统、需求名填「可售库存跨仓对齐」。
2. 把需求原话交给所选工作方式，由它按自己的技能推进（本示例用 Superpowers：brainstorming → writing-plans → executing-plans）。

选中工作方式后，底座算出一份**装载结果**交给 OpenCode（本示例为 Superpowers）：

| 装载 | 值 |
|------|-----|
| 技能树 | `skills/pack/superpowers/` |
| 入口 Agent | `bh-superpowers` |
| 产物根 | `../design-docs/superpowers/` |
| 文档地图 | 全局索引 ⊕ Superpowers 索引 |

同时底座还注入该工作方式的系统提示词，并按该工作方式开关横切能力（Superpowers 开就近读约定、压缩还原，空闲提醒关）。

落盘的文件如下：

```text
# 需求契约 · task-topic.md
---
task_id: 可售库存跨仓对齐-t20260820-xxxx   # 研发 Id（控制台研发任务列表这一列）
pack_id: superpowers                       # 用哪套工作方式
topic: 可售库存跨仓对齐                     # 需求名
system_ids:                                # 涉及的系统
  - mall-admin                             # 后管前端
  - mallgoods                              # 商品主数据
  - mallstock                              # SKU 库存
contract_version: 1                        # 契约版本
locked: true                               # 结案后锁定，不再改
---
```

```text
# 进度记录 · topic-progress.md
- updated: 2026-08-20 18:30                      # 更新时间
- summary: 方案已批，实施计划已写好，执行到一半  # 一句话现状
- next: 按计划执行 mallgoods 同步 mallstock.quantity，失败要可见  # 下一步（可执行动作）
- native_hint:                                    # 指向要按需读的产出文件
  - plans/2026-08-20-可售库存跨仓对齐.md
```

下面是「Superpowers」这个工作方式的技能与产出（举例，其它工作方式以各自为准）：

| 技能 | 作用 | 产出 |
|------|------|------|
| `brainstorming` | 先收敛问题与约束，出方案并等人批准 | 方案（对话里确认） |
| `writing-plans` | 写实施计划 | `plans/YYYY-MM-DD-<需求>.md` |
| `executing-plans` | 按计划执行 | 代码改动 |
| `verification-before-completion` | 验收（先执行验证再宣称完成） | 验证证据 |

3. 白天做到一半停下也没关系。进度记录是后台自动流程，可能有时延；需要精确记录时可按需手动 `/bh-update-topic-progress` 补记。

## 4.3 控制台：查看需求并配置续跑

1. 打开「研发任务」，找到该需求，确认契约和进度记录都在。
2. 详情顶栏「加入定时」：类型 Pack 任务、研发 Id 已填、续跑打开、调度例如每天 04:00、融融监看建议打开、每次新建会话。
3. 先点「立即执行」，到执行历史看这一次 Run。

## 4.4 夜间：调度执行过程

### 4.4.1 调度执行流程

调度器新开会话，用作业上的工作方式装载，**不改白天的选择**。执行方先读进度记录的 `summary / next` 作为**参考**（下一步从哪接），再按 `native_hint` 回到该工作方式的实际产出文件核对真实进度——**进度记录只是桥接摘要，真实细节以 Pack 产出为准**；然后按下一步推进，再写回 `summary / next`。

```mermaid
flowchart TD
  DAY[白天说清楚并开工] --> LED[写进度记录 topic-progress]
  LED --> ENROLL[控制台加入定时]
  ENROLL --> RUN[立即执行或 cron]
  RUN --> EXEC[调度器还原执行环境<br/>执行 Agent 按 next 执行]
  EXEC --> IDLE{执行空闲}
  IDLE -->|关融融| ASK[提示词完成问询<br/>执行 Agent 回 JSON]
  ASK --> CJ{completed: true?}
  CJ -->|否| EXEC
  CJ -->|是| OK[本轮完成]
  IDLE -->|开融融| RR[融融读最新回复<br/>判一个动作]
  RR --> ACT{融融动作}
  ACT -->|answer 代答 / confirm 指缺口| REP[融融发回给执行 Agent]
  REP --> EXEC
  ACT -->|needs_user 危险| STOP[停，等人看对话]
  ACT -->|verified 已收口| OK
  OK --> RES{本轮结果}
  RES -->|失败或缺下一步| EDIT[改 next 再执行同一条作业]
  RES -->|计划执行完| HAND["/bh-update-topic-progress 记进度并停续跑"]
```

### 4.4.2 融融监控

执行会话空闲后，把最新回复交给融融（`bh-rongrong`）。她读取当前对话与进度记录，判一个动作：

| 动作 | 含义 |
|------|------|
| `verified` | 已收口，本轮完成 |
| `confirm` | 核对需求与进度，代答或指出缺口，让执行 Agent 继续 |
| `needs_user` | 识别到危险操作，停下来等人看对话 |

适合较长、较复杂、需要“有人看着”的夜间任务；代价是每次空闲多一轮模型调用。

### 4.4.3 提示词监控

执行会话空闲后，底座发一条「完成问询」，要求执行方回结构化 JSON，`completed: true` 才算完成；否则按 `summary` 继续推进或记阻塞。成本低，适合“做完说一声”的短任务。

失败后不要反复修改作业提示词试错：回研发任务修改 `next`（必要时补充 `native_hint`），再执行**同一条作业**。同一个需求已有 running 时，不会再启动第二条作业。

# 五、使用准备

## 5.1 依赖

| 依赖 | 要求 |
|------|------|
| Node.js | 18 及以上（建议使用 LTS 版本） |
| npm | 随 Node.js 一起安装 |
| OpenCode | 安装 OpenCode V1（例如 1.18.x）并加入 PATH |
| 浏览器 | 用于打开 `http://127.0.0.1:8787` |

## 5.2 拷贝 super-blend-heart 到盘目录

把整个 `super-blend-heart` 文件夹拷贝到本地磁盘目录（例如 `D:\super-blend-heart`）。

## 5.3 配置 `project_map.md`

首次使用需配置本机系统映射：

```bash
cp config/project_map.example.md config/project_map.md
# 编辑表中「路径」列，填写各业务系统的本机仓库路径
```

## 5.4 如何启动控制台

在 `blend-heart/` 根目录双击 `start-bh-web.bat`，脚本会：

1. 检查 `node` 是否可用。
2. 以实连模式启动控制台 API（端口 8787）。
3. 打开浏览器 `http://127.0.0.1:8787`。
4. 自动启动 OpenCode TUI（若已安装并加入 PATH）。

若打开后页面空白，通常是 `bh-web/dist` 缺失，先在 `bh-web/` 下执行 `npm install` 和 `npm run build`。

## 5.5 配置本机环境（可选）

需要底座调用本机 mvn / Java / MySQL 时，在控制台「设置 → 本机环境」里填写并探测；或复制模板后手动填写：

```bash
cp config/local-env.yaml.example config/local-env.yaml
# 填写 mvn / java_home / mysql 的本机值
```

未配置或探测失败会被视为「不可用」，依赖它们的步骤会被标记为环境阻塞。

**术语约定：**

| 词 | 意思 |
|----|------|
| 底座 | 指 blend-heart 本身，负责「用什么方式工作、产物写到哪、夜间如何续跑、进度是否可见」，不负责业务代码 |
| 工作方式包 | 一套完整的 AI 开发流程（阶段 + 提示词 + 技能 + 产物约定）。下文按代码名写作 **Pack** |
| 运行宿主 | 真正执行 AI 会话的程序，当前是 **OpenCode** |
| 装载结果 | 底座按当前工作方式算出的一份快照（技能、Agent、产物根、文档） |
| 横切能力 | 跟方法无关、每套都能用的能力 |
| 本机环境 | 本机工具链（mvn / JAVA_HOME / MySQL）的登记与探测，并作为环境约束注入提示词 |
| 融融 | 底座内置的 AI 助手，兼作问答与夜间任务的自动监控 |
| 需求契约 / 进度记录 | 一个需求的两个文件：`task-topic.md`（需求是什么）、`topic-progress.md`（进展与下一步） |
| 唯一事实 | 磁盘上的文件就是唯一真相。控制台只读这些文件，不另造一套数据 |
