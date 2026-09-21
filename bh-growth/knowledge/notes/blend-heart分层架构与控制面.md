# blend-heart 分层架构与控制面

- 收录：2026-09-04（W36）
- 标签：#blend-heart #架构 #控制面 #evergreen
- 相关来源：[[knowledge/sources/project-super-blend-heart]]
- 相关提案：[[base-proposals/P-03-治理控制面能力清单]]

## 核心结论

blend-heart 的核心不是“多几个 Agent”，而是把 Agent 工作拆成可治理的层：L1 控制面负责 Pack 装载、续跑、压缩保全和批跑；L2 registry / Pack 负责登记与工作方式；L3 standards / docs 负责规范与发现；L4 OpenCode 插件负责宿主接入；观测面负责控制台和融融；L5 题目录负责任务契约与进度。

控制面 SSOT 的价值在于：配置、登记、运行时解析和产物身份各有唯一真源，避免业务路径、Agent 选择或历史兼容逻辑散落在插件中。Pack 以 `resolveLoadResult()` 统一装载，题目以 `task-topic.md` 和 `topic-progress.md` 维持跨会话身份。

平台能力应先有登记和边界，再有运行时实现；用户可见的任务身份必须能从入口一路追踪到产物、运行记录和观测页面。

## 对 blend-heart 的启示

现有底座已具备较完整的 Pack / topic / runtime 分层；下一步重点不是继续加入口，而是把确认点、审计契约、组织记忆和跨层观测做成稳定协议。

## 待办 / 疑问

- 哪些 registry 字段应成为跨 Pack 的最小公共协议？
- 组织级记忆应挂在 session、topic 还是 project 层？
- 如何让历史 spec 的退役标记被工具自动检查？

## blend-heart 适配评估

- 结论：建议加入
- 适配位置：治理 / 协议 / 运行时
- 价值与代价：为新增能力提供分层和 SSOT 判断，减少插件硬编码；代价是需要维护登记表、契约和兼容矩阵。
- 下一步：并入 P-03 能力矩阵，优先形成最小审计契约。

延伸：[[knowledge/notes/从可观测到可恢复的Agent控制面]] 将分层进一步落到观测、进展判定、恢复与生命周期状态。
