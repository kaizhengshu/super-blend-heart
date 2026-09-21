# Token Meter：底座 Token 观测与预算能力设计

> 状态：V1 设计口径已修订，页面与本地观测协议已迁移，待接入公司额度接口
> 日期：2026-09-08
> 范围：blend-heart 底座、Pack、OpenCode/跑批、bh-web 观测面

## 1. 摘要与决策

Token 统计不是某个 Pack 的业务能力，也不应把完整计价、报表和策略硬编码进底座核心。本设计采用“两层结构”：

1. **Token Observation Kernel（底座内建最小内核）**：只负责横切埋点、执行上下文关联、健康事实、幂等、真实/估算值分层和不可阻塞的最小事实落盘。
2. **token-meter 能力包（可插拔）**：负责如何计算、如何聚合、模型价格、成本换算、预算/告警、效率评测、可视化、外部数据 sink 和策略。

核心原则：事实与派生分离；健康埋点与计算解耦；真实 usage 优先、估算值兜底且永不混淆；phase 只是可选关联标签；统计失败不能阻塞主任务；默认不保存 prompt/response 原文。

## 2. 目标与非目标

### 2.1 目标

- 统计底座健康相关的模型调用、上下文注入、工具输出、压缩恢复、重试、取消和重复消耗，并可关联 Pack、任务、会话、跑批和模型。
- 支持按任务/Pack/模型/时间窗口横向比较；phase 仅作为 Pack 提供的可选标签，不作为内核主轴。
- 区分 provider/host/tokenizer/heuristic/unknown 等 usage 来源及置信度。
- 识别重试、重复请求、孤儿请求、上下文重复注入、压缩恢复等无效消耗。
- 支持每日 token/成本上限、阈值提醒、跑批策略和 provider quota 提示。
- 通过控制台提供总览、任务 ID 明细、Pack 对比、底座效率、预算和事件诊断视图。
- 允许未来替换 tokenizer、价格表、聚合器、存储和外部 sink。

### 2.2 非目标

- V1 不做组织级账单系统，不替代 provider 官方账单。
- V1 不保存完整 prompt、response、源码和工具原文。
- V1 不要求所有模型都有精确 tokenizer；无 usage 时允许估算并标注。
- V1 不自动修改 Pack 正文或强制切换模型；自动优化是后续策略插件。
- V1 不把 token 数写入 `LoadResult`、Pack 注册字段或题目契约。

## 3. 分层与仓库落点

| 层 | 责任 | 建议落点 |
|---|---|---|
| L1 控制/运行时 | 预算配置、事件上下文、事实日志 | `control/token-meter/`、`.bh-base/token-meter/` |
| L2 能力登记 | 能力、插件、schema、Pack 阶段映射 | `registry/system-capabilities.yaml`、`registry/token-meter.yaml` |
| L2 Pack | canonical phase 与 pack phase 映射 | `packs/<id>/token-meter.yaml`（可选） |
| 观测面 | API、查询、聚合、控制台页面 | `tools/bh-console-api/`、`bh-web/` |
| 外部扩展 | tokenizer、价格、sink、策略 | `skills/hourly/` 或插件目录 |

Token 统计是观测产物，不进入 Pack 装载 SSOT。平台能力登记只决定是否安装健康埋点钩子；装载流程不负责计算 token，也不把 token 字段写入 `LoadResult`。

### 3.1 推荐的四层边界

```text
L0 Host Adapter       OpenCode / 未来宿主 / 直接 SDK
        ↓ normalized observations
L1 BH Observation      底座健康埋点、上下文关联、幂等、事实日志
        ↓ facts
L2 Token Calculation   token 口径、cache/total 规则、估算、价格
        ↓ derived metrics
L3 Policy & Presentation 聚合、预算、告警、控制台、外部 sink
```

L0 是唯一允许知道 OpenCode 路由或 SDK 类型的层；L1 不知道某个 provider 的计费算法；L2 不依赖 OpenCode；L3 不反向改写事实。

