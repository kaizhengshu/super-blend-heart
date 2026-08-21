# 定时任务设计审查报告

> 日期：2026-08-13  
> 范围：scheduler + runner + jobs/runs/templates lib + console-api + bh-web

## 结论

**底层跑批引擎：PASS**（test-p1 ~ p3 e2e 全绿）  
**控制台 API：PASS**（test-p5、p6 全绿）  
**bh-web 对齐 Demo：PASS**（19 路由、build 成功）

## 三方对照摘要

| 域 | Spec/Demo | 实现 | 状态 |
|----|-----------|------|------|
| Job 全字段 | Demo job edit | jobs-lib + BatchJobEdit | PASS |
| 1题1续跑 | Demo enroll 422 | checkTopicEnrollment | PASS |
| 模板 schedule/session | Demo 定稿 | templates-lib 已扩展 | PASS |
| runs topicId 筛选 | Demo 本题历史 | listRuns + API | PASS |
| 设置模块 | Demo IA | /config/* + 7 页 | PASS |
| Code Review prompt | Demo | platform-templates.yaml | PASS |

## 修复项（本次）

- R1 模板 forbidden → 允许 schedule/session/skillPaths
- R2 listRuns topicId 筛选
- R7 enroll API + bh-web 详情顶栏
- bh-web API 接线错误（getTopic/patchTopicProgress）
- modules API 对齐新 IA（config/help）

## 遗留 P2（非阻塞）

- R3 scheduler 独立进程 — 帮助页/README 已说明
- R6 cron UI 校验 — 可后续加前端 validator
- R9 run 删除 — Spec 未要求 UI 删除

## 验收命令

```bash
cd blend-heart
node verification/scripts/test-p1-batch-e2e.mjs
node verification/scripts/test-p2-batch-e2e.mjs
node verification/scripts/test-p3-batch-e2e.mjs
node verification/scripts/test-p5-console-e2e.mjs
node verification/scripts/test-p6-console-api.mjs
node verification/scripts/test-p6-full-workflow.mjs
cd bh-web && npm run build && cd ..
node verification/scripts/test-p6-web-e2e.mjs
cd bh-web && npm run build
```
