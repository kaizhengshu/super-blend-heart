# CONTEXT — super-blend-heart 术语表

> 本文件只记录领域词汇，不含实现细节。来源：2026-08-27 跑批八问题规划（grill-with-docs）。

## 定时任务（Job）

控制台里一条「做什么 + 何时执行」的配置；不含研发题。定时任务由调度器按 cron 触发，或由控制台手动触发。

## 跑次（Run）

某次触发的执行记录。状态含 running / needs_user / question_blocked / success / error 等；一条 Job 可对应多次 Run。

## 融融监看（Supervisor）

任务级开关；开启后由融融自动代答 question、验收完成度。关闭时任务处于无人值守状态，不允许调用会阻塞等待人工的工具。

## 技能通道（Skill Channel）

Skill 经插件注入 opencode 会话的加载链路（`skillPaths → runtime-load.json → 插件 config 钩子 → skills.paths`）。

## 断链重连

opencode 连接中断后的探测、接管/重启托管实例、会话恢复或按重试策略重跑。托管 opencode 由控制台以 blend-heart 为配置根启动，与用户 IDE 实例隔离。

## 托管 OpenCode（Managed OpenCode）

控制台负责拉起/自愈的 opencode serve 实例，动态端口，状态写入 `control/batch/opencode-link.json`。
