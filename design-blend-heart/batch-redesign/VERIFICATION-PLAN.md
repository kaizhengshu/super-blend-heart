# 控制台 IA Demo · 全量验证计划（长任务）

> **角色：** 产品经理 + 设计走查  
> **对象：** [`bh-console-ia-demo.html`](./bh-console-ia-demo.html)（`DEMO_BUILD` 以文件内为准）  
> **对照真源：** `blend-heart/` 已实现底座 + [`specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md) + [`specs/2026-08-06-控制台-题目进度与作业关联-design.md`](../specs/2026-08-06-控制台-题目进度与作业关联-design.md)  
> **状态：** 待执行 · 2026-08-12 制定  
> **目标：** 在**真正实施**（`bh-web` / `bh-console-api` / `bh-scheduler` / `bh-batch-runner`）前，用 Demo **全盘模拟**业务闭环，逐菜单逐按钮逐说明核对底座，**一个点不漏**。

---

## 0. 验证原则

| 原则 | 说明 |
|------|------|
| **Demo ≠ 已实现** | Demo 是 IA/文案/交互原型；跑批运行时、BFF、yaml 持久化 **均未实现**。验证分 **D 层（Demo 自洽）** 与 **B 层（底座对齐）** 两层记录。 |
| **SSOT 优先** | 字段名、路径、能力开关以 `blend-heart/` 仓库文件与 `.opencode/lib/*` 为准；设计 spec 与 Demo 冲突时标 **漂移**。 |
| **闭环优先** | 先跑通「研发任务 → 改进度 → 配 Job → 立即执行 / cron → 看 Run → 失败再续跑」主链，再展开全页面矩阵。 |
| **双模式** | 每个检查项在 **产品视图**（开发者信息关）与 **开发者视图**（开发者信息开）各走一遍。 |
| **留证** | 每轮模拟截图 + 检查表勾选 + 问题编号写入 §9 缺陷台账。 |

### 0.1 环境准备

```text
1. 浏览器打开 bh-console-ia-demo.html（建议 http 服务，便于 project_map 可选 fetch）
2. Ctrl+Shift+R 强刷，确认顶栏 DEMO_BUILD 版本
3. 准备对照文件（IDE 分屏）：
   - blend-heart/registry/packs.yaml
   - blend-heart/registry/system-capabilities.yaml
   - blend-heart/control/pack-load.yaml
   - blend-heart/control/batch/jobs.yaml（当前 jobs: []）
   - blend-heart/control/continuation/continuation.yaml
   - blend-heart/control/compaction-preserve/compaction-preserve.yaml
   - design-docs/**/task-topic.md、topic-progress.md（至少 2 个 Pack 各 1 题）
4. 打印或复制 §5 全量矩阵为可勾选表格（Notion/Excel/本 md checklist）
```

### 0.2 三层对照模型

```text
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│  Demo 展示/操作  │ ←→ │  设计 Spec       │ ←→ │  底座已实现      │
│  (IA/文案/流程)  │     │  (待实现目标)    │     │  (lib/yaml/CLI) │
└─────────────────┘     └─────────────────┘     └─────────────────┘
        D 层                    S 层                    B 层
```

| 标记 | 含义 |
|------|------|
| ✅ | 三层一致 / Demo 闭环无断点 |
| ⚠️ | Demo 可接受占位，但实施前须补 |
| ❌ | 断链 / 文案误导 / 与底座硬冲突 |
| 🔮 | 设计有、底座无、Demo 模拟 — 标「待实现」 |

---

## 1. 现状基线（验证起点）

### 1.1 底座已实现（B 层真源）

| 能力 | 真源 | 控制台应对概念 |
|------|------|----------------|
| Pack 登记 | `registry/packs.yaml` | 工作方式 · pack列表 |
| Pack 装载 | `control/pack-load.yaml` | 加载配置 |
| 平台三能力 | `registry/system-capabilities.yaml` + `control/continuation/` + `control/compaction-preserve/` | 平台能力 |
| Pack 能力覆盖 | `packs/<id>/system-capabilities.yaml` 等 | 配置详情 › 能力详情 |
| 研发任务契约 | `design-docs/**/task-topic.md` | 研发任务详情（只读） |
| 研发任务进度 | `design-docs/**/topic-progress.md` | 研发任务详情（可编辑） |
| 开题/续跑 | `/bh-start-topic`、`@bh-welcome`、topic tools | Demo 不模拟 IDE，仅链路到同一文件 |
| doc-index | `registry/doc-index.yaml` ⊕ `packs/*/doc-index.yaml` | 参考文档管理 |
| Skills 四桶 | `skills/{global,hourly,pack,local}/` | Skills 目录 |
| 业务系统 | `config/project_map.md` | 系统仓库 |
| 健康检查 | `tools/bh-doctor` | 健康检查（Demo 静态） |
| assist 阶段机 | `topic-stage-manager.js`（仅 bh-dev-assist） | **不进控制台**；说明须写清 |

### 1.2 底座未实现（S 层 / 待实施）

| 能力 | 设计真源 | Demo 现状 |
|------|----------|-----------|
| Job CRUD | `control/batch/jobs.yaml` | 内存 mock，`jobs: []` 真源空 |
| Run 历史 | `control/batch/runs/` | 内存 mock，无目录 |
| 调度器 | `tools/bh-scheduler/` + `scheduler.yaml` | 无；Demo 标「规划中/模拟」 |
| Runner | `tools/bh-batch-runner/` | 无 |
| BFF | `tools/bh-console-api/` | 无 |
| 底座模板 | `platform-templates.yaml` | Demo mock `PLATFORM_TEMPLATES` |
| 自定义模板 | `templates.yaml` | Demo mock `userTemplates` |
| topic-progress API | spec §11 PATCH | 无 HTTP；仅 lib |

### 1.3 Demo 已知缺口（验证时重点盯）

| ID | 问题 | 影响 |
|----|------|------|
| GAP-01 | 保存类按钮仅 toast，不写 yaml | 所有「保存」须标 🔮 |
| GAP-02 | `topicEnrollButton()` 未挂 UI | 研发任务列表缺「加入定时」快捷入口 |
| GAP-03 | `.btn-rerun-run` 有 handler 无按钮 | 执行历史详情缺「再跑」 |
| GAP-04 | 立即执行后 run 无自动完成 / 无 report | 跑批闭环演示不完整 |
| GAP-05 | `skills-guide` 不在侧栏 | 仅 help 内链可达 |
| GAP-06 | 续跑能力 spec 已去 `continuation.enabled`，旧文案需扫 | 平台能力说明 |
| GAP-07 | `pack-load` 保存不提示「新开 session」一致性 | 与底座纪律对齐 |

---

## 2. 阶段一 · 端到端场景模拟（闭环优先）

> **要求：** 至少 **3 轮**完整模拟，覆盖 success / failure / 冲突分支。每轮填 §2.6 记录表。

### 2.1 场景 A · 失败后续跑（王姐路径 · P1 核心）

**业务目标：** verify 失败 → 改进度 → 立即执行 → 看报告 → 再改再跑。

| 步 | Demo 操作 | 预期 UI | B 层应对 | S 层应对 |
|----|-----------|---------|----------|----------|
| A1 | 侧栏 **执行历史** | 见失败 run（mock: `run-20260805-020001`） | 未来读 `runs/` | status=error |
| A2 | 点失败行 → **历史详情** | 任务报告、失败 banner、链到研发任务 | report 文件 | 1 Run = 1 topicId |
| A3 | 点 **研发任务** 链接 | 进入 `monitor-topic-detail` | `topic-progress.md` | summary/next 可编辑 |
| A4 | 改 **summary / next**，点 **保存进度** | toast 成功；updated 变 | lib `bh-topic-progress-lib` | 不写 agent_status |
| A5 | 侧栏 **我的任务** → 找对应 Job → **立即执行** | 选题 modal（若 job 无 topicId）或直跑 | trigger-queue | globalMaxRunning=2 |
| A6 | 确认 → **执行历史** | 新 run 出现（running/queued） | scheduler 写 runs | — |
| A7 | 点新 run → 详情 | 报告区（可能空 — 记 GAP-04） | deliveries | — |
| A8 | **开发者信息开** → 展开各页说明 | yaml 路径与 §4 矩阵一致 | — | — |

**分支 A′：** 从 A2 直接点「我的任务」而非先改进度 — 是否仍能执行？（应能，但业务上应先 A4）

### 2.2 场景 B · 续跑定时 Job（BMAD · continue + bind session）

**业务目标：** 已有研发任务 + `continue: true` + cron + bind session。

| 步 | Demo 操作 | 预期 UI | B/S 核对 |
|----|-----------|---------|----------|
| B1 | **我的任务** → 编辑 `job-bmad-continue` | kind=workflow, pack=bmad, topicId 已填, continue badge | jobs.yaml 字段 |
| B2 | 查看 **会话策略** bind + sessionId | 与 spec §4.2a 一致 | 首次空则 Runner 回写 |
| B3 | **执行历史** 筛 job → 见 cron 成功 run | trigger=cron | — |
| B4 | **研发任务** → bmad 题 → 只读 **task-topic** | pack_id 锁定 bmad | task-topic.md |
| B5 | 尝试再建一题同 topic 的 continue job | **冲突 banner** + 链到已有 job | 单题最多一 continue |

**分支 B′：** 新建 continue job 选已有 continue 的 topicId → 必须拦截（409 设计 / Demo conflict UI）

### 2.3 场景 C · 模板 → 新建 Job（平台模板 + 自定义模板）

| 步 | Demo 操作 | 预期 | 核对 |
|----|-----------|------|------|
| C1 | **任务模板** → 平台卡「Code Review」→ **创建** | 跳转 job-edit，kind/pack/prompt 预填 | platform-templates.yaml 🔮 |
| C2 | 填 cron、topicId 或留空、保存 | 回到我的任务列表新行 | jobs.yaml |
| C3 | 自定义模板「周五 CR」→ **编辑** → 改 prompt → 保存 | userTemplates 更新 | templates.yaml 🔮 |
| C4 | 自定义模板 → **创建** Job | 预填来自 userTemplates | — |
| C5 | **新建模板**（空白）→ 保存 | 出现在模板列表 | CRUD 🔮 |

**分支 C′ · prompt 任务：** 模板/Job kind=prompt → **无 Pack**，有 agentId + skillPaths；与 workflow 表单差异

### 2.4 场景 D · 新 Pack 任务（执行时选题）

| 步 | Demo 操作 | 预期 |
|----|-----------|------|
| D1 | 我的任务 → 新建 → workflow, pack=bh-dev-assist, **topicId 留空**, continue=false | 研发Id 列显示「执行时选题」 |
| D2 | **立即执行** | modal 多选 topic（checkbox） |
| D3 | 选 2 题确认 | 生成 2 条 run（1 Run = 1 topicId） |
| D4 | 开发者说明 **编辑任务** | 文案写清 cron 不支持多选 |

### 2.5 场景 E · 设置链与开题一致性（小陈 + 平台维护）

| 步 | 操作 | 闭环点 |
|----|------|--------|
| E1 | **加载配置** 改 active_pack / disabled_packs | 与 `pack-load.yaml` 字段一致；保存 toast |
| E2 | **pack列表** → 详情 → **配置文件** 树 | 路径对应 `packs/<id>/`、`registry/` |
| E3 | **能力详情** 改 Pack 级 continuation/compaction | 与 `packs/<id>/continuation.yaml` 白名单字段 |
| E4 | **平台能力** 改 default + 全局参数 | `system-capabilities.yaml` + control 参数 |
| E5 | **Skills** 四桶筛选 | 路径与 `registry/packs.yaml` common_skills 一致 |
| E6 | **系统仓库** project_map | 与 `config/project_map.md`；topics 的 systems 列来源 |
| E7 | **健康检查** warn → 改 yaml 指引 | caps-pack 类告警可链到 pack 详情 |

### 2.6 场景模拟记录表（每轮复制一份）

```text
轮次：R1 / R2 / R3
执行人：
日期：
DEMO_BUILD：

| 场景 | 完成 | 断点步骤 | 问题编号 |
|------|------|----------|----------|
| A 失败后续跑 | ☐ | | |
| B 续跑定时 | ☐ | | |
| C 模板→Job | ☐ | | |
| D 执行时选题 | ☐ | | |
| E 设置链 | ☐ | | |

产品视图 ☐   开发者视图 ☐
```

---

## 3. 阶段二 · 全页面 / 全控件矩阵

> **规则：** 每个 route 至少 1 次进入；每个可点击控件 1 次；每段说明展开核对真源。

### 3.1 侧栏与路由

| Route ID | 侧栏可见 | 面包屑 | 页面函数 | ☐ |
|----------|----------|--------|----------|---|
| `monitor-topics` | 研发任务 | 研发任务 | `pageMonitorTopics` | ☐ |
| `monitor-topic-detail` | 隐藏 | 研发任务/详情 | `pageMonitorDetail` | ☐ |
| `batch-templates` | 定时任务/任务模板 | 定时任务/任务模板 | `pageBatchTemplates` | ☐ |
| `batch-template-detail` | 隐藏 | …/详情 | `pageBatchTemplateDetail` | ☐ |
| `batch-template-edit` | 隐藏 | …/编辑 | `pageBatchTemplateEdit` | ☐ |
| `batch-custom` | 定时任务/我的任务 | 定时任务/我的任务 | `pageBatchCustom` | ☐ |
| `batch-job-edit` | 隐藏 | 定时任务/编辑 | `pageBatchJobEdit` | ☐ |
| `batch-runs` | 定时任务/执行历史 | 定时任务/执行历史 | `pageBatchRuns` | ☐ |
| `batch-run-detail` | 隐藏 | …/历史详情 | `pageBatchRunDetail` | ☐ |
| `config-packs` | 工作方式/pack列表 | … | `pageConfigPacks` | ☐ |
| `config-pack-detail` | 隐藏 | …/配置详情 | `pageConfigPackDetail` | ☐ |
| `config-load` | 工作方式/加载配置 | … | `pageConfigLoad` | ☐ |
| `skills-catalog` | 环境与能力/Skills | … | `pageSkillsCatalog` | ☐ |
| `system-platform` | 环境与能力/平台能力 | … | `pagePlatformCapabilities` | ☐ |
| `system-systems` | 环境与能力/系统仓库 | … | `pageSystemRegistry` | ☐ |
| `system-doctor` | 环境与能力/健康检查 | … | `pageDoctor` | ☐ |
| `help-usage` | 帮助/使用说明 | 帮助/使用说明 | `pageHelpUsage` | ☐ |
| `help-arch` | 帮助/架构图 | 帮助/架构图 | `pageHelpArch` | ☐ |
| `skills-guide` | **无**（dev 链） | — | `pageSkillsGuide` | ☐ |

**父级点击：** `batch` / `config` / `system-env` / `help` 是否跳到第一子项 ☐

### 3.2 全局 chrome

| 控件 | 预期 | B/S | ☐ |
|------|------|-----|---|
| DEMO_BUILD chip | 版本与文件一致 | — | ☐ |
| 开发者信息 开/关 | sessionStorage 持久 | — | ☐ |
| 系统仓库 chip | 跳转 + 数量=projectSystems.length | project_map | ☐ |
| 会话就绪 dot | 占位 | — | ☐ |
| 面包屑 | 与 TITLES/crumbs 一致 | — | ☐ |
| 侧栏 active 态 | 含 hidden 子页高亮父级 | — | ☐ |

---

### 3.3 做事 › 研发任务

#### `monitor-topics`

| 类型 | 控件/区域 | 验证要点 | ☐ |
|------|-----------|----------|---|
| 说明 | `pageIntro` / 折叠说明 | 术语与 help-usage 一致 | ☐ |
| 筛选 | 搜索框 | 按 title/id/summary 过滤 | ☐ |
| 筛选 | Pack 下拉 | 选项=PACKS label | ☐ |
| 表头 | 名称/Pack/研发Id/系统/summary/next/updated | 列与 spec 题目列表对齐 | ☐ |
| 行 | 点击整行 | → topic-detail | ☐ |
| 缺口 | 「加入定时」按钮 | **应无**（GAP-02 待产品决策是否补） | ☐ |

#### `monitor-topic-detail`

| 类型 | 控件 | 验证要点 | ☐ |
|------|------|----------|---|
| 导航 | ← 返回 | monitor-topics | ☐ |
| 导航 | 查看登记 | system-systems | ☐ |
| 导航 | 我的任务 | batch-custom | ☐ |
| 表单 | summary / next / native_hint | 对应 topic-progress 字段 | ☐ |
| 按钮 | 保存进度 | toast；内存更新 updated | ☐ |
| 只读 | task-topic 契约区 | pack_id/system_ids 不可改 | ☐ |
| 说明 | 续跑参考路径 explainFold | 与 skill bh-update-topic-progress 一致 | ☐ |
| dev | 研发任务说明 mergeGuide | task-topic vs topic-progress 路径 | ☐ |

---

### 3.4 做事 › 定时任务

#### `batch-templates`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| mergeGuide「batch · 模板与调度」 | 标 规划中/模拟；三文件路径 | ☐ |
| 新建模板 | → template-edit 空白 | ☐ |
| 平台卡 查看/创建 | platform vs user 区分 | ☐ |
| 用户卡 编辑 | 仅 userTemplates | ☐ |

#### `batch-template-detail` / `batch-template-edit`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 返回 / 创建 / 编辑 | 路由正确 | ☐ |
| 字段 kind/pack/agent/prompt | 模板**无** topicId/cron/session | ☐ |
| 保存 / 删除 | toast；内存 CRUD | ☐ |
| mergeGuide | platform-templates vs templates.yaml 路径 | ☐ |

#### `batch-custom`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 新建定时任务 | → job-edit 空白 | ☐ |
| 表：启停 toggle | enabled 翻转 | ☐ |
| 立即执行 | → run modal | ☐ |
| 执行历史 | → runs + jobId 筛选 | ☐ |
| 删除 | running 时拦截 | ☐ |
| mergeGuide jobs.yaml | scheduler globalMaxRunning=2 | ☐ |

#### `batch-job-edit`

| 字段/控件 | prompt 任务 | workflow 任务 | ☐ |
|-----------|-------------|---------------|---|
| kind 切换 | 显 agent+skillPaths | 显 pack+只读 agent | ☐ |
| topicId | 隐藏 | 可选；continue 语义 | ☐ |
| continue | — | 续跑 badge | ☐ |
| cron + 预览 | 两 kind 均有 | | ☐ |
| sessionMode/bind | 两 kind | bind+sessionId | ☐ |
| timeout/maxRetries | 与 spec 默认 | | ☐ |
| 从模板进入 | badge「来自模板」 | 预填正确 | ☐ |
| 从 topic enroll | 返回链到 topic-detail | GAP-02 | ☐ |
| 冲突 banner | duplicate continue | | ☐ |
| 保存/删除 | toast | | ☐ |

#### Run modal（全局 overlay）

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 多选 topic | workflow 无 topicId 时 | ☐ |
| 取消 / 确认 | 确认 → append runs → batch-runs | ☐ |

#### `batch-runs` / `batch-run-detail`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 状态筛选 | success/error/running | ☐ |
| job 筛选 banner | 从「执行历史」链入 | ☐ |
| 详情 任务报告 | RUN_REPORTS 有/无（GAP-04） | ☐ |
| 失败链 topic | monitor-topic-detail | ☐ |
| **再跑按钮** | **缺失 GAP-03** | ☐ |

---

### 3.5 设置 › 工作方式(Pack)

#### `config-packs`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 表列 | 入口类型 entry_type、入口名 entry（非 route） | packs.yaml | ☐ |
| dev | registry 说明 mergeGuide | common_skills 等 | ☐ |
| 行点击 | → pack-detail | ☐ |
| 参考文档链 | tab=doc-index stop-nav | ☐ |

#### `config-pack-detail` · Tab 配置文件

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 文件树 | registry + packs/<id>/ 节点 | ☐ |
| 预览 | yaml/md 占位或真实片段 | ☐ |
| welcome-after / system-nudge 等 | 路径与 packs.yaml defaults | ☐ |

#### `config-pack-detail` · Tab 能力详情

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 三能力 toggle | effCap = pack 显式 ?? registry default | bh-platform-lib | ☐ |
| 平台 default 关时 Pack 可开 | 无「平台未开放」误导 | ☐ |
| 钻取 cap 详情 | continuation/compaction 覆盖表单 | ☐ |
| 保存 | toast | ☐ |
| mergeGuide | 路径 whitelist | ☐ |

#### `config-pack-detail` · Tab 参考文档管理

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| scope 切换 | effective/public/pack | doc-index merge | ☐ |
| 文档行预览 | DOC_FILE_CONTENT | ☐ |
| explainFold doc-index | L2 发现层边界 | ☐ |

#### `config-load`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| active_pack 只读展示 | = pack-load.yaml | ☐ |
| disabled_packs 勾选 | 列表=registry packs | ☐ |
| local_skills toggle | | ☐ |
| 保存 | toast；须提示新开 session（GAP-07） | ☐ |
| mergeGuide | pack-load 字段说明 | ☐ |

---

### 3.6 设置 › 环境与能力

#### `skills-catalog`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 搜索 + 桶筛选 | global/hourly/pack/local | ☐ |
| 列表 + 详情 pane | skillRepoPath 正确 | ☐ |
| mergeGuide | 四桶 when/who | ☐ |

#### `skills-guide`（dev 入口）

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 桶对照表 | 与 SKILL_BUCKETS 一致 | ☐ |
| 链到 catalog / config-load | | ☐ |

#### `system-platform`

| Tab | 验证要点 | ☐ |
|-----|----------|---|
| overview | 三能力 default toggle → CAPS | system-capabilities.yaml | ☐ |
| proximity | explainBlock 全文与 bh-agents-proximity 一致 | ☐ |
| weak_continuation | 表单字段=continuation.yaml 白名单；**无 enabled** | ☐ |
| compaction | read_in_order + resume_hint | ☐ |
| 保存 | toast | ☐ |

#### `system-systems`

| 区域 | 验证要点 | ☐ |
|------|----------|---|
| project_map 渲染 | md 预览；fetch 失败 fallback | ☐ |
| mergeGuide | 勿提交 git 说明 | ☐ |

#### `system-doctor`

| 控件 | 验证要点 | ☐ |
|------|----------|---|
| 静态检查表 | DOCTOR 6 项 | ☐ |
| 运行检查 | 仅 toast，不重跑（🔮 实施接 bh-doctor） | ☐ |
| pageIntro | | ☐ |

---

### 3.7 帮助

#### `help-usage`（平铺）

| 区块 | 验证要点 | ☐ |
|------|----------|---|
| 术语速查 | 与 spec 对象定义一致 | ☐ |
| 三条常用路径 | data-go 链可用 | ☐ |
| 侧栏地图 | 含帮助子项 | ☐ |
| dev 维护者链 | skills-guide / config-packs / system-platform | ☐ |

#### `help-arch`（平铺）

| 区块 | 验证要点 | ☐ |
|------|----------|---|
| 架构图各层 | 与 AGENTS.md §3、registry/control/packs 路径一致 | ☐ |
| 产物输出 | design-docs / control/batch / bh-doctor | ☐ |
| 链回 help-usage | | ☐ |

---

## 4. 阶段三 · 说明文案 / 真源文件逐条核对

> 每个 `mergeGuide` / `guidePanel` / `explainBlock` / `pageIntro` 展开后，核对所列路径在仓库是否存在、字段是否仍有效。

| 说明块标题 | 出现页面 | 引用的真源文件 | 存在？ | 字段/语义一致？ | ☐ |
|------------|----------|----------------|--------|-----------------|---|
| registry/packs.yaml · 登记与共用配置 | config-packs | registry/packs.yaml | | | ☐ |
| pack-load · 说明 | config-load | control/pack-load.yaml | | | ☐ |
| jobs.yaml · 任务实例与调度 | batch-custom | control/batch/jobs.yaml | | | ☐ |
| batch · 模板与调度 | batch-templates | platform-templates + templates + jobs | 🔮 | | ☐ |
| 任务模板 · 说明 | template-detail | 同上 | 🔮 | | ☐ |
| 编辑模板 · 说明 | template-edit | templates.yaml | 🔮 | | ☐ |
| 编辑任务 · 说明 | job-edit | jobs.yaml 字段表 | | | ☐ |
| 执行历史 · 说明 | batch-runs | runs/ + deliveries | 🔮 | | ☐ |
| 平台能力 · 说明 | system-platform | system-capabilities + control/* | | | ☐ |
| 能力详情 · 说明 | pack cap | packs/*/system-capabilities | | | ☐ |
| 覆盖配置 · 说明 | pack cap detail | continuation/compaction pack yaml | | | ☐ |
| 压缩保全 · 说明 | platform compaction | compaction-preserve.yaml | | | ☐ |
| Skills · 说明 | skills-catalog | skills/ 四桶 | | | ☐ |
| Skills 目录与挂载 | skills-guide | registry mounts | | | ☐ |
| 业务系统登记 · 说明 | system-systems | config/project_map.md | | | ☐ |
| 研发任务 · 说明 | topic-detail dev | task-topic + topic-progress | | | ☐ |
| 能力说明 · 就近读规范 | platform proximity | bh-agents-proximity.js | | | ☐ |
| 架构图 arch-note | help-arch | AGENTS.md §3 | | | ☐ |
| configViewOnlyNote | 多处 | 「仅展示」实施预期 | | | ☐ |

---

## 5. 阶段四 · 底座逻辑闭环核对（B 层专表）

> Demo 无法执行的操作，用 **CLI/IDE 手验** + **Spec 推演** 补全。

### 5.1 研发任务生命周期（IDE，控制台只读/改进度）

| 步骤 | 底座操作 | 控制台应如何反映 | ☐ |
|------|----------|------------------|---|
| 开题 | `/bh-start-topic` | 新目录出现在研发任务列表（实施时 API 扫描 design-docs） | ☐ |
| 契约 | task-topic.md 生成 | 详情只读展示 pack_id/topic/system_ids | ☐ |
| 进度 seed | topic-progress.md | summary/next 初始值 | ☐ |
| assist 阶段 | agent_status.json stage | **不展示** | ☐ |
| 续跑 cN | welcome 菜单 | Demo 无；help 术语说明即可 | ☐ |
| 改进度 | bh-update-topic-progress / 控制台 | 同一 schema | ☐ |
| native_hint | write 钩子 | 白名单路径；控制台可选手填 | ☐ |

### 5.2 跑批生命周期（待实现 · Spec 推演）

| 步骤 | 组件 | 控制台触点 | ☐ |
|------|------|------------|---|
| 创建 Job | console-api → jobs.yaml | 我的任务保存 | ☐ |
| cron tick | bh-scheduler | 无 UI；runs 自动增 | ☐ |
| 立即执行 | trigger-queue | 立即执行按钮 | ☐ |
| globalMaxRunning | scheduler | 第 3 个 run queued/skipped | ☐ |
| Runner 执行 | bh-batch-runner + OpenCode | run=running → success/error | ☐ |
| workflow 装载 | resolveBatchLoadResult + packId | job 不改 pack-load | ☐ |
| prompt 装载 | agentId + skillPaths | 无 packId | ☐ |
| 续跑 | continue+topicId | 读 topic-progress 注入 prompt | ☐ |
| 新题 | topicId 空 + 立即执行选题 | 1 run 1 topic | ☐ |
| bind session | sessionId 回写 jobs.yaml | 编辑页展示 | ☐ |
| 报告 | deliveries | run-detail 任务报告 | ☐ |
| 失败重试 | maxRetries | run 状态/次数 | ☐ |

### 5.3 平台能力生效链

| 能力 | registry default | pack 覆盖 | control 参数 | 生效条件 | ☐ |
|------|------------------|-----------|--------------|----------|---|
| proximity_agents | false | packs/*/system-capabilities | — | reload session | ☐ |
| weak_continuation | false | 同上 | continuation.yaml | 无 enabled 字段 | ☐ |
| compaction_preserve | false | 同上 | compaction-preserve.yaml | compact hook | ☐ |

### 5.4 Pack 装载链

| 操作 | 真源 | 控制台 | 纪律 | ☐ |
|------|------|--------|------|---|
| 开题选 Pack | packs.yaml route_id | pack列表登记 | | ☐ |
| 切换 Pack | pack-load active_pack | 加载配置 | 须新开 session | ☐ |
| 禁用 Pack | disabled_packs | 加载配置勾选 | welcome 不显示 | ☐ |
| skills 注入 | common_skills + pack_common_skills | Skills 页解释 | | ☐ |

---

## 6. 阶段五 · 设计与 Demo IA 差异登记

| Spec 模块路由 | Demo 路由 | 差异 | 处置 | ☐ |
|---------------|-----------|------|------|---|
| `/pack/topics` | `monitor-topics` | 命名「研发任务」 | 产品已定，实施映射 | ☐ |
| `/batch` 概览 | **无独立页** | Demo 以模板页代入口 | 实施补 overview 或合并 | ☐ |
| `/batch/jobs` | `batch-custom` | 名「我的任务」 | OK | ☐ |
| docs 模块 placeholder | help-usage + help-arch | Demo 已有帮助 | OK | ☐ |
| system placeholder | system-* | Demo 已扩展 | 范围大于 spec placeholder | ☐ |

---

## 7. 长任务排期（建议 5–7 个工作日）

| 天 | 内容 | 产出 |
|----|------|------|
| D1 | 环境 + §1 基线 + 场景 A/B 各 1 轮 | R1 记录 + 初步缺陷 |
| D2 | 场景 C/D/E 各 1 轮 + 场景 A 第 2 轮 | R2 记录 |
| D3 | §3.3–3.4 研发任务 + 定时任务全控件 | 矩阵勾选 50% |
| D4 | §3.5–3.7 设置 + 帮助全控件 | 矩阵勾选 100% |
| D5 | §4 全部说明文案逐条 + §5 B 层 CLI 补验 | 文案漂移清单 |
| D6 | §6 IA 差异 + 三轮模拟汇总 R3 | 闭环结论 |
| D7 | 缺陷评审 + Demo 修复 backlog + 实施 P0/P1 切分 | 签收文档 |

---

## 8. 闭环签收标准（Go / No-Go）

### 8.1 Demo 层（D）— 必须全部 ✅ 或已登记 ⚠️

- [ ] §2 五大场景各至少 **2 轮**无 **❌ 级断链**（🔮 占位除外）
- [ ] §3 全路由可达；无空白页、无 JS 报错
- [ ] 所有 `data-go` / 按钮有对应页面或合理 toast
- [ ] 产品视图无 yaml 路径泄露（除非用户主动开开发者信息）
- [ ] help-usage / help-arch 术语与侧栏 IA 一致

### 8.2 底座对齐（B+S）— 允许 🔮 但须清单完整

- [ ] §4 每个说明块引用的**已实现**路径 100% 存在且字段正确
- [ ] **待实现**跑批/模板/BFF 在 Demo 均有「规划中/模拟/仅展示」明示
- [ ] 无「已实现」口吻描述未实现能力（如 Doctor 真跑、yaml 真写）
- [ ] effCap / topic-progress / pack-load 语义与 `bh-platform-lib`、`bh-topic-progress-lib` 一致

### 8.3 实施入口（交付开发）

- [ ] 缺陷台账 P0（阻断闭环）= 0 或已有修复 PR
- [ ] P1  backlog 与 [`plans/2026-08-06-控制台与跑批-plan.md`](../plans/2026-08-06-控制台与跑批-plan.md) 阶段对齐
- [ ] API 清单自 §5.2 导出为 OpenAPI 草案（可选 D7）

---

## 9. 缺陷台账（执行时填写）

| 编号 | 层级 D/B/S | 页面 | 描述 | 严重度 P0–P3 | 状态 |
|------|------------|------|------|--------------|------|
| GAP-01 | D | 全局 | 保存仅 toast | P2 已知 | open |
| GAP-02 | D/S | monitor-topics | 缺加入定时入口 | P2 | open |
| GAP-03 | D/S | batch-run-detail | 缺再跑按钮 | P2 | open |
| GAP-04 | D | batch-runs | 新 run 无 report/完成态 | P2 | open |
| | | | | | |

**严重度：** P0 误导实施 / 断主链；P1 主链可绕但体验缺；P2 占位未标注；P3 文案 polish。

---

## 10. 附录 · 快速链接

| 资源 | 路径 |
|------|------|
| IA Demo | [`bh-console-ia-demo.html`](./bh-console-ia-demo.html) |
| 三角色走查 | [`USAGE-WALKTHROUGH.md`](./USAGE-WALKTHROUGH.md) |
| 文案审查 | [`COPY-REVIEW.md`](./COPY-REVIEW.md) |
| UI 审核标准 | [`UI-AUDIT-STANDARDS.md`](./UI-AUDIT-STANDARDS.md) |
| 跑批 Spec | [`../specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md) |
| 题目关联 Spec | [`../specs/2026-08-06-控制台-题目进度与作业关联-design.md`](../specs/2026-08-06-控制台-题目进度与作业关联-design.md) |
| 实施 Plan | [`../plans/2026-08-06-控制台与跑批-plan.md`](../plans/2026-08-06-控制台与跑批-plan.md) |
| 底座 AGENTS | [`../../blend-heart/AGENTS.md`](../../blend-heart/AGENTS.md) |

---

*制定：PM 验证长任务 · 执行完成见 [`VERIFICATION-RESULTS.md`](./VERIFICATION-RESULTS.md)*