## 4. 领域模型

### 4.1 关联层级

```text
base → pack → topic/task → session → run → observation → model call
```

每条事件至少能关联 `base_id/base_version`、`pack_id/pack_version`、`topic_id/task_id`、`node_id/node_label`、`session_id`、`run_id` 和 `observation_id`。没有关联值时使用 `null`，不得猜测。`phase_id/pack_phase` 仅在 Pack 或任务显式提供时附加。

### 4.2 健康观测主轴

内核的主轴不是 phase，而是以下可跨宿主复用的健康观测：

- `model_call`：请求、完成、失败、取消、重试；
- `context_assembly`：系统提示、Pack 提示、AGENTS、memory、历史、工具输出的注入与 hash；
- `tool_roundtrip`：工具调用、返回大小、是否被后续模型消费；
- `compaction`：压缩、恢复、重放及其额外消耗；
- `session_lifecycle`：session 创建、复用、空转、孤儿和结束；
- `provider_health`：认证失败、限流、超时、配额不足和模型切换。

这些观测用于回答“底座是否健康、token 是否花在有效工作上”，不要求模型理解 Pack 的方法论阶段。

### 4.3 可选阶段标签

Pack 可以通过上下文 API 提供 `node_id`、`node_label`、`phase_id`、`phase_label` 或任意业务标签；内核只透传并索引，不定义固定 phase 枚举，不要求所有 Pack 支持。`node_id/node_label` 是流程节点维度，优先用于实验比较；phase 仍是可选标签。

如果未来需要阶段生命周期，作为独立的可选 `phase-context` 插件提供；它不能成为 token 内核的硬依赖。

### 4.4 底座健康域与维护模块

“健康”不等于 token 少，而是底座在可用性、正确性、连续性、效率、容量和可治理性上的可维护状态。建议拆成以下健康域；每个域都同时记录状态信号、token 影响和维护动作。

| 健康域 | 现有底座模块 | 关键健康信号 | 维护动作 |
|---|---|---|---|
| 宿主可用性 | `bh-host-boot`、`opencode-managed-lib`、console API | 服务存活、版本、API 探测、SSE 连通、重启次数、首响应延迟 | 自动重连/拉起、版本兼容检查、失败限频、切换 adapter |
| 模型与 provider | `bh-batch-runner`、provider/auth recovery | 401、限流、超时、空响应、模型回退、quota 状态 | 认证恢复、退避重试、模型降级、暂停跑批、通知 |
| 会话连续性 | `bh-continuation`、session bootstrap、session title | session idle/busy、孤儿消息、重复消息、续跑次数、无效唤醒 | 防抖、孤儿收敛、续跑上限、关联修复 |
| 上下文完整性 | `bh-pack-mount`、`bh-doc-index`、`bh-agents-proximity`、system nudge | 注入项数量/hash、重复注入、上下文大小、缺失/过期配置 | 去重、分级注入、超限截断、配置修复 |
| 压缩与恢复 | `bh-compaction-preserve` | 压缩次数、恢复成功率、恢复 token、恢复后重复上下文、卡死 | 保全/恢复校验、恢复超时、降级为提示、避免同步递归 |
| Pack/能力装载 | `bh-registry`、`bh-platform`、`bh-route`、`bh-pack-skills` | Pack 解析错误、能力漂移、技能缺失、未知 key、reload 失败 | doctor、schema 校验、能力版本、回滚/禁用单项插件 |
| 任务契约与进度 | `bh-topic-contract`、`bh-topic-progress`、artifact seed | 题目录缺契约、进度断裂、system id 不一致、产物缺失 | 自动补契约、校验告警、任务状态修复、交付清单检查 |
| 批跑调度 | `bh-batch-scheduler`、jobs/templates/runs、delivery | 到点漏跑/重复跑、运行中断、重试风暴、队列积压、交付失败 | 幂等、退避、暂停/恢复、运行快照、补偿执行 |
| 工具与执行环境 | tool runner、project map、local env、doctor | 工具不可用、路径漂移、权限失败、命令超时、输出过大 | 环境体检、路径映射修复、超时/输出上限、人工接管 |
| 产物与交付 | pack output、delivery、topic files | 产物落错 Pack、文件未生成、版本/升级覆盖冲突 | 输出边界校验、交付索引、备份与冲突处理 |
| Token 账本本身 | observation writer、reconciler、aggregator | 丢事件、重复事件、估算占比、对账差异、落盘延迟、schema 漂移 | 重放、去重、重算、schema migration、降级为事实日志 |
| 预算与容量 | token-meter policy、provider quota、batch policy | 日上限、预测耗尽时间、剩余额度、并发、磁盘保留量 | 提醒、暂停批跑、低成本模型建议、压缩/清理 |
| 安全与隐私 | context threat、日志/导出、权限边界 | prompt 泄漏、凭据进入日志、跨项目串读、导出越权 | 脱敏、hash、TTL、审计、fail-closed 的敏感操作 |
| 升级与兼容 | `bh-base-update`、adapter contract fixtures | OpenCode/API 版本变化、schema 不兼容、升级后采集缺失 | 版本矩阵、灰度、回滚、兼容适配器、验收夹具 |

