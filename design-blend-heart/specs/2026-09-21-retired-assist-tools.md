# 清理退役 Assist 工具入口

## 复现与原因

当前 packs.yaml 仅登记 chat、superpowers、mattpocock。`create-runtime` 仍全局注册 `bh_runtime_ensure_role`、`bh_runtime_start_work` 和兼容别名 `bh_runtime_stop`，并直到执行前才检查 Assist Pack。ensure_role 的描述要求开题后调用，因此 Welcome 可误选它；真实会话记录显示非 Assist 门禁拒绝。

## 修复范围

- 从生产插件移除上述三个退役工具及对应阶段切换代码，不增加“忽略错误”的提示。
- 共用催办、压缩保全、邻近 AGENTS、工人防递归能力保留；生产运行时不再实例化旧 Assist 阶段管理器。
- 清理当前 Agent/工具说明中的退役调用提示。历史设计、旧题数据与迁移兼容解析不做批量删除。
- 更新原先要求旧工具常驻的测试；真实 SDK 工具注册表不得出现退役名称，完整开题后的消息记录不得误调这些工具。

## 全面清理

按用户追加要求删除 9 个专属文件：阶段管理器、开工 gate CLI、bh-plan / bh-build 两个主 Agent、slice1 阶段测试、跨系统 Assist 模拟、旧 start-to-cron 与两个旧多题模拟脚本。`sim-full-flow-pack-caps.mjs` 保留共用测试入口，移除其旧专属流程。通用测试改用当前 Pack；挂载冒烟改为显式传 Pack，不再强制恢复退役的全局交接状态。移除旧别名映射、配置页说明、样例和当前文档入口。

七个共用工人保留，汇报对象改为派发任务的主 Agent，产物遵循当前 Pack。现有 `bh-dev-runtime` 插件名保留，它承载压缩、催办和邻近 AGENTS 等共用功能。

仅下列名称引用有意保留：离线迁移移除名单、防回归负向断言、历史说明和历史报告。旧题契约、历史运行记录和用户配置均不改写。

## 验收

生产装配测试先失败再通过；共用运行时测试、doctor、构建重启；空闲托管实例用 SDK 查工具注册表并跑两种 Pack 的菜单新建与技能目录校验。

2026-09-21 实测：

- 退役入口扫描、生产三插件装配、共用运行时/压缩/催办、配置矩阵、挂载/LoadResult、Welcome 向导/策略/守卫、host boot、batch 装载/题契约、topic 契约、token 观测与离线迁移通过。
- doctor 47 项通过；前端构建通过；控制台已重启。
- 托管 OpenCode SDK 中 3 个退役工具、3 个退役主 Agent 均不存在，`bh_continuation_stop` 保留。Superpowers 新建会话 `ses_f3cfc814cffeSlxDFxBHfXjfJW` 和 Matt 新建会话 `ses_f3cfc53ddffeZ6w2z4g62TL46U` 完成完整菜单，两者消息均无退役工具调用和工具失败，目录符合当前显式配置。测试题已清理。
- 当前用户 common_skills 显式追加原生 OpenCode 技能目录；跨 Pack 同名技能可来自此公共目录。实机验收按完整配置目录比对，隔离单测使用独立夹具覆盖 own/cross/common/child/concurrent/handoff，未改用户挂载。
- 既有题续跑实测通过：Superpowers `ses_f3cfaf0c6ffelkOGKaqVh71241`、Matt `ses_f3cfabf9effevlLe8jPIeeET6W`；两会话菜单恢复、技能目录与无退役调用检查均通过，未修改原题产物。batch runner 回归也通过。
- 非本次清理导致的既有失败：`test-bh-update-topic-progress.mjs` 触发评测 2 项失败，使用 HEAD 原始测试复跑同样失败；`test-blend-heart/run.mjs` 的 3 个业务用例缺少模拟业务仓及旧位置 project_map。未将它们计为通过。

## 删除复核与纠正

用户要求复核误删后，逐项对照 HEAD 原文件、生产调用关系及替代测试。未发现生产共用能力误删，七个 worker 的识别名单与防递归条件等值保留；三个当前 Pack、题契约和续跑模块不依赖被删主 Agent 或阶段管理器。

发现一处测试删除范围过大：`sim-full-flow-pack-caps.mjs` 包含共用 runtime hooks 集成场景，不能整份当作专属脚本。已恢复为隔离临时夹具，保留能力 on/off、邻近 AGENTS 去重/清理、压缩 noReply/冷却/恢复、busy→idle 催办、stop/真人重置/自动消息不重置、次数上限及会话清理。三组集成测试通过；不会改真实用户配置或会话。既有七组相关回归再次通过。此次纠正仅测试和说明变更，无需再次重建或重启服务。
