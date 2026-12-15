# Z · 动态流程编排调研：给 BH 找一个能嵌入的 workflow 引擎

> 2026-12-15 · 需求：BH 需要动态流程编排（DAG/分支/并行/动态扇出/人工审批/崩溃恢复），Pack 是每个节点的执行者
> 结论：**嵌入式首选 `openworkflow`（OpenWorkflow）；成熟框架备选 Mastra；重活兜底 Temporal；平台类基本排除。**

---

## 0. 需求翻译

把 BH Mission 的设计翻译成引擎能力：

| BH 概念 | 需要的引擎能力 |
|---|---|
| Mission | workflow / 一次 run |
| 节点 + Pack | step，内部调用 Pack（BhPort）执行 |
| 依赖（A→B） | 步骤顺序 / 步骤间传值 |
| 并行、动态扇出 | parallel、dynamic steps |
| dispatchAt（不早于） | durable sleep / schedule |
| 人工审批 | waitForSignal / suspend-resume |
| 失败重试、超时 | per-step retry / timeout |
| 预算、取消 | run 级预算（自定义）/ cancel |
| 崩溃恢复 | memoized replay，只重跑未完成步骤 |
| 审计 | run 历史、事件、Dashboard/OTel |

**硬约束（来自 BH 现状）：**
- Node.js 环境；
- 单机为主，最好不要新增独立服务（BH 已有 scheduler/console-api 唯一写者）；
- 状态最好落在 BH 自己的存储（SQLite / control 文件）；
- Pack 是执行者，引擎只做控制流，不能另起一套任务执行路径；
- 老功能零影响（feature flag，之前 V-模块边界 已定）。

---

## 1. 候选全景