其中前五项是“运行时健康”，Pack/任务/批跑是“交付健康”，账本/预算/安全/升级是“平台健康”。Token 观测内核只负责把这些域的事实采集出来；每个域的诊断和修复仍由对应模块负责。

### 4.5 健康指标的三种口径

每个健康域建议同时提供：

1. **状态指标**：当前是否可用，例如 `opencode_connected`、`pack_load_ok`；
2. **事件指标**：发生了什么，例如 401、重试、重复注入、compaction restore；
3. **成本指标**：对 token/时间/磁盘/人工的影响，例如 `retry_tokens`、`context_overhead_tokens`、`recovery_latency_ms`。

这样可避免把“token 少”误判为健康：少 token 但频繁失败，或 token 统计缺失，都应判为不健康。

## 5. 事件协议

事件为版本化 JSON，append-only 保存。核心字段：

```json
{
  "schema_version": 1,
  "event_id": "evt_01...",
  "event_type": "model.completed",
  "occurred_at": "2026-09-08T10:20:30.123Z",
  "base": {"id": "blend-heart", "version": "2026-09-08"},
  "scope": {
    "pack_id": "bh-dev-assist",
    "topic_id": "topic-123",
    "task_id": "task-123",
    "node_id": "node-context-assembly",
    "node_label": "上下文组装",
    "session_id": "sess-456",
    "run_id": null,
    "phase_id": null,
    "phase_label": null,
    "observation_id": "obs_01"
  },
  "model": {
    "provider": "openai",
    "model_id": "model-x",
    "agent_id": "bh-dev-assist",
    "request_id": "provider-request-id"
  },
  "usage": {
    "input_tokens": 3200,
    "output_tokens": 870,
    "cached_input_tokens": 1200,
    "reasoning_tokens": 0,
    "total_tokens": 4070,
    "source": "provider",
    "confidence": 1.0,
    "estimator_version": null
  },
  "classification": {
    "user_request": 320,
    "pack_system": 900,
    "context": 1400,
    "tool_output": 580,
    "memory": 0,
    "unknown": 0
  },
  "attribution": {
    "source": "prompt-assembly-ledger",
    "input": {"base": 800, "pack": 900, "task": 1400, "unknown": 100},
    "output": {"base": 0, "pack": 0, "task": 870, "unknown": 0},
    "modules": {"base.platform": 800, "pack.system": 900, "task.context": 1500, "task.output": 870}
  },
  "result": {
    "status": "success",
    "latency_ms": 8200,
    "retry": false,
    "duplicate": false,
    "waste_reason": null
  },
  "correlation": {
    "logical_call_id": "call_01",
    "parent_event_id": null,
    "attempt": 1,
    "idempotency_key": "..."
  }
}
```

