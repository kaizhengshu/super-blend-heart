# Token 监控页面调研

日期：2026-09-09  
范围：参考主流 LLM / Token 监控产品的官方页面与文档，为 blend-heart Token 观测页提供信息架构选型。本文只记录页面与交互启示，不改变底座统计协议。

## 一、官方产品观察

### Langfuse：分析型仪表盘 + Trace 下钻

- 官方自定义 Dashboard 支持从 traces、observations、scores 选择数据源，再选择 metric、dimension、filter 和图表类型；支持按 user、model、time、trace name 分组，以及 trace/user/session 多级聚合。
- 官方内置 Cost、Latency、Usage 仪表盘，说明首屏适合使用可组合的少量核心 widget，而不是把所有维度直接铺开。
- 官方 Token & Cost Tracking 将 usage 与 cost 按 input/output/cache 等 usage type 拆分，并允许 ingested 与 inferred 两种来源；这强化了“实测/估算分开”的视觉需求。
- 官方 trace best practices 强调每一次 generation、tool call 都应在树中可见，避免把整个 agent loop 聚合成一条记录；这对应 blend-heart 的任务 ID → 事件 → 模块下钻。

来源：

- [Langfuse Custom Dashboards](https://langfuse.com/docs/metrics/features/custom-dashboards)
- [Langfuse Token & Cost Tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking)
- [Langfuse Trace Best Practices](https://langfuse.com/docs/observability/best-practices)

### LangSmith：预置监控分区 + 可配置比较

- 官方预置 Dashboard 按 Traces、LLM Calls、Cost & Tokens、Tools、Run Types、Feedback Scores 分区；不是一张巨大表，而是先看运行健康，再看 Token/成本。
- Cost & Tokens 支持按 token type 拆分 input/output，并可在 trace tree 中看到父子 run 汇总。
- 自定义图表支持 metric、filter、group by 和 data series；官方提供 token usage over time、most expensive models 等模板。
- group by 可使用 run tag、metadata、run name、run type；图表可用 line、stacked bar、KPI、ranked bar、donut、table。

来源：

- [LangSmith Monitoring Dashboards](https://docs.langchain.com/langsmith/dashboards)
- [LangSmith Cost Tracking](https://docs.langchain.com/langsmith/cost-tracking)

### Helicone：运维型总览 + 细分入口

- 官方 Dashboard 首屏直接显示 Avg Cost / Request、Avg Prompt Tokens / Request、Avg Completion Tokens / Request、Avg Total Tokens / Request。
- 同一页同时显示 Requests、Errors、Top Models、Top Providers、Costs、Users、Latency、Time to First Token、Tokens / Minute。
- 左侧导航把 Dashboard、Requests、Segments、Sessions、Properties、Users、Cache、Alerts 分开，说明“概览”和“明细/分群/告警”应该是不同层级。

来源：[Helicone Dashboard](https://us.helicone.ai/dashboard)

### OpenAI：预算/用量型仪表盘

- 官方 Usage Dashboard 以 reporting period 和 project selector 为入口，可按一个或多个 project 筛选。
- 用量详情支持 interval 选择，包含 1 分钟 Token Per Minute 观察；Usage 与成本/账单是两个概念，不能混成一张数值。
- 官方 Usage API 支持按 project、user、api key、model、batch、service tier 分组，并支持 1m/1h/1d 时间桶和 CSV 导出。
- 这类页面的重点不是 Trace 树，而是“窗口、趋势、分组、导出、预算对账”。

来源：

- [OpenAI Reviewing API Usage and Costs](https://help.openai.com/en/articles/10478918-api-usage-dashboard)
- [OpenAI Usage API Reference](https://platform.openai.com/docs/api-reference/usage/audio_transcriptions_object)
- [OpenAI Monthly Usage Export](https://help.openai.com/en/articles/20001072)

### Datadog：多维运维监控 + 独立告警

- 官方 LLM cost 页面将 token/cost 指标与 model_name、model_provider、ml_app 等标签绑定，并允许按 team、customer tier、feature、environment 等维度分组。
- 官方强调在同一指标查询上独立配置 metric monitor，说明告警应是页面数据之上的独立层，不应把“超过提醒线”做成阻塞交互。

来源：

- [Datadog LLM Observability Cost](https://docs.datadoghq.com/llm_observability/investigate/cost/)
- [Datadog LLM Observability](https://docs.datadoghq.com/llm_observability/)

## 二、共性结论

1. 首屏只回答“现在是否健康、消耗多少、趋势是否异常”；详细维度放到筛选和下钻。
2. 过滤器是全局能力，不是每张图各自藏一个筛选器。
3. 时间趋势、KPI、排行/堆叠条、表格/Trace 树各自服务不同问题，不应强行用一种图解决全部问题。
4. Token 监控至少需要三种层级：概览、分组分析、单任务/单请求明细。
5. 观测事实、推算值、成本换算、预算提醒要分层展示；不要把 estimated 与 measured 混成一个“看起来精确”的数字。
6. 告警是独立的提示层；成熟产品允许继续查看和继续运行，不把监控页面变成任务拦截器。

## 三、对 blend-heart 的直接映射

| 外部产品概念 | blend-heart 对应 |
|---|---|
| project / trace / session | pack / taskId / sessionId |
| generation / run | model observation / runId |
| metadata / tags | base、pack、module、model、taskId |
| input / output / cache | input、output、reasoning、cache read/write |
| cost dashboard | Token 窗口、预测、实测/估算、未来成本插件 |
| alert / monitor | Soft/Hard 中文提醒，notify-only |
| trace tree | taskId → observation → module/model 明细 |

blend-heart 的差异点是：`base` 和 `pack` 不是普通业务标签，而是需要并列观察的消耗所有者。因此应把“底座 / Pack / 任务 / 未归因”设为固定一级归因，而不是仅作为隐藏筛选字段。

## 四、页面设计启示

推荐采用“任务观测工作台”而不是纯 FinOps Dashboard：

```text
全局筛选（日期 / 窗口 / Pack / taskId / model）
        ↓
预算与健康概览（总量、40M 窗口、预测、实测/估算、提醒）
        ↓
趋势 + 归因分摊（小时趋势、底座/Pack/任务/未知）
        ↓
任务账本（taskId 列表，点击展开模块/模型/事件）
        ↓
请求/事件抽屉（单条 observation、来源、重试、幂等、时间）
```

该结构吸收 Langfuse/LangSmith 的下钻、Helicone/OpenAI 的用量概览、Datadog 的标签和告警分离，但不引入外部平台式复杂配置器。

## 五、blend-heart 的口径修订

用户补充确认：40M 是公司大模型平台调用量窗口，后续通过公司现有接口获取总额和已使用量；blend-heart 本地 Token 监控不负责推算或对账公司额度。

因此页面必须固定分成两块：

- **公司额度卡**：外部接口返回的总额、已用、剩余、重置时间、更新时间和接口状态；
- **blend-heart 实验卡**：本地运行产生的 Token，按 Pack、taskId、流程节点、底座版本、模型、实测/估算、重试和未知归因分析。

40M 不再作为本地 `team-daytime` 预算的 `hardLimit`，也不应把本地事件累计值展示成公司平台的已使用量。外部额度接口不可用时显示“额度数据不可用”，本地实验统计仍可继续工作。
