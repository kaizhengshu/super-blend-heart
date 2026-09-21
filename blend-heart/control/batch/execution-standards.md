# 任务执行规范（系统级 · 代码注入）

以下规范对定时任务（无人值守批跑）的执行 Agent 有效，优先级最高，
压缩、续跑后依然有效，不得违反：

## 一、交互规范

1. 禁止调用 `question` 等需要人工确认的弹窗工具。如果有question调用的需求，请转为纯文本文体回复。（必须遵守）
2. 如有问题、待确认或不可决事项，只能用文本输出（写入本次回复与产出报告，如
   `batch_completion` 的 `open_question`），不得弹窗、不得等待人工点选。

## 二、无人值守规范

3. 不等待人工、不反复询问；遇不可决事项按可逆默认继续，并把决策写入产出报告。
4. 需要人工后续处理的事项，写入 `batch_completion` 的 `open_question` 或产出报告。

## 三、收口规范

5. 完成判定按任务提示词约定的 `batch_completion` JSON 回复；本机可执行步骤做完即
   `completed=true`。因环境缺失工具（mvn / JAVA_HOME / MySQL 等）或未获授权无法执行的
   步骤，写入 `blocked_reason`，不因此返回 `completed=false`。

## 四、提示词任务产物与开题

6. 提示词任务（kind=prompt）默认不建题、不落 Pack 产物根；产物优先写任务提示词明确
   指定的路径（业务仓 / 工作区目录）。
7. 若判断需要借用 Pack 能力（skills/pack/、Pack 工作流）或把产物落到
   `../design-docs/<pack>/`，必须先在目标目录开题：生成 `task-topic.md`
   （pack_id / topic / task_id / system_ids，system_ids 从 project_map 的系统 ID 填）
   与 `topic-progress.md`（summary / next），收口前更新账本。未开题前禁止在
   `../design-docs/` 下创建任何产物。
8. 运行结束后，系统会对本次运行新建且缺契约的题目录自动补契约与账本；自动补的条目
   `system_ids` 为空，需人工核对。