`attribution` 是可选的归因账本。`base`、`pack`、`task`、`unknown` 四类分别表示底座、Pack、任务和无法拆分的消耗；输入与输出分别归因，`modules` 用于控制台按模块展示。宿主没有片段账本时不得猜测，全部进入 `unknown`；底座 Prompt 组装边界可以只记录长度/比例，不保存原文。

事件类型至少包括：`model.requested`、`model.completed`、`model.failed`、`model.cancelled`、`model.retried`、`context.assembled`、`context.injected`、`tool.requested`、`tool.completed`、`tool.output`、`compaction.started`、`compaction.completed`、`session.started`、`session.reused`、`session.orphaned`、`session.completed`、`provider.health`、`budget.threshold`、`budget.exceeded`。`phase.*` 只由可选 phase-context 插件产生。

## 6. 真实值、估算值与幂等

`usage.source` 枚举：

- `provider`：provider 返回的 usage，计费事实首选；
- `host`：OpenCode/宿主报告；
- `tokenizer`：本地 tokenizer 计算；
- `heuristic`：字符/消息粗估，只用于趋势；
- `unknown`：完全未知。

汇总同时返回 `measured_tokens`、`estimated_tokens`、`unknown_events` 和估算占比。估算必须带 `confidence` 与 `estimator_version`。估算值不得冒充 provider 计费值。

幂等键由 `event_id`、`request_id`、`logical_call_id`、`attempt` 共同支持。重复事件不重复入账；重试保留每次 attempt，但报表拆分“有效 token”和“重试 token”。

### 6.1 OpenCode 适配器结论（基于官方接口）

OpenCode 当前官方 Server API 已提供两条可利用的观测路径：

1. `GET /session/:id/message` 返回 `{ info: Message, parts: Part[] }`；官方 `AssistantMessage` 含 `providerID`、`modelID`、`cost`、`tokens.input/output/reasoning/cache.read/cache.write`、`finish` 和错误信息。
2. `GET /event` 与 `GET /global/event` 提供 SSE 事件流；事件包含 `message.updated` 等消息更新，可用于实时采集，再用 message API 做补偿校准。

因此 OpenCode 适配器应采用“事件实时、消息账本校准”的策略：

- SSE 只负责低延迟发现和健康状态，不把中间事件直接当最终计费事实；
- `message.updated`/session message 的 assistant usage 作为可重放事实；
- 适配器保存 OpenCode `sessionID/messageID/partID` 到标准 `logical_call_id` 的映射；
- 连接中断时从 `/session/:id/message` 增量补偿，不依赖 SSE 永不丢失；
- 读取 `tokens` 时不得自行把 `input` 与 `cache.read/cache.write` 重复相加，具体 total 口径交给 L2 Calculation；
- OpenCode 的 `cost` 视为 provider/model catalog 的估算值，必须携带 `pricing_source`，不能当成供应商账单。

官方实现还显示多步 tool-call 会在 assistant message 上累积/更新 usage，且不同版本存在 v1/v2 路由和 usage 语义差异。因此适配器必须记录 `opencode_version`、`api_surface` 和 `raw_usage_shape`，并提供版本化 contract fixtures；不能把某一版本字段结构写死在 L1。

未来替换 OpenCode 时，只替换 L0 adapter：例如 `acp-adapter`、`direct-sdk-adapter`、`provider-proxy-adapter` 或 `log-replay-adapter`。L1-L3 不感知宿主。

## 7. 无效消耗分类

每个 model call 可被标注为：

- `productive`：结果被任务消费；
- `retry`：上游失败后的重试；
- `duplicate`：重复请求；
- `orphan`：未完成或未被最终回答消费；
- `context_overhead`：系统/Pack/记忆重复注入；
- `compaction_overhead`：压缩与恢复；
- `tool_overhead`：工具输出；
- `aborted`：取消或超时；
- `unknown`。

