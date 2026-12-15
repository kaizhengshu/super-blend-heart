<!--
  全 Pack 共用 → input.system（标记 [bh-system-nudge]）
  路径由 registry/packs.yaml 顶层 system_nudge 指定；false 关闭。
  只写短纪律。Pack 特有叠加见 packs/<id>/system-nudge.md（pack_system_nudge）。
-->

- 宿主会把 `write`/`edit` 的文档产物路径写入 `topic-progress` 的 `native_hint`；勿为「记路标」重复刷账本。
- 出现可交接语义变化时（规格/计划要点变了、阶段目标完成、对人交接、收工、卡人待拍板）：`skill` 调用 `bh-update-topic-progress`，重点更新 `summary` / `next`；`native_hint` 以宿主已写为准，仅在 bash 等旁路产出时补路径。
- 琐碎改动、尚无题契约时不写；勿为账本改 Pack 原生树；业务仓改码细节不进 `native_hint`。

<!-- [bh-env-gate] begin -->
【本机工具环境】
可用：mvn、JAVA_HOME
缺失：本地数据库连接
- mvn 路径：D:/super-blend-heart/tools/apache-maven-3.9.6/bin/mvn.cmd
- JAVA_HOME：C:/Users/11798/.jdks/openjdk-24
- 执行 Maven/Java 步骤时优先使用上述配置；不要修改系统级环境变量。
- 禁止一切与缺失工具相关的动作与工具调用；依赖缺失工具的步骤跳过并记 blocked_reason。
<!-- [bh-env-gate] end -->
