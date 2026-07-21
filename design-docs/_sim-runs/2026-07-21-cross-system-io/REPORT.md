# bh-dev-assist 跨系统 I/O 流转模拟报告

生成：2026-07-21T02:53:57.365Z
模拟题：_sim-cross-io-1784602437288
目录：C:\super-blend-heart\design-docs\bh-dev-assist\_sim-cross-io-1784602437288

## 流转轨迹

| 步骤 | Agent | stage | 门禁 | 结果 | 说明 |
|------|-------|-------|------|------|------|
| S0 入口 | bh-dev-assist | — | 未确认澄清前不改业务码 | OK | 薄壳只安顿+切角色 |
| S0 开题 | bh-dev-assist | align | init 成功 | OK | dir=C:\super-blend-heart\design-docs\bh-dev-assist\_sim-cross-io-1784602437288 |
| S0 ensure_role | bh-dev-assist→bh-plan | align | PLAN_STAGES → bh-plan | OK | 正确切到规划 |
| S1 澄清 | bh-worker-researcher | align|plan | 人确认前禁止 [x] | OK | 草稿已落盘，等人确认 |
| S1b 未确认门禁 | bh-plan | align | 人确认硬门 | OK | clarify.md「人确认」未勾选：须人在对话中点头后再勾，才能开工 |
| S1c 人确认 | 人 + bh-plan | plan | 仅人点头后勾选 | OK | 可派 analysis |
| S2 规格 | bh-worker-analysis | plan | N 系统 → N 分规格 | OK | 总分规格齐全 |
| S3 薄计划 | bh-plan | plan | N 系统 → N 分计划 + 可勾选待办 | OK | 计划齐全 |
| S3b 未批准开工 | bh_runtime_start_work | plan | 须 approved | OK | stage=plan，须先到 approved（人批准）再 /bh-start-work |
| S4 人批准 | 人 + bh-plan | approved | human_approve_plan | OK | 产物完整，可提醒 /bh-start-work |
| S5 开工 | bh-build ← /bh-start-work | execute | assertTopicArtifacts + plan 待办 | OK | 进入执行 |
| S6 执行 mall-admin | bh-worker-frontend | execute | 一工一系统；禁 task 树 | OK | capabilities backend/frontend I/O 对齐 |
| S6 执行 mallgoods | bh-worker-backend | execute | 一工一系统；禁 task 树 | OK | capabilities backend/frontend I/O 对齐 |
| S6 执行 mallstock | bh-worker-backend | execute | 一工一系统；禁 task 树 | OK | capabilities backend/frontend I/O 对齐 |
| S6b 网关/单测 | bh-worker-gateway + bh-worker-unittest | execute | gateway optional | OK | capabilities.gateway_test |
| S7 验收 | bh-worker-validation | verify | 对照规格；不写交付报告 | OK | capabilities.validate |
| S8 交付 | bh-build | deliver→done | deliver 由 build，无 report 工人 | OK | 收口完整 |
| S8b 终态角色 | bh_runtime_ensure_role | done | BUILD_STAGES 含 done → bh-build | OK | roleForStage(done)=bh-build |

## 逐步 I/O（摘要）

### S0 入口
- **入**：人需求（跨三仓） · packs active=bh-dev-assist
- **出**：bh-topic-init · bh_runtime_ensure_role → bh-plan

### S0 开题
- **入**：--workflow bh-dev-assist · --topic _sim-cross-io-1784602437288 · --system-ids mall-admin,mallgoods,mallstock
- **出**：task-topic.md · agent_status.json · clarify.md? · plan.md?

### S0 ensure_role
- **入**：agent_status.stage
- **出**：next_agent=bh-plan

### S1 澄清
- **入**：task-topic.md · base-index/地图 · AGENTS.md · capabilities.research
- **出**：clarify.md（人确认未勾）

### S1b 未确认门禁
- **入**：clarify.md
- **出**：禁止派 analysis

### S1c 人确认
- **入**：口头/文字「确认」
- **出**：clarify.md ## 人确认 [x] · stage=plan

### S2 规格
- **入**：clarify.md（已确认） · capabilities.design
- **出**：spec.md · specs/mall-admin.md · specs/mallgoods.md · specs/mallstock.md

### S3 薄计划
- **入**：spec.md · specs/ · capabilities
- **出**：plan.md（## 待办） · plans/mall-admin.md · plans/mallgoods.md · plans/mallstock.md

### S3b 未批准开工
- **入**：plan.md · artifacts
- **出**：拒绝

### S4 人批准
- **入**：plan.md · spec.md · 分规格/分计划
- **出**：stage=approved

### S5 开工
- **入**：approved · 完整产物
- **出**：stage=execute · next_agent=bh-build

### S6 执行 mall-admin
- **入**：spec.md · specs/mall-admin.md · plans/mall-admin.md · AGENTS.md · system_id=mall-admin
- **出**：repo_code（模拟跳过） · short_conclusion

### S6 执行 mallgoods
- **入**：spec.md · specs/mallgoods.md · plans/mallgoods.md · AGENTS.md · system_id=mallgoods
- **出**：repo_code（模拟跳过） · short_conclusion

### S6 执行 mallstock
- **入**：spec.md · specs/mallstock.md · plans/mallstock.md · AGENTS.md · system_id=mallstock
- **出**：repo_code（模拟跳过） · short_conclusion

### S6b 网关/单测
- **入**：spec.md · specs/<id> · system_id
- **出**：stub_or_tests · short_conclusion

### S7 验收
- **入**：spec.md · specs/ · plan ## 验收波
- **出**：validation-report.md · short_conclusion

### S8 交付
- **入**：validation 结论
- **出**：feedback.md · handoff.md · stage=done

### S8b 终态角色
- **入**：stage=done
- **出**：agent=bh-build

## 对照：merchant-crud 实盘审计

- stage: `align`
- systems: mall-admin, mallgoods, mallstock
- 缺根文件: 无
- 缺分规格: 无
- 缺分计划: 无
- assertTopicArtifacts: FAIL
  - clarify.md「人确认」未勾选：须人在对话中点头后再勾，才能开工
- plan 待办: 有
- ensureStartWork: 拒绝（预期若未批准/未确认）
```
产物不完整，拒绝开工：
- clarify.md「人确认」未勾选：须人在对话中点头后再勾，才能开工
涉及系统：mall-admin, mallgoods, mallstock
请回规划补齐：澄清确认 → 每系统 specs/ + plans/，再批准后开工。
```
- deliver 产物: feedback=false handoff=false validation=false

## 发现

- **[info]** M1: merchant-crud 仍在规划期：规格/分计划已齐，但澄清未勾选、stage 未到 approved——与门禁设计一致，不能开工。
- **[warn]** M2: merchant-crud 产物门禁未过：clarify.md「人确认」未勾选：须人在对话中点头后再勾，才能开工

## 结论

模拟步骤 18，失败 0；发现 2 条。
