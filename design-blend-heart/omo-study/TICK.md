# Loop tick 执行卡（给 agent 用）

当收到 `AGENT_LOOP_TICK_omo_study` 时，严格按下列步骤执行，然后结束本回合（勿再开新循环）。

1. 读 `design-blend-heart/omo-study/STATE.json`
2. 若 `status=="done"` → 停止（不要再 sleep）
3. 若当前时间 > `deadline` → 把未完成模块记入 STATE.remaining；写/更新 `FINAL-AGGREGATE.md`（基于已完成 modules + EXTRACTS）；`status=done`；停止
4. 取 `modules[currentIndex]`；若其 id 为 `aggregate` 或全部非 aggregate 已 done → 写 `modules/19-aggregate.md` + `FINAL-AGGREGATE.md` + 更新 LEARNING；`status=done`；停止
5. 否则：仅分析该模块（scope 见 `PLAN.md`），写 `modules/NN-*.md`（用 PLAN 模板）
6. 追加 `EXTRACTS.md`（至少 1–3 条可迁移点）
7. 更新 `LEARNING.md` 该行状态；`STATE`: 该模块 done，`currentIndex++`，`lastCompleted=id`
8. 简短向用户汇报：完成了哪个模块、还剩几个、是否接近 deadline

约束：单 tick 只做 **一个** 模块；控制读文件范围；中文输出笔记。