上下文只记录 hash、token 数、来源类型、注入位置和生命周期，不保存正文。由此可检测重复 `AGENTS.md`、Pack system、memory、工具输出和恢复上下文。

## 8. 存储与保留

### 8.1 三层存储

1. **L0 实时窗口**：内存中保留今日快照和运行中数据，仅供实时提醒。
2. **L1 事实日志**：`.bh-base/token-meter/events/YYYY-MM-DD.jsonl`，append-only、按日滚动、可压缩。
3. **L2 聚合索引**：`.bh-base/token-meter/aggregates/` 下按日、Pack、任务 ID、模型聚合；阶段只作为 Pack 可选标签。

V1 使用 JSONL + JSON 聚合，避免引入新数据库依赖；V2 可通过 sink 插件切换 SQLite/DuckDB；V3 支持外部时序/数仓 sink。

### 8.2 保留策略

- 原始事件默认保留 30 天，可配置；
- 聚合默认保留 365 天；
- 删除前先 compact，保留 schema、聚合版本和删除统计；
- 运行时目录不进 Git、不进入离线升级包覆盖范围；
- 导出必须显式触发并脱敏。

## 9. 聚合与评测

### 9.1 任务 ID 维度

以 `scope.task_id` 为主键（缺失时才回退 `topic_id`）汇总 input/output/total、真实/估算比例、调用数、重试数、底座/Pack/任务/未知归因、模块和模型。阶段只在 Pack 显式上报时作为可选标签，不作为主统计轴。

### 9.2 Pack 横向比较

只允许在任务类型、复杂度标签、成功标准和时间窗口可比时比较。默认展示平均值、P50/P90、完成率、重试率、上下文占比、单位产出 token。归一化指标：

```text
normalized_cost = actual_tokens / baseline_tokens_for_same_task_class
```

V1 不做黑盒质量评分；质量由任务成功、验证通过、产物契约和人工标签等现有信号组成。

### 9.3 底座效率

```text
productive_ratio = productive_tokens / total_tokens
overhead_ratio = (context + tool + compaction + retry + duplicate) / total_tokens
```

页面必须同时展示组成，不以单一分数替代事实。

## 10. 外部调用量、内部观测与告警

本系统必须分开维护两套数字：

1. **公司大模型平台调用量**：由后续接入的公司现有调用量接口提供 `total_tokens`、`used_tokens`、`remaining_tokens`、窗口起止时间、重置时间和抓取时间。40M 属于这套外部额度口径，不能用 blend-heart 本地事件反推，也不能与 Pack 消耗相加后再次展示。
2. **blend-heart 运行消耗**：由本地 observation 账本统计，回答“某个 Pack、任务、流程节点、模型或底座版本在 blend-heart 内消耗了多少 Token”。它用于 Pack/流程实验和底座优化，不承担公司额度的账务对账。

建议配置文件仍为 `control/token-meter/budget.yaml`，但其职责迁移为“外部额度适配与提醒配置”，而非本地团队预算。

```yaml
enabled: true
provider_quota:
  adapter: company-llm-usage-api
  refresh_minutes: 5
  timeout_ms: 3000
  on_unavailable: show_unknown
alerts:
  remaining_percent: [30, 15, 5]
  local_estimated_ratio: [30, 50]
  local_retry_waste_ratio: [10, 20]
policy:
  enforcement: notify_only
  unknown_usage: allow_with_estimate
```

### 10.1 40M 外部调用量窗口的展示口径

公司接口返回后，页面单独展示四个数：

- `provider_total_tokens`：公司大模型平台当前窗口总额，例如 40M；
- `provider_used_tokens`：公司接口返回的已使用量；
- `provider_remaining_tokens`：公司接口返回或由总额减已使用得到的剩余量；
- `provider_reset_at`：公司平台窗口重置时间。

