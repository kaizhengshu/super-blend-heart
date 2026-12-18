# 融核流程编排：三层架构与维护索引

**基线：** 公共主分支 `7b59882e331d11b07d6bf51a591a2a063efc7858`，Git tree `83993cb765b41601aab7fd070cc632a7a813d174`。下文的严格文件协议是**显式配置**的节点交接，不等于改写所有历史模板。

```mermaid
flowchart TD
  P["① 调度与执行：本次派到了吗？"] -->|绑定回执| R["② 节点产出：实际做了什么？"]
  P -->|查不到原受理事实| U["待核实：查原单，不重复发"]
  R -->|候选证据| G["③ 外层验收：本版可交付吗？"]
  G -->|缺件、错版或待人工签| S["不发布、不推进"]
  G -->|符合已配置门禁| H["A 发布版本；B 按协议绑定"]
```

## 三层分别负责什么

### ① 调度与执行

- **负责：** 检查前序、时间、准入与写入租约；记录运行意图、尝试和绑定；通过执行适配器派工，沿原关联读取执行证据。
- **不负责：** 受理、启动、执行器退出都不等于业务通过；原受理事实未知时，刷新不能作为再发一次的理由。

### ② 节点指令与产出

- **负责：** Prompt / Pack / 脚本按本节点要求工作。提示词能说明任务及希望产出的文件；执行结果、文件、摘要及证据作为候选交回。
- **不负责：** 指令里写了路径不代表路径会成为跨节点协议；节点自述“完成”不能代替校验。Pack 的工作目录、评审稿、运行记录不自动成下游输入。也不能靠声明交接文件约束任意代码实际落盘；写入准入是另一层控制。

### ③ 外层验收、发布与绑定

- **负责：** 核对回执身份、证据与声明产物，按模板走配置的设计确认、同伴复核、人工验收等门禁；通过后发布版本，B 按引用形成只读绑定。
- **不负责：** 不接受同名替换，不把人审归档当机器输入；审批不是替业务方给出生产签字。不是所有节点默认配齐所有门禁。

## 代码入口树

