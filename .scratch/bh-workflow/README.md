# BH 工作流 · 本地工单

[正式规格](../../design-blend-heart/specs/2026-12-16-BH工作流编排-开发规格.md) · [依赖图及验收点](../../design-blend-heart/plans/2026-12-16-BH工作流编排-实施清单.md)

22 项已实施。已在外网隔离控制台完成主线实现与工作流专项验收。旧夹具异常、内网合并前提和未验证边界见[验收与交接](../../design-blend-heart/specs/2026-12-16-BH工作流编排-验收与交接.md)。

| 任务 | 前置项 | 规格故事 |
| --- | --- | --- |
| [01 准确选用公司模板](issues/01-template.md) | 无 | 01、03 |
| [02 从页面或技能发起同一流程](issues/02-launch.md) | 01 | 02、03、04、41 |
| [03 核验本次执行结果](issues/03-receipt.md) | 02 | 04、05、06、34 |
| [04 失败重试与重启恢复](issues/04-recovery.md) | 03 | 07、08、34 |
| [05 带需求文件和执行要求发起](issues/05-inputs.md) | 02 | 09、10 |
| [06 本机确认与待办](issues/06-human.md) | 03 | 11、12 |
| [07 按时启动与单次提前](issues/07-window.md) | 03 | 13、14、15、16 |
| [08 三路并行与冲突处理](issues/08-parallel.md) | 04 | 17、18、19 |
| [09 流程级立即执行](issues/09-advance.md) | 07、08 | 20 |
| [10 自主执行遇到业务歧义](issues/10-autonomy.md) | 06、08 | 21 |
| [11 限次修复和复验](issues/11-loop.md) | 04 | 22 |
| [12 AI 复核与授权代批](issues/12-review.md) | 06 | 23、24 |
| [13 一次开题跑完 Matt 三阶段](issues/13-pack.md) | 04、06 | 25、26 |
| [14 节点会话与损坏恢复](issues/14-session.md) | 04 | 27、28 |
| [15 按流程阅读交付物](issues/15-outputs.md) | 03 | 29、30、34 |
| [16 需求变更、重审与结果沿用](issues/16-changes.md) | 06、08、15 | 31、32、33 |
| [17 跑通标准十节点示例](issues/17-standard.md) | 05、09、10、11、13、16 | 08、11、13、17、19、20、21、22、25、26、31、32、33、35 |
| [18 创建和编辑个人模板](issues/18-author.md) | 02 | 03、36 |
| [19 在个人模板配置高级节点](issues/19-author-controls.md) | 07、08、11、12、13、18 | 10、22、23、24、26、37、38 |
| [20 让流程助手起草与修改](issues/20-ai-edit.md) | 18 | 02、36、39 |
| [21 验证并发布公共节点](issues/21-publish.md) | 03、18 | 40、41、42 |
| [22 真实模型试跑与交付验收](issues/22-release.md) | 14、17、19、20、21 | 02、06、12、22、24、27、29、33、35、38、39、40、41、42、43 |

## 从用户故事查工单

