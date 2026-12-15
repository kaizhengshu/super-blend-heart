# V · 模块边界：超级 Agent 是 BH 内部的「相对独立模块」

> 2026-11-24 · 按「代码模块相对独立、不是新项目、复用 BH 登录、别影响老用户」修正
> 结论：**同一个 BH 仓库、同一个构建/部署/登录；用目录、适配层、特性开关把影响面关住。**

---

## 1. 先纠正

不是新仓库、不是新服务、不是新登录。

是 BH 内部一个**相对独立的代码模块**：

- 同一份代码库、同一个构建、同一个控制台；
- 只新增目录、路由、导航入口、tick 注册；
- 老功能默认完全不受影响；
- 出问题可以一键关掉。

---

## 2. 目录边界

```text
blend-heart/
  superagent/                     # 新模块（相对独立）
    lib/
      coordinator.js              # Mission 状态机 / tick
      templates.js                # 模板加载 + 校验 + 预览
      state.js                    # context / events / checkpoint
      adapter.js                  # BhPort：只通过它碰 BH
      index.js                    # 对外导出
    templates/
      missions/
        pay-migration.yaml
        incident.yaml
        whitepaper.yaml
    README.md

  .opencode/lib/...               # 老模块：不改，不被 superagent 反向依赖
  control/
    superagent/                   # 运行时状态（gitignore）
      missions/<id>/...
    batch/                        # 老 job/run：不动

  bh-web/src/views/
    SuperAgentView.vue            # 新路由页面
  bh-web/src/router.js            # 只加一条路由（feature flag 控制）
```

**只新增，不改老文件的内容**；老文件最多加一行路由/导航注册，且受开关控制。

---

## 3. 依赖方向

```text
console-api / bh-web
      │  （只有这两个入口认识 superagent）
      ▼
superagent/lib  ──►  BhPort（adapter）
                         │
                         ▼
              BH 老模块（jobs / topics / runs）

老模块 ✗ 不 import superagent
```

- `superagent` 可以调用 BH 老能力；
- 老模块不反向依赖 superagent；
- 所有对 BH 的读写都走 `BhPort`，不直接碰 `jobs.yaml` / 题目录。

### BhPort 最小接口

```text
listTopics()
getTopic(taskId)
listJobs()
createJob(payload)        // 复用现有 POST /batch/jobs 的 service
runJob(jobId)
listRuns({jobId, topicId})
getRun(runId)
getProgress(taskId)
```

---

## 4. 模板：单独目录，git 管理，复用 BH 登录

- 位置：`blend-heart/superagent/templates/missions/*.yaml`；
- **不进** `control/batch/templates.yaml`；
- 项目负责人通过 git 合并；应用内不做审批；
- 每个模板带 `schemaVersion`，跟模块代码同一版本，不单独发包；
- 运行时只读当前 checkout；预览和运行使用同一 commit。

---

## 5. 数据：只写自己的目录

```text
control/superagent/
  missions/<missionId>/
    context.json
    events.jsonl
    checkpoints/latest.json
    nodes/<nodeId>.json
    links.json          # missionId ↔ jobId/topicId/runId
```

- 不新增 BH job/run 字段；
- 不改 `jobs.yaml`、`templates.yaml`、题目录；
- 删掉 `control/superagent/` = 回到旧 BH，零残留。

---

## 6. 影响面控制

| 风险 | 控制 |
|---|---|
| 老用户看到新导航 | 特性开关默认关；关时导航/路由/tick 都不注册 |
| 新模块异常拖垮 console-api | 路由 handler / tick 外层 try-catch；错误只记日志 |
| 改坏老调度 | 不 import 老模块；只通过 BhPort 调用 service |
| 改坏老数据 | 只写 `control/superagent/`；不碰 old files |
| 升级/回滚 | 关开关即可；代码删除不影响老功能 |
| 测试回归 | 老测试全跑；新增模块独立测试 |

**建议默认 `SUPERAGENT_ENABLED=0`**，灰度验证后再打开。

---

## 7. 预览与创建

```text
模板库 → 预览（零副作用）
  → 确认应用
    → 写 Mission 记录
    → 通过 BhPort.createJob 逐节点创建普通 job
    → 写 links.json
```

- 预览阶段不建 job、不建题、不写 Mission；
- 创建失败：回滚已创建节点（复用 BH 的 upsert 回滚）；
- 重复确认：幂等 `requestId`。

---

## 8. 登录与权限

- **复用 BH 控制台登录/会话**，不做第二套账号；
- 权限沿用 BH 的角色与策略；
- 模板合并权限在 git，不在应用内；
- Mission 的授权仍生成 Mandate（发起人、范围、策略版本）。

---

## 9. 测试

- 模块单测：模板解析、预览、状态机、tick 幂等、失败分类；
- 适配层测试：BhPort 调用参数、错误映射；
- BH 回归：老路由、老调度、老 job、老模板全部跑；
- 开关测试：`SUPERAGENT_ENABLED=0` 时，导航/路由/tick 都不存在；
- 故障注入：superagent 抛错，console-api 仍正常。

---

## 10. 一句话

> **同一个 BH，长出一个新模块；用目录隔开、用 BhPort 隔离、用开关兜底。**
> 老用户不打开开关，就完全感知不到它。