| 项目 | 形态 | License | 服务端要求 | 关键能力 | GitHub（2026-12） | 适配 BH 判断 |
|---|---|---|---|---|---|---|
| **[openworkflow](https://github.com/openworkflowdev/openworkflow)** | **库**（npm） | Apache-2.0 | **无**（DB 即真源：SQLite/Postgres/自定义） | durable steps、parallel、dynamic steps、child workflows、signals、sleep、schedule、retry、cancel、versioning、Dashboard、OTel | 1,364★，npm 0.12.0，活跃 | ✅ **首选** |
| [Mastra](https://github.com/mastra-ai/mastra) | 框架（npm） | Apache-2.0 core + EL(ee/) | 无（自带存储/LibSQL） | workflow steps `.then/.parallel/.branch`、suspend/resume、agents、Studio | 30,188★，活跃 | ✅ 备选（重一点，agent-first） |
| [Temporal](https://github.com/temporalio/temporal) | SDK + 服务 | MIT | **需要 Temporal 集群**（服务+DB） | durable workflow、child workflow、signal/query、schedule、saga | 最成熟 | ⚠️ 兜底（太重） |
| [Inngest](https://github.com/inngest/inngest) | SDK + 服务(Go) | 仓库 License 待核对 | 需要 Inngest server（自托管） | step functions、sleep/event 等待、retry、cancel | 6,128★ | ⚠️ 事件驱动，多一个服务 |
| [trigger.dev v3](https://github.com/triggerdotdev/trigger.dev) | 平台 + SDK | Apache-2.0 | 自托管需 Docker（整套 web+worker） | runs、schedule、retry、realtime、Dashboard | 16,951★ | ⚠️ 等于引入第二个调度平台 |
| [WorkflowAI](https://github.com/WorkflowAI/WorkflowAI) | 平台（Python） | Apache-2.0 | 自托管整套 | AI feature 版本/运行/审批 | 470★，**已归档 archived** | ❌ 排除 |
| [n8n](https://github.com/n8n-io/n8n) / [Windmill](https://github.com/windmill-labs/windmill) | 平台 | n8n 非 OSI（Sustainable Use）、Windmill AGPL | 整套平台 | 可视化流程 | 大 | ❌ 不可嵌入、双控制面 |
| Vercel Workflow | SDK | — | **绑定 Vercel 平台** | `"use step"`、runId、SSE | — | ❌ 平台绑定 |
| Claude Code dynamic workflows | CLI 特性（不是库） | — | 内置 | JS 脚本 `agent()/pipeline()/parallel()`、schema | — | ✅ 作为设计参照 |

**结论：**
- 想「少接一个服务、单机、嵌入 BH」→ **OpenWorkflow**；
- 想要「更大生态 + 顺带 agents」→ Mastra；
- 要「跨月跨年的关键长流程 + 有运维团队」→ Temporal；
- 平台类（n8n/Windmill/trigger.dev/WorkflowAI）都与「BH 自己就是控制面」冲突，不做。

---

## 2. OpenWorkflow 深挖（首选）

### 2.1 架构

```
App ──ow.runWorkflow(spec, input)──► backend(SQLite/Postgres)
                                        │
                                 Workers（无状态进程）
                                        │ claim / 重放 / 执行
                                        ▼
                                  run: pending→running→completed/failed/canceled
```

- **Workflow** = durable function；**Step** = durable checkpoint；**Worker** = 无状态执行器；
- **DB 是真源**，没有独立编排服务（这是和 Temporal/Inngest 最大的差别）；
- 执行时从头重放：**已完成步骤返回缓存结果，只重跑未完成步骤**（memoization）；
- durable sleep / signals / heartbeat+lease 实现崩溃恢复；
- 后端可选 PostgreSQL / SQLite / **自定义 backend**（可以落 BH 自己的存储）。

### 2.2 API 形态

```ts
export const mission = defineWorkflow({ name: "pay-v2-migration" },
  async ({ input, step }) => {

    // 串行：一个节点一个 step（Pack 在 step 里执行）
    const research = await step.run({ name: "m-research" }, async () =>
      await bhPort.runPack({ pack: "research", prompt: input.goal }));

    // 并行
    const [design, script] = await Promise.all([
      step.run({ name: "m-design" }, () => bhPort.runPack({ pack: "superpowers" })),
      step.run({ name: "m-script" }, () => bhPort.runScript("archive")),
    ]);

    // 动态扇出：stable id 保证重放正确
    const fixes = await Promise.all(input.files.map(f =>
      step.run({ name: `fix:${f}` }, () => bhPort.runPack({ file: f }))));

    // 人工审批：durable 等待 signal（可 7 天）
    const verdict = await step.waitForSignal<{ approved: boolean }>({
      signal: `approval:${input.missionId}:m-design`,
      timeout: "7d",
    });

    return { research, design, fixes };
  });
```

### 2.3 能力清单（文档确认）

- **Parallel steps**：`Promise.all` 并发，每个 step 独立 memoize；
- **Dynamic steps**：同名自动 `:1/:2`，或稳定 ID（`fix:${file}`）；列表增删不影响已完成步骤；
- **Child workflows**：父子 workflow；
- **Signals**：`step.sendSignal` / `step.waitForSignal({signal, timeout})`——正好做人工审批/回调/工作流间协调；
- **Sleep**：durable，不占 worker；
- **Schedules**：定时触发；
- **Retries / Versioning / Canceling**：齐；
- **类型安全**：Standard Schema（Zod/Valibot/ArkType）；
- **可观测**：Dashboard、OpenTelemetry、Sentry、Prometheus；
- **生产**：Postgres backend、namespaces。

### 2.4 许可证与成熟度

- Apache-2.0；TypeScript，Node >= 22.22.0（也支持 Bun）；
- npm `openworkflow@0.12.0`；运行时依赖极少（cron-parser 等）；
- GitHub 1,364★ / 74 forks，创建于 2025-10，**2026-12 仍在频繁提交**，open issues 14。

⚠️ 年轻：0.12.x，API 可能变动；需要 spike 验证，不要直接上主链路。

---

## 3. 备选与兜底

### 3.1 Mastra（成熟框架）

- TypeScript AI 框架：workflow `createWorkflow` + `createStep`，`.then()` 串行、`.parallel()` 并发、`.branch()` 条件；
- 数据契约用 Zod/Valibot/ArkType；
- **suspend/resume** 支持人机在环（注意：非 JSON 状态需要 superjson 自定义序列化，否则 resume 会失败——已知坑）；
- 自带 agents、RAG、evals、MCP、Studio；
- 许可证：core Apache-2.0，`ee/` 目录为 Mastra Enterprise License（商用需付费）。

判断：**如果 BH 想顺带引入 agent 框架，Mastra 更全**；但比 OpenWorkflow 重，且 suspend/resume 有序列化坑。

### 3.2 Temporal（成熟兜底）

- 金标准：跨月/年长流程、saga 补偿、signal/query、schedule、search；
- MIT；但需要跑 Temporal 服务 + 存储（Postgres/Cassandra），运维成本高。

判断：**BH 单机底座不划算**；若公司有现成 Temporal 集群，Mission 直接映射其 workflow/child workflow 即可。

### 3.3 Inngest（事件驱动）

- Go server（自托管）；step functions，`step.sleep`、`step.waitForEvent`、retry、cancel；
- 适合事件驱动后台作业。

判断：比 Temporal 轻，但仍多一个服务；BH 已有自己的 scheduler，不优先。

### 3.4 trigger.dev v3

- Apache-2.0，自托管 Docker，runs/schedule/retry/realtime 面板很成熟；
- 但它是**整套平台**（web + worker infra），接进来等于引入第二个调度与任务系统，和「BH 唯一控制面」冲突。

判断：**不建议作为 Mission 引擎**；它更适合独立产品。

---

## 4. 如何把 Pack 变成节点执行者

关键边界：**引擎管控制流，Pack 管执行；引擎不绕开 BH 的 job/run/题。**

```text
Mission workflow（OpenWorkflow）
  └─ step.run({ name: nodeId }, () => bhPort.runPack({...}))
         │
         ▼
  BhPort（现有接口）
   → upsertJob（workflow 自动开题）
   → scheduler → run（OpenCode + Pack 方法）
   → topic-progress / run 状态回读
   → 返回 report + evidence 给 step
```

- 每个节点 step 名 = `missionId/nodeId`（稳定，重放正确）；
- **step 幂等**：Pack run 带 `runId` 作为幂等键；重放时已完成步骤不重跑，进行中的步骤按 at-least-once 处理；
- 审批：console-api 收到人通过/驳回 → 发 `signal` 唤醒 `waitForSignal`；
- `dispatchAt`：用 durable sleep（“不早于”语义）或 schedule；
- 预算/超时：step timeout + Mission 自记账本；
- 取消：workflow cancel 时清理在跑 run（调 BH cancel）。

**这正好落实之前 W-触发与依赖 的结论：节点不单独 cron，触发权在 Mission。**

---

## 5. 集成方案（初稿）

- 依赖：`openworkflow` + SQLite backend；文件放 `control/superagent/workflow.sqlite`；
- worker：在 BH 的 runner / console-api 进程内启动（feature flag 默认关）；单机单 worker 即可；
- 老调度不动：Mission 入口仍是一条 `kind=mission` 的 job，由现有 scheduler 触发一次 run；
- 回滚：关开关 + 删 db，BH 老功能零残留；
- Node 版本：OpenWorkflow 要求 **Node >= 22.22**，先确认 BH 运行环境版本；
- 多节点部署再换 Postgres backend / namespaces。

---

## 6. 风险清单

1. **年轻**（0.12.x）：API 变动、bug 风险 → 必须 spike + 版本锁定；
2. **重放语义**：步骤函数必须确定性/幂等；Pack 执行有副作用（文件、PR），步骤内要按 `runId` 去重；
3. **at-least-once**：进行中的步骤崩溃后可能重跑 → Pack run 幂等 + 结果可覆盖；
4. **SQLite 并发**：单机够用；多 worker 多机要上 Postgres；
5. **Node >= 22.22**：BH 若还在旧版 Node 需先升级；
6. **审批耦合**：console-api 必须实现 signal 发送（否则审批永远超时）；
7. **监控**：OpenWorkflow 自带 Dashboard/OTel，但 BH 事件流也要接入（correlation = missionId）。

---

## 7. 建议的 spike（2 周）

| 阶段 | 做什么 | 验收 |
|---|---|---|
| 1 天 | `npm i openworkflow`，SQLite backend，hello workflow | 跑通、重启不重跑已完成步骤 |
| 2 天 | 把融融 5 节点 Mission 映射成 workflow，Pack step 走 BhPort mock | 顺序/并行/动态扇出正确 |
| 1 天 | 审批：`waitForSignal` + console-api 发 signal | 停 7 天模拟、信号唤醒 |
| 1 天 | 崩溃恢复：跑到一半 kill worker | 只重跑未完成步骤 |
| 2 天 | 对比现有 Demo 引擎：语义是否覆盖（预算/卡壳/迟到策略需自补） | 决定 adopt 还是只借语义 |

---

## 8. 一句话结论

> **要嵌入式、单机、零新服务：OpenWorkflow（Apache-2.0，SQLite 即真源，signals 做审批，重放做恢复）。**
> 要生态和 agents 一起：Mastra。要最重最稳：Temporal。平台类不要接。
> Pack 始终是节点执行者，引擎只把「谁先谁后、并行还是扇出、等不等审批、崩了从哪继续」变成可持久化的代码。

---

## 9. 修正（2026-12-15）：星星数与维护者核查后的结论调整

对「星星少、没页面、靠不靠谱」的核查结果：

| 核查项 | 结果 |
|---|---|
| Stars / forks | 1,364★ / 74 forks，0.12.x |
| **Bus factor** | **≈1**：jamescmartinez 791 commits，其余贡献者 1–4 次或全是 bot |
| 页面 | **有**：`npx @openworkflow/cli dashboard`（localhost:3000），但功能简单，远不如 Temporal UI / Mastra Studio / trigger.dev 面板 |
| 活跃度 | 好（2026-12 仍在日更），但单点维护风险真实存在 |

**调整后的结论：**

1. **OpenWorkflow 不作为 BH 主链路引擎**。单维护者 + 0.x 对底座来说风险不可接受；只保留两种用法：
   - 作为**语义参考**（steps/parallel/dynamic/signal 的语义我们照抄）；
   - 作为**实验性 adapter 后端**（接口封装后可随时换），不进主线。
2. **首选改为「自研薄引擎」**：把 Mission Demo 引擎的语义落到 console-api（`control/superagent/events.jsonl + checkpoint`），页面直接用 bh-web 的 Mission Studio（画布/事件/报告/覆盖已有）。零新依赖、成熟度风险为零，与 BH 单写者/文件存储约束天然一致。
3. **想要现成框架 → Mastra**（30,188★、公司支持、core Apache-2.0、自带 Studio、suspend/resume；注意 ee/ 目录是 Enterprise License，序列化要 superjson）。
4. **要最重最稳 → Temporal**（MIT、Temporal Web UI、生态最大；代价是要运维一个集群）。
5. 平台类（n8n / Windmill / trigger.dev / WorkflowAI）维持排除。

**关键工程手段**：无论选谁，先把引擎抽象成 `MissionEngine` 接口：

```ts
interface MissionEngine {
  start(plan): missionId
  dispatch(nodeId): Promise<report>     // 内部走 BhPort → Pack
  waitApproval(nodeId, timeout): Promise<decision>
  retry(nodeId) / cancel(missionId) / resume(missionId)
  state(missionId): snapshot            // 供 bh-web 页面渲染
}
```

这样「引擎靠不靠谱」不再是命门：接口后面可以是自研、Mastra、Temporal 或 OpenWorkflow，随时可换。

---

## 10. 来源

- [OpenWorkflow 官网 Overview](https://openworkflow.dev/docs/overview) · [Dynamic Steps](https://openworkflow.dev/docs/dynamic-steps) · [Parallel Steps](https://openworkflow.dev/docs/parallel-steps) · [Signals](https://openworkflow.dev/docs/signals)
- [github.com/openworkflowdev/openworkflow](https://github.com/openworkflowdev/openworkflow)（Apache-2.0，1,364★，npm 0.12.0）
- [github.com/mastra-ai/mastra](https://github.com/mastra-ai/mastra)（30,188★）
- [github.com/temporalio/temporal](https://github.com/temporalio/temporal)
- [github.com/inngest/inngest](https://github.com/inngest/inngest)
- [github.com/triggerdotdev/trigger.dev](https://github.com/triggerdotdev/trigger.dev)（Apache-2.0）
- [github.com/WorkflowAI/WorkflowAI](https://github.com/WorkflowAI/WorkflowAI)（archived）
- [n8n](https://github.com/n8n-io/n8n) · [Windmill](https://github.com/windmill-labs/windmill)
- [Claude Code dynamic workflows](https://code.claude.com/docs/en/workflows.md)（设计参照）