- **控制台路由**：[index.mjs](../../tools/bh-console-api/index.mjs#L785-L790) 转发新工作流接口；[http.mjs](../../tools/bh-console-api/workflows/http.mjs#L22) 挂接 API；[workflow/index.mjs](../workflow/index.mjs) 处理命令、视图及交接读取。
  - **调度、在途恢复**：[domain/schedule.mjs](../workflow/domain/schedule.mjs#L9) 算候选；[domain/admission.mjs](../workflow/domain/admission.mjs#L112) 管准入；[runtime.mjs](../workflow/runtime.mjs#L55-L83) 分开处理新派和原绑定未知；[adapter.mjs](../../tools/bh-console-api/workflows/adapter.mjs#L66) 接真实执行端；[execution-evidence.mjs](../../tools/bh-console-api/workflows/execution-evidence.mjs#L47) 从会话提取尝试证据。
  - **节点产出与交接**：[evidence.mjs](../workflow/domain/evidence.mjs#L33-L58) 固定输入和核对身份；[artifact-protocol.mjs](../workflow/domain/artifact-protocol.mjs#L46-L62) 解析清单，[发布构建](../workflow/domain/artifact-protocol.mjs#L108)；[dependencies.mjs](../workflow/domain/dependencies.mjs#L26-L44) 按引用取已发布文件；[handoff-snapshot.mjs](../workflow/domain/handoff-snapshot.mjs#L15-L49) 分开接收快照、已发布文件和人用归档。
  - **外层程序与人工门禁**：[receipt.mjs](../workflow/domain/receipt.mjs#L9-L53) 先过身份、回执与证据检查；[program-check.mjs](../workflow/program-check.mjs) 是程序检查入口；[review.mjs](../workflow/domain/review.mjs#L68-L77) 决定后续审核，[actions.mjs](../workflow/domain/actions.mjs#L109-L124) 区分现场核实、重查、定向变更和批准/退回。
  - **前端**：[HandoffSettings.vue](../../bh-web/src/workflows/designer/HandoffSettings.vue) 声明交接；[RunGraph.vue](../../bh-web/src/workflows/run/RunGraph.vue) 显示状态；[RunWorkspace.vue](../../bh-web/src/workflows/run/RunWorkspace.vue) 是实例工作区；[RunOutputs.vue](../../bh-web/src/workflows/run/RunOutputs.vue) 看产物；[ReceivedHandoff.vue](../../bh-web/src/workflows/run/ReceivedHandoff.vue#L17-L56) 看 B 实收；[RunReport.vue](../../bh-web/src/workflows/run/RunReport.vue) 看流程报告。

普通 cron 有其[控制台调度入口](../../tools/bh-console-api/index.mjs#L300-L311) 及 [batch scheduler](../../.opencode/lib/bh-batch-scheduler-lib.js)。不要把普通定时任务的调度状态、节点阶段收据和整个工作流已经验收视为同一字段。

## A → B：两个最小配置例

**固定单件。** A（Matt）声明 `design.spec`，种类 `topic`，来源是 design 阶段的 `draft/spec.md`。B（开发）引用 `{type: "artifact", nodeId: "matt", key: "design.spec"}`。设计文件可在阶段确认时留证，但下游只从 A 完成后的已发布版本取；该例若后续阶段观察到原稿被更改、删除或无法核对，不能发给 B。A 另外生成的工作纪要仍可作为 A 的记录，不会随这个引用自动传给 B。[固定件源码用例](../tests/workflow-artifact-handoff.test.mjs#L12-L20) · [缺件及替换用例](../tests/workflow-artifact-handoff.test.mjs#L74-L100)

**受约束动态多件（配置例）。** A 同时声明固定接口契约和动态项 `design.attachments`。动态项选来源阶段、清单路径、可收件目录和上限；例如限定 `design-doc/attachments` 下最多 3 件。清单只交 `{"files":["design-doc/attachments/库存规则.md","design-doc/attachments/联调约束.txt"]}`。B 可只绑定固定接口契约，也可单独再绑定 `design.attachments`。选入成员必须是本阶段采集的、符合声明范围的文件；清单不决定收件人、摘要或权限，自己也不是交付正文。A 的人审纪要没被发布或引用就不进 B。[成员验证](../workflow/domain/artifact-protocol.mjs#L23-L55)

## 遇到问题先分清是哪种操作

- **没收到原受理回执：** 重启后若查不到原受理事实，显示待核实、保留原绑定，不重发。有可关联原回执时走恢复；无法证实原任务已停或外部副作用不明，继续核对而不是猜通过。
- **缺件或错版：** 产出缺失、观察到签过的原稿被换、绑定失效，都不能挑别版凑数。若原件可恢复，按**原版本**重新读取，或在可重查的验收状态重新评估同一成果；不能把补做新文档写成“重查通过”。
- **切回「收到的交接」：** 仅记选择与阅读位置，不用上次正文冒充结果。按节点、绑定与摘要发无缓存 GET，权限和原件字节都通过才恢复正文；当前原件损坏/缺失返回 409，无访问权或已无有效绑定不提供正文。不会闪出旧文或回退到同名文件。[绑定与读取授权](../workflow/index.mjs#L296-L313) · [原件摘要](../workflow/delivery.mjs#L32-L36) · [浏览器专项](../../bh-web/tests/workflow-handoff-revalidate-browser.test.mjs)
- **撤回或确定返工：** 历史证据可以保留，但撤回的发布版本不能给新下游派工。重开产出用新的跑次/绑定，并按定向影响范围重新验收、发布和绑定；不是复用旧签字。[撤回用例](../tests/workflow-artifact-handoff.test.mjs#L105) · [变更状态机](../workflow/domain/changes.mjs)

**不在此索引的结论：** 实验室的 OpenCode 按需选读桥不是正式产品默认链路；这里不证明生产就绪、公司真实审批、业务系统已上线，也不把归档中的全部文件视为跨节点协议。
