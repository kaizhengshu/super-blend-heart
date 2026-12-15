# 控制台 Pack 定时任务与 OpenCode 开题一致性实测

- 日期：2026-09-03
- 控制台：`http://127.0.0.1:8787`
- OpenCode：1.18.19（托管实例）
- 结论：核心链路通过；Pack 任务可空系统自动开题、同题续跑、绑定 Session 复用，任务级 Pack 与 Skills 隔离成立。

## 实测路径

1. 从控制台“定时任务 → 我的任务 → 新建定时任务”创建 `bh-dev-assist` Pack 任务，不填研发Id、不选业务系统。
2. 保存后自动生成并绑定题目 `E2E空系统-assist-793474-t20260903-45f5`。
3. 首轮立即执行成功；随后开启“续跑”和“绑定 Session”，再执行两轮。
4. 从控制台创建 `superpowers` Pack 任务，同样不选业务系统并自动开题。
5. 在 `bh-dev-assist` 运行期间触发 `superpowers`，运行被标记为 `skipped_pack_busy`；前者结束后重试并成功。

## 关键证据

### 空系统与自动开题

- `task-topic.md` 包含 `task_id`、`pack_id: bh-dev-assist`、`locked: true`，不含 `system_ids`。
- 控制台任务自动回写同一 `topicId`；执行提示词只允许操作该题的 `task-topic.md` 与 `topic-progress.md`。
- 三轮 Run 均指向同一 topicId，没有生成额外题目。

### 续跑与 Session

- 第二轮切换为绑定 Session 后创建并回写 `ses_f980ee56dffeZ4ni2Vgx6qZMF6`。
- 第三轮继续使用同一 Session ID，消息数从已有会话历史继续增长；同一 topicId 保持不变。

### Pack 与 Skill 隔离

- `bh-dev-assist`：入口 `bh-dev-assist`；加载 `bh-skill-global-ping`、`bh-update-topic-progress`、`rebuild-restart-bh-console`、`test-skill`；无 Pack 专属目录串入。
- `superpowers`：入口 `bh-superpowers`；加载 `skills/pack/superpowers` 下 14 个专属技能，另加 global/hourly/local 槽位；`dropped`、`missing_paths` 和装载错误均为空。
- 全局 `active_pack=mattpocock` 时，两类任务仍分别按 `source=batch-override` 装载任务 Pack，证明全局 UI 状态不会污染批次运行环境。
- 不同 Pack 同时切换会被 Pack 占用保护拦截，未发生半切换或混装。

## 自动化回归

以下脚本全部通过：

- `test-batch-topic-lib.mjs`
- `test-batch-load-result.mjs`
- `test-pack-mount-absolute-paths.mjs`
- `test-welcome-wizard.mjs`
- `test-welcome-flow-policy.mjs`
- `test-batch-jobs-lib.mjs`

覆盖点包括：空系统自动开题、Pack 契约同步、向导“暂不确定”、技能路径装载、workflow 持久化与同题绑定。

## 结论与已知问题

功能结论为通过：控制台 Pack 任务与 OpenCode 开题采用相同题目契约，空系统不影响批跑，续跑和绑定 Session 均可用，技能按任务 Pack 隔离。

存在两个不阻断运行的展示问题：

1. 续跑详情仍把提示词日志标题写成“首次调度提示词”。
2. `skipped_pack_busy` 时顶部错误建议与真实原因不一致。

建议后续单独修正文案，不影响本次 v0.9.45 发布。