> 公司接口是额度事实来源；接口不可用时展示“外部额度暂不可用”，不能把本地 blend-heart 消耗冒充为公司已使用量。所有提醒仍是 notify-only，不暂停、不排队、不拦截任务。

blend-heart 本地观测单独展示：

```text
blend_heart_total = Σ observation.usage.total_tokens
blend_heart_base = Σ attribution.base
blend_heart_pack = Σ attribution.pack
blend_heart_task = Σ attribution.task
```

本地统计可以继续提供预测，但它只预测 blend-heart 未来实验消耗，不预测公司额度账务。两者必须在 API、页面和导出中拥有不同字段和不同视觉层级。

必须同时提供：

- 公司接口返回的总额、已用、剩余、重置时间和数据新鲜度；
- blend-heart 总消耗与实测/估算比例；
- Pack、taskId、流程节点、底座版本、模型分摊；
- 当前 blend-heart 消耗速率（tokens/min）；
- 重试、重复、失败、未知归因和上下文开销。

外部额度临界时展示公司接口提供的剩余比例和重置时间；本地实验临界时展示高消耗 Pack/流程节点，不把两者合并成一个百分比。

### 10.2 默认策略

- 公司接口剩余量达到 30%/15%/5% 时分别提示关注/紧张/临界；
- blend-heart 本地 estimated 占比、retry waste ratio 达到配置阈值时提示优化；
- 公司额度接口异常时提示数据过期或不可用，但不阻塞本地任务；
- 不再用 `effective_usage`、reservation 或本地事件去判断公司 40M 是否用尽；
- 继续保留 provider quota 与 blend-heart 本地实验消耗的独立展示。

Pack 配额只做本地实验分摊和分析，不在 V1 默认硬切割公司额度；如未来需要部门配额，新增外部额度适配维度即可，不改变 observation 事件协议。

### 10.3 控制台配置

预算由控制台配置，文件只作为持久化真源，不要求用户直接编辑 YAML。建议新增“Token 预算与告警”页面，支持：

- 配置公司额度适配器、刷新周期、超时和接口不可用策略；
- 配置公司额度剩余比例提醒阈值；
- 配置本地 estimated、retry waste、unknown attribution 提醒阈值；
- 设置 Pack、taskId、流程节点的对比默认维度；
- 设置通知方式和每日去重规则；
- 预览公司接口的窗口和数据新鲜度；
- 展示当前配置、下一次生效时间和最近修改人。

建议 API：

```text
GET  /api/v1/token-meter/budget
PUT  /api/v1/token-meter/budget
POST /api/v1/token-meter/budget/validate
GET  /api/v1/token-meter/budget/preview?days=7
GET  /api/v1/token-meter/budget/audit
```

保存流程必须经过：前端校验 → 服务端 schema 校验 → 适配器连通性检查 → 写入配置 → 记录审计 → 返回 `effectiveAt`。当前已运行的请求不回溯改变统计口径。配置保存失败时不得覆盖上一份有效配置。

控制台应把“公司大模型调用量”和“blend-heart 本地实验消耗”展示为两块独立卡片，而不是叠加为一条本地预算时间轴：

```text
公司额度：总额 40M · 已用 X · 剩余 Y · 重置时间 Z · 数据更新时间 T
blend-heart：今日本地消耗 A · Pack B · 任务 C · 底座 D · 估算占比 E
```

预算配置的修改权限应独立于普通 Pack 配置；至少保留 `viewer`、`operator`、`admin` 三种角色语义。V1 可由本机控制台单用户实现，但事件中仍记录 `changed_by` 和配置版本，给未来团队协作留出审计接口。

## 11. 插件接口

插件能力分为两组，必须保持“宿主适配”和“怎么计算”分离：

### 11.1 宿主适配层（L0）