| 编号 | 目标 | 对应任务 |
| --- | --- | --- |
| 01 | 在 BH 看见公司与个人模板的来源、版本和可用性 | [01](issues/01-template.md) |
| 02 | 从页面或一个工作流技能提交同一份需求并预览计划 | [02](issues/02-launch.md)、[20](issues/20-ai-edit.md)、[22](issues/22-release.md) |
| 03 | 只填需求和开放参数就能运行，改动定义时保留个人副本 | [01](issues/01-template.md)、[02](issues/02-launch.md)、[18](issues/18-author.md) |
| 04 | 运行记录显示当前步骤和需要自己处理的事 | [02](issues/02-launch.md)、[03](issues/03-receipt.md) |
| 05 | 知道每个节点执行前缺哪个环境或依赖 | [03](issues/03-receipt.md) |
| 06 | 核对实际跑次、产物版本和通过依据 | [03](issues/03-receipt.md)、[22](issues/22-release.md) |
| 07 | 失败时只重试目标节点并能附上返工意见 | [04](issues/04-recovery.md) |
| 08 | 在重启、断线和重复触发后找回现场 | [04](issues/04-recovery.md)、[17](issues/17-standard.md) |
| 09 | 输入长需求或导入多个文件和目录，区分主需求、执行要求与参考资料 | [05](issues/05-inputs.md) |
| 10 | 节点引用预设指令及资料并在发起时核对版本 | [05](issues/05-inputs.md)、[19](issues/19-author-controls.md) |
| 11 | 在本机记录会议结论、核对清单并可附纪要 | [06](issues/06-human.md)、[17](issues/17-standard.md) |
| 12 | 在 BH 本地消息和网页提醒中直接打开当次待办 | [06](issues/06-human.md)、[22](issues/22-release.md) |
| 13 | 给节点设定跨午夜的启动窗口 | [07](issues/07-window.md)、[17](issues/17-standard.md) |
| 14 | 在 BH 定时任务里区分独立任务与各流程，改时后两处看到相同状态 | [07](issues/07-window.md) |
| 15 | 错过整个窗口时收到提醒并等下一窗口 | [07](issues/07-window.md) |
| 16 | 点击节点立即提前一次 | [07](issues/07-window.md) |
| 17 | 默认看完整画布，点节点才出现右侧详情 | [08](issues/08-parallel.md)、[17](issues/17-standard.md) |
| 18 | 代码节点展示所属系统、分支和提交依据 | [08](issues/08-parallel.md) |
| 19 | 并行结果不一致时看到双方依据，只纠正冲突分支 | [08](issues/08-parallel.md)、[17](issues/17-standard.md) |
| 20 | 流程级立即执行显示数量 | [09](issues/09-advance.md)、[17](issues/17-standard.md) |
| 21 | 自主执行先查已有约定，业务问题无解时只停相关分支 | [10](issues/10-autonomy.md)、[17](issues/17-standard.md) |
| 22 | 缺陷进入限次修复和复验，超限后决定是否追加 | [11](issues/11-loop.md)、[17](issues/17-standard.md)、[19](issues/19-author-controls.md)、[22](issues/22-release.md) |
| 23 | 分别配置模型自检、另一位 AI 复核和人工关口 | [12](issues/12-review.md)、[19](issues/19-author-controls.md) |
| 24 | 作者授权的环节默认 AI 代批且可改人工 | [12](issues/12-review.md)、[19](issues/19-author-controls.md)、[22](issues/22-release.md) |
| 25 | 从流程看到关联的研发题和实际进度，同时继续使用普通研发任务 | [13](issues/13-pack.md)、[17](issues/17-standard.md) |
| 26 |  Matt 用同一题和会话完成设计、实现及单测，必要时暂停确认设计 | [13](issues/13-pack.md)、[17](issues/17-standard.md)、[19](issues/19-author-controls.md) |
| 27 | 在 BH 流式阅读节点会话、发消息并核对送达状态 | [14](issues/14-session.md)、[22](issues/22-release.md) |
| 28 | 必要时用 Git Bash 打开同一个会话或恢复坏会话 | [14](issues/14-session.md) |
| 29 | 在流程产物里阅读正文、验收与来源并定位回节点 | [15](issues/15-outputs.md)、[22](issues/22-release.md) |
| 30 | 在产物中心跨实例筛选并区分有效、待核实和历史结果 | [15](issues/15-outputs.md) |
| 31 | 发现方向偏离后暂停后续派工、预览影响并选择局部重做或新建需求版本 | [16](issues/16-changes.md)、[17](issues/17-standard.md) |
| 32 | 分别决定是否重审、哪些节点重跑 | [16](issues/16-changes.md)、[17](issues/17-standard.md) |
| 33 | 查看旧报告依据后人工确认沿用或安排补跑 | [16](issues/16-changes.md)、[17](issues/17-standard.md)、[22](issues/22-release.md) |
| 34 | 按时间回看批准、版本、运行和交付记录 | [03](issues/03-receipt.md)、[04](issues/04-recovery.md)、[15](issues/15-outputs.md) |
| 35 | 用一条十节点标准流程从需求分析走到归档 | [17](issues/17-standard.md)、[22](issues/22-release.md) |
| 36 | 从空白、现有副本或 AI 草稿创建个人模板 | [18](issues/18-author.md)、[20](issues/20-ai-edit.md) |
| 37 | 针对人工、模型、脚本和 Pack 使用不同表单 | [19](issues/19-author-controls.md) |
| 38 | 配置顺序、并行汇合和限次修复并提前校验 | [19](issues/19-author-controls.md)、[22](issues/22-release.md) |
| 39 | 用自然语言生成或修改流程，先看差异和隔离试跑再应用 | [20](issues/20-ai-edit.md)、[22](issues/22-release.md) |
| 40 | 用样例验证候选版并查看受影响模板 | [21](issues/21-publish.md)、[22](issues/22-release.md) |
| 41 | 审批等待、重试和恢复沿用发起版本，新实例用已发布新版 | [02](issues/02-launch.md)、[21](issues/21-publish.md)、[22](issues/22-release.md) |
| 42 | 独立定时任务与工作流共享兼容的任务定义，同时分别管理触发计划 | [21](issues/21-publish.md)、[22](issues/22-release.md) |
| 43 | 核对真实模型试跑、普通功能回归和模块关闭后的行为 | [22](issues/22-release.md) |
