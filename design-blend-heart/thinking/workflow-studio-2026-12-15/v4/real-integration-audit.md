# 工作流 V4 · BH 真实接入审计

审阅范围为本仓 2026-12-15 的主线源码。未连接公司内网，未注册作业、推进运行或启动模型。演练使用本地数据。即使检测到可用的 BH 控制台，也不能据此认定当前画布可以原样执行。

**接入结论**　主线可复用模板读取、Mission 状态、审批操作、批次作业及题目录索引。以下五项会影响派工对象、执行次数或验收结论，接通生产写入前都应处理。

## P0 1　模板身份和输入版本　·　部分可接

- **主线事实**　[注册路由](../../../../blend-heart/tools/bh-console-api/index.mjs#L2812) 接收 `requirement`、`templateId`、`cron` 和 `autoApprove`。未知模板可能回退到 `rd-5step`。[模板解析](../../../../blend-heart/agentic-workflow/lib/templates.js#L163) 优先读个人目录，再读团队目录，同 ID 只保留前者。接口不会应用画布中的 `steps` 或读取浏览器 IndexedDB。
- **演练处理**　[模板库](model.js) 的公司模板只读，个人副本和公共节点版本保存在浏览器。[资料包](materials.js) 用 SHA-256 锁定用户选中的文件版本。演练内发布不会改变其他同事的模板。
- **生产需修**　用来源、模板 ID、版本和内容摘要共同确认计划，禁止静默换模板。验证后发布公共节点，启动时解析一次并固定版本。将主需求、补充指令、参考资料分别映射为受控文件引用并复验内容。缺少引用或能力时阻止派工。

## P0 2　节点语义与审批　·　基础可接，闭环待扩展

- **主线事实**　[引擎](../../../../blend-heart/agentic-workflow/lib/engine.js#L144) 用 `nodes[].depends` 表达无环依赖，默认并发上限 2。普通派工检查时间窗和准入，人工关口单独按依赖进入待签。[作业映射](../../../../blend-heart/agentic-workflow/lib/bh.js#L41) 会将 gate、loop 归为 prompt，缺少 scriptPath 时运行占位脚本。循环条件仅在模拟推进路径运行，[控制台回报](../../../../blend-heart/agentic-workflow/lib/engine.js#L300) 没有对应循环处理。
- **演练处理**　[调度演练](engine.js) 提供验收、修复、复验、超限转人工，以及多个人工环节、核对清单、独立复核与 Matt 阶段确认。主线已有人工关口与节点后审批，其余流程需独立核实。
- **生产需修**　将顺序步骤指向前一组全部节点，同组分支共享前序依赖。已登记 Pack 转 `workflow + pack`，作业端使用 `packId`。纯提示词转 `prompt`，脚本标识解析为已登记的 `scriptPath` 并核对参数能力。独立人工步骤用 `gate`，执行后签字用 `approval: human`。通过和驳回分别走 `/approve` 与 `/reject`，向 approve 传“驳回”仍会通过。双节点循环、多人签字或阶段边界缺少执行支持时，拒绝直接注册。

## P0 3　时间窗和入口范围　·　按时段准入已有，定向唤醒待扩展

- **主线事实**　[时间判断](../../../../blend-heart/agentic-workflow/lib/time.js#L42) 使用北京时间，窗口含起点、不含终点，支持跨日。默认入口为每天 21:00。[批次执行器](../../../../blend-heart/tools/bh-batch-runner/index.mjs#L139) 只向 Node 传脚本路径，未把入口 prompt 的 Mission 编号作为参数传递。[入口脚本](../../../../blend-heart/agentic-workflow/cli/mission-tick.mjs#L10) 缺少 `--mission` 时会扫描所有运行。
- **演练处理**　[定时任务](batch.js) 分开显示入口时间、窗口起点与拟补唤醒。模拟改时只影响当前演练。
- **生产需修**　将 `20:00-08:00` 转为 `timeWindow: {from:"20:00", to:"08:00"}`。定向推进指定 Mission，按运行、修订和时刻去重。到点复检依赖、签字和环境，改期撤销旧唤醒，运行结束核对入口停用结果。

## P0 4　作业、题号和执行号　·　可查作业，尝试绑定待补

- **主线事实**　[注册器](../../../../blend-heart/agentic-workflow/lib/runner.js#L29) 先建入口，再为每个节点注册禁用作业，包括 gate 占位作业。失败可能只返回部分作业编号。[作业归一化](../../../../blend-heart/.opencode/lib/bh-batch-jobs-lib.js#L86) 将 scope 和 managedBy 限定为 user 或 base。workflow 保存时可能已自动开题，开题本身不代表执行。[回读路径](../../../../blend-heart/agentic-workflow/lib/runner.js#L70) 取同一作业最新一条运行，普通回退未清除 jobStarted。
- **演练处理**　[研发任务](topics.js) 标注模拟编号，区分已开题与已派工。真实任务链接指向含其他来源的 BH 原列表。预期、历史和本轮有效交付分开显示。
- **生产需修**　从 `state.entryJobId` 和 `state.jobIds[nodeId]` 获取作业编号，再读作业的 `topicId`。登记部分失败需核对入口和已建作业，防止重复注册。每次派工持久化 Mission、节点、尝试、作业和批次执行号。排队受理后等待对应执行出现，无法唯一确认时停止自动收口。重试需隔离旧执行，重新绑定新尝试。

## P0 5　事件、证据与终态　·　有查询能力，验收契约待扩展

- **主线事实**　[Mission 详情](../../../../blend-heart/agentic-workflow/lib/engine.js#L687) 只带最近 50 条事件，at 与 clock 是引擎累计值。[批次日志](../../../../blend-heart/tools/bh-console-api/index.mjs#L2420) 和[消息行更新](../../../../blend-heart/tools/bh-console-api/index.mjs#L2536) 提供不同的 SSE 通道。[运行器](../../../../blend-heart/agentic-workflow/lib/runner.js#L53) 从证据文件名与报告声明推导准入事实，回读成功时可使用节点声明的证据。终态只尝试禁用节点作业，入口仍可启用。已终态的后续 tick 会跳过该运行。
- **演练处理**　[产物中心](output-center.js) 和[阅读器](artifacts.js) 展示模拟产物与证据。Git 分支和提交是示例，未读取业务仓。[恢复演练](recovery.js) 展示问答、断流与会话换代，不操作真实运行。
- **生产需修**　从已绑定的批次执行读取报告，按实际文件、版本、摘要和 Git 归属验收。节点本地语义自检一次，按策略追加独立复核及人工签字。工作流事件、消息投递和审批分别留痕。收口需核实入口与节点作业开关、归档成功和遗留副作用，失败保留可重试的清单。

## 只读核对顺序

1. 先读取 `GET /api/v1/health` 核对当前工作区，再分别读取模板、实例、作业、历史和研发任务。当前本机编排接口返回 HTTP 404，不修改 `SUPERAGENT_ENABLED`；其他可用栏目仍可查看。模板与实例各自显示可用性，产物按题逐份核对。
2. 读取 `GET /api/v1/superagent/missions/:id` 的 `state`。节点进度、待办、事件和作业映射分别展示。完成计数可能包含跳过的节点。
3. 读取 `GET /api/v1/batch/jobs/:jobId`、`GET /api/v1/batch/runs?jobId=…` 和 `GET /api/v1/pack/topics/:topicId/files`。作业历史默认只覆盖最近 7 天，响应最多 100 条。缺少执行号时只显示候选记录，不代替本次交付认定。