- `host-adapter`：连接 OpenCode、ACP、直接 provider SDK 或未来宿主；
- `event-reconciler`：SSE/回调实时事件与最终 message/账本的对账；
- `context-probe`：读取宿主可公开的上下文边界和消息元数据，不读取敏感正文。

### 11.2 计算与策略层（L2/L3）

- `collector`：从宿主/provider 接收 usage 事件；
- `estimator`：在缺失 usage 时估算；
- `aggregator`：按维度查询和重算；
- `policy`：预算、告警、限流或模型选择建议；
- `quota-provider`：读取公司大模型平台的总额、已用、剩余、窗口和重置时间；它只提供外部额度事实，不写入本地 observation；
- `presenter`：控制台卡片、报表和导出；
- `sink`：SQLite/DuckDB/外部系统。

每个插件声明 `plugin_id`、`version`、`schema_versions`、`host_types`、`capabilities`、`config_schema`、`privacy_policy` 和 `failure_mode`。插件不可直接修改事实事件，只能产生派生结果或策略建议。L0 插件输出标准 observation；L2 插件只接收标准 observation，不得调用 OpenCode API。

`quota-provider` 的最小返回协议：

```json
{
  "provider_id": "company-llm",
  "window_id": "company-daytime",
  "total_tokens": 40000000,
  "used_tokens": 12345678,
  "remaining_tokens": 27654322,
  "window_start": "2026-09-09T01:00:00Z",
  "window_end": "2026-09-09T10:00:00Z",
  "reset_at": "2026-09-09T10:00:00Z",
  "observed_at": "2026-09-09T05:00:00Z",
  "status": "ok"
}
```

接口不可用时返回 `status: unavailable`，页面显示数据过期/不可用；不得使用本地 blend-heart 账本填充 `used_tokens`。

### 11.3 平台能力登记是否合适

合适，但只登记“是否安装健康埋点”，不把具体计算器或报表注册成 Pack 能力。建议在 `registry/system-capabilities.yaml` 增加：

```yaml
token_observation:
  summary: 底座健康 token 观测（只采集标准事实，不负责计价）
  default: true
  scope: platform
  pack_override: false
  failure_mode: fail_open
```

另设可选能力：

```yaml
token_meter:
  summary: token 聚合、预算、告警与控制台查询
  default: true
  scope: platform
  pack_override: false
  failure_mode: degrade_to_observation
```

`token_observation` 是平台健康钩子，不能被 Pack 关闭；`token_meter` 可以缺失或替换实现，但缺失时仍保留事实采集。tokenizer、价格表、外部 sink 和自动策略不作为 `system-capabilities` 的布尔项，而通过插件登记表加载。

## 12. 控制台信息架构

新增“Token 观测”模块，包含：

1. **总览**：今日 token/预算、measured/estimated、成本、告警、Pack/模型分布和数据完整度。
2. **任务/会话详情**：调用时间线、上下文组装、工具往返、压缩恢复、重试、失败和可选 phase 标签；不以固定阶段瀑布作为前提。
3. **Pack 对比**：任务类别筛选、P50/P90、成功率、重试率、上下文开销、归一化效率；phase 只有在双方都提供时才参与分组。
4. **底座健康**：重复注入、工具输出、压缩恢复、失败/重试、孤儿 session、provider 认证/限流/配额和采集丢失率。
5. **预算策略**：上限、阈值、时区、跑批策略、provider quota。
6. **事件诊断**：原始事件、事件链、估算来源、缺失字段和去重结果。

建议 API 前缀：`/api/v1/token-meter/`，至少提供 `overview`、`timeseries`、`tasks/:id`、`packs/compare`、`events`、`budget`、`alerts` 和 `rebuild`。

## 13. 失败降级与安全

- 采集失败：主任务继续，写 `telemetry_error`，页面显示统计不完整；
- usage 缺失：按 provider → host → tokenizer → heuristic → unknown 顺序降级；
- 聚合失败：保留原始事件，后台重算，UI 显示上次成功快照及数据时间；
- 插件缺失：内核仍记录最小事件；
- 所有时间以 UTC 存储，展示按配置时区聚合；
- 默认不保存 prompt/response、源码、密钥、cookie、Authorization header 和工具原文；
- 可选 debug capture 必须显式开启、脱敏且有 TTL。

## 14. 分期实施

### Stage 0：协议与健康埋点

定义标准 observation、usage source、幂等、最小 writer、健康事件和 fixture；不接固定 phase 和 UI。

### Stage 1：OpenCode 适配与对账

接入 OpenCode SSE + message API，加入版本化 contract fixtures、断线补偿和 message usage 对账；同时保留 `bh-batch-runner`、`bh-agent` 的宿主上下文关联。

### Stage 2：计算、预算与控制台

加入独立 calculation engine、API、总览、任务/会话详情、Pack 对比、每日上限、阈值告警和跑批超限策略。

### Stage 3：效率优化

加入重复上下文、retry/duplicate/orphan、compaction 成本和底座优化建议。

### Stage 4：宿主与生态扩展

加入 ACP/直接 SDK/代理适配器、tokenizer、价格表、SQLite/DuckDB、外部 sink、团队级聚合和策略插件。

## 15. 验收标准

- 任一模型调用能关联到 base/pack/task/session/run 和标准 observation，缺失值不猜测；phase 只在显式提供时出现；
- provider usage 与估算 usage 在事件、聚合和 UI 中可区分；
- 同一事件重放不会重复计数；重试可拆分并计算浪费率；
- 单任务能按任务 ID 显示底座/Pack/任务/未知、模块、模型、来源和事件数，Pack 能按可比任务类别比较，底座能显示 overhead 组成；
- 今日 token/成本达到阈值会按去重规则提醒，预算策略本身不暂停、不排队、不拦截任务；
- 统计组件异常不阻塞模型调用、Pack 装载和跑批；
- 默认数据不含 prompt/response 原文和凭据；
- 删除/保留策略、schema 版本和聚合版本可追踪；
- CLI、API、控制台和重算流程有离线验收夹具。

## 16. OpenCode 官方依据

- Server API：[`packages/web/src/content/docs/server.mdx`](https://github.com/anomalyco/opencode/blob/dev/packages/web/src/content/docs/server.mdx) —— `/session/:id/message`、`/event`、`/global/event`。
- SDK 类型：[`packages/sdk/js/src/gen/types.gen.ts`](https://github.com/anomalyco/opencode/blob/dev/packages/sdk/js/src/gen/types.gen.ts) —— `AssistantMessage.tokens/cost/providerID/modelID`。
- usage 归一化：[`packages/opencode/src/session/session.ts`](https://github.com/anomalyco/opencode/blob/dev/packages/opencode/src/session/session.ts) —— cache/input/output/reasoning 与 cost 的计算边界。
- 执行落账：[`packages/opencode/src/session/processor.ts`](https://github.com/anomalyco/opencode/blob/dev/packages/opencode/src/session/processor.ts) —— step finish 时写入 usage、cost、tokens。
- ACP usage：[`packages/opencode/src/acp/usage.ts`](https://github.com/anomalyco/opencode/blob/dev/packages/opencode/src/acp/usage.ts) —— 从 assistant message 读取 tokens/cost 并推送 usage update。

这些链接是 OpenCode 的宿主适配依据，不是 blend-heart 的计算规范；OpenCode 变更时只更新 L0 adapter 和 contract fixtures。

## 17. 后续同步项

实现前需同步：

- `design-blend-heart/CURRENT.md` 的观测面与能力清单；
- `design-blend-heart/show_docs/diagrams/01-base-architecture.html`；
- `registry/system-capabilities.yaml` 与新增 `registry/token-meter.yaml`；
- Pack 阶段映射约定；
- `tools/bh-console-api/README.md` API 清单；
- `verification/` 和 `test-blend-heart/` 的事件、聚合、预算验收。
