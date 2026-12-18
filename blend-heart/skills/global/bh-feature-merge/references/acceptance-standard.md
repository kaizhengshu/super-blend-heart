# 合并验收标准（Impact & Test Standard）

公司 BH 已有大量在使用：合并的验收只认实际结果，不认“看过了、应该没问题”。本文件用于 plan 之后、apply 之后必须完成的检查。

## 1. 原则

- 先记录合并前的健康度，再比较合并后的结果；公司原本就失败的项不算本次回归，本次新增的失败必须处理。
- 测试选择由**影响面**决定，不只看外网带来的测试。
- 每个改动文件都要有归属；每个删除/接口移除都要有用户确认记录；每个冲突要有结论。
- 没法执行的验证要明确列出原因；没有证据不写“通过”。
- 不要为了让测试过而改测试断言、跳过测试、删除失败用例或引入内网不能安装的依赖。
- **机械合并只是初稿**：`semanticReview`（两边都改过 / 冲突 / 删除项）必须由模型结合 `changes.diff`、`company.diff` 和公司特有代码做语义合并或复核，不能直接拿文本合并结果当最终结果。
- **先整理提案，再让用户确认**：没有用户确认的合并提案，不 apply。

## 1.1 合并提案与用户确认（apply 前必须）

1. 在计划目录写 `merge-proposal.md`（模板见 `templates/merge-proposal.example.md`）：范围/基线、按功能分组的差异、模型语义合并逐项说明、需用户决策项、公司差异保护、影响评估、测试计划。
2. 给用户的是整理后的结论和关键差异，不是只贴原始 diff / 文件路径；逐项请用户确认或调整。
3. 需要用户决定的至少包括：删除文件、导出/路由/接口移除、冲突、敏感文件、依赖变化、工具未标记的高风险、以及“暂缓、以后还要合”的功能。
4. 用户确认后 `apply` 才加 `--accept-plan`（有实际动作时引擎要求 `merge-proposal.md` 非空）；确认前不得加 `--accept-plan`，也不得自行加 `--accept-*`。
5. 用户只确认部分功能时，用 `--include` 收缩计划范围后重新 plan；不要把暂缓功能留在计划里再从 `final/` 删掉（finalize 会按计划范围推进基线，未确认的外网改动会被误记为已同步）。删除/接口移除必须有单独明确的同意，“整体确认”不等于允许删除。

## 2. 合并前基线（apply 前必须做）

在 `plan` 生成后、`apply` 前执行，并把结果保存（建议放计划目录或其上级，不要放回公司仓库）：

```bat
cd <公司blend-heart根>
node tools/bh-doctor/index.mjs
```

至少记录：

- `bh-doctor` 合并前 FAIL/WARN 列表；
- 受影响区域现有测试的合并前结果（命令 + 通过/失败 + 失败项）。

公司若有自己的整库回归/冒烟命令，以公司版本为准，先跑其中与改动相关的部分。

## 3. 影响面清单（逐文件）

对 `plan.json` 里每个 `action` 为 `staged`/`conflict`/`delete-pending` 的文件，以及 `semanticReview` 列出的每个文件，至少回答：

1. 外网改了什么、为什么（来自外网提交/设计文档/功能说明；没有的写“未知”）。
2. 公司侧谁依赖它：被改动的导出、函数、路由、配置键、注册表条目、技能/Pack、运行时钩子；公司独有代码是否引用旧接口/旧行为。
3. 删除/重命名/契约变化：调用方、数据或配置迁移、权限变化、用户可见行为。
4. 环境适配：Windows、company 无 PowerShell、无外网、Node/依赖版本、路径大小写、换行/BOM。
5. 需要增加的测试或手工验收。
6. 语义合并结论：外网意图、公司现状（`company.diff`）、如何在 `final/` 中合并、保留了哪些公司逻辑/优化、为什么不会丢公司内容。

查找使用 `grep`/文件阅读；不要只依赖工具标出的 `removals`（工具只覆盖 JS 导出、`/api/` 与路由 `path`）。

## 4. 合并后必跑门禁

在 `apply` 成功后执行；任何新增失败都要处理：

1. 语法：每个被改/新增的 `.js`、`.mjs` 跑 `node --check <文件>`。
2. 健康度：`node tools/bh-doctor/index.mjs`；对比合并前，**无新增 FAIL**。WARN 不应变差；新增 WARN 必须解释原因。
3. 相关既有测试：`node verification/scripts/<test>.mjs`（见下表挑选；公司脚本名不同以实际为准）。
4. 外网带来的验收脚本：随本次改动合并进来的 `verification/scripts/test-*.mjs` 必须跑。
5. 前端：改了 `bh-web/` 的，按公司方式重建前端（如 `bh-build-web.bat` 或 `bh-web` 下的 `npm run build`），核对关键页面与导航；构建失败不能当作通过。
6. 运行时：改了控制台 API / 调度器 / 跑批 runner / 守护进程的，按公司方式重启后检查健康接口；确认没有启动失败。
7. 配置/注册表/技能/Pack：确认 `registry/`、`packs/`、`skills/` 的变更能被加载；跑对应解析/挂载测试或 `bh-doctor` 中的相关检查。
8. `bh-web` 之外的构建产物、`node_modules`、运行态文件不得被本流程改动。

## 5. 按改动区域的测试选择

以公司机实际存在的脚本为准；下表示意“至少要覆盖的同面”，名字来自本仓库的可移交测试集。

| 改动区域 | 优先测试 / 检查 |
|----------|-----------------|
| `.opencode/lib` 会话、加载、技能挂载、路由、欢迎流程 | `test-session-skill-isolation.mjs`、`test-resolve-load-result.mjs`、`test-resolve-mount.mjs`、`test-local-skills.mjs`、`test-disabled-packs.mjs`、`test-skill-mount-config.mjs`、`test-welcome-*.mjs`、`test-bh-load-result-lib.mjs`（若存在） |
| `.opencode/lib` 跑批、任务、调度、runner | `test-batch-jobs-lib.mjs`、`test-batch-load-result.mjs`、`test-batch-runner-fixes.mjs`、`test-batch-runs-filters.mjs`、`test-batch-topic-lib.mjs`、`test-batch-success-notification.mjs`、`test-batch-notification-runner.mjs`、`test-scheduler-auto-open-link.mjs`、`test-runner-stalled-inflight.mjs` |
| 模板 / 任务治理 / 工作类型 | `test-template-governance.mjs`、`test-template-governance-api.mjs`、`test-template-jobs-upgrade.mjs`、`test-template-grouping.mjs`、`test-base-update-template-merge.mjs`、`test-work-types.mjs`、`test-work-type-maintenance.mjs` |
| `tools/bh-console-api`、`bh-web` | `test-p6-console-api.mjs`、`test-p6-web-e2e.mjs`、`test-p4-console-e2e.mjs`、`test-p5-console-e2e.mjs`、`test-control-center.mjs`、`test-control-center-http.mjs`、`test-notification-api.mjs`、`test-requirements-api.mjs`；重建前端 + 页面核对 |
| `tools/bh-base-update` | `test-bh-base-update.mjs`、`test-base-update-template-merge.mjs`、`test-template-jobs-upgrade.mjs` |
| `tools/bh-doctor` | 自身 + 受影响模块测试；对比合并前结果 |
| `tools/bh-token-meter` | `test-token-meter-e2e.mjs`、`test-token-observation-sidecar.mjs` |
| `tools/bh-bmad`、Pack、知识库、topic 契约 | `test-mattpocock-pack.mjs`、`test-pack-system.mjs`、`test-registry-index.mjs`、`test-doc-index-merge.mjs`、`test-topic-contract.mjs`、`test-topic-output.mjs`、`test-topic-files.mjs`、`test-topic-files-api.mjs`、`test-pack-menu-vs-continue.mjs` |
| `skills/`、`registry/` | 对应加载/挂载测试；`node tools/bh-doctor/index.mjs`；确认公司侧引用的技能仍然可加载 |
| `vendor/` | 上游只读镜像变更要单独确认；跑受影响 Pack/技能测试 |
| `superagent/`、控制面流程 | 若公司有相关测试/场景脚本，按实际运行；否则至少完成手工场景核对并写入报告 |

补充：

- `test-*.mjs` 之外，仓库还可能有 `verification/scripts/run-l0.mjs`、`test-blend-heart/run.mjs` 或公司自有的全量/分层验收；有就优先跑与改动相关的层。
- 测试运行依赖公司本地 Node/依赖；不要在此时从外网安装依赖。缺失依赖属于合并前置风险，应在 plan 阶段确认。

## 6. 必须停下/回滚的情形

- 出现新的 `bh-doctor` FAIL，或相关测试新增失败，且不能立即定位/修复；
- 依赖在公司机缺失且无法随拷贝提供；
- 冲突解决可能带入未确认的删除或覆盖公司独有能力；
- 用户未确认的删除/接口移除被混进 final，或 apply 提示公司文件在计划后被改动；
- 前端重建失败、运行时无法启动；
- 关键影响面无法评估（无设计说明、无测试、无法理解公司侧依赖）。

处置：`rollback --plan <计划目录>`，保留问题记录，重新 plan 或修代码后再来。不要“先 finalize，后面再说”。

## 7. 验收记录模板

```markdown
# 功能合并报告 <planId>

## 范围与基线
- 外网来源/模式/范围：
- 基线 syncId：
- 计划目录：
- 合并提案：`merge-proposal.md`（用户已确认时间/范围）

## 改动
- 新增 N：
- 修改 N：
- 删除 N：
- 未采纳/跳过（及原因）：

## 用户确认记录
- 删除：
- 导出/路由/接口移除：
- 冲突解决：
- 敏感/依赖：

## 公司差异保护
- 冲突文件如何合并：
- 公司独有代码/优化核对：

## 影响评估
- ...

## 验证
| 命令 | 结果 | 合并前对比 | 备注 |
|------|------|------------|------|
| ... | ... | ... | ... |

## 未验证 / 风险
- ...

## 回滚与基线
- 备份/回滚路径：
- 基线 syncId / finalize 时间：
```

## 8. 报告要求

- 明确列出实际执行过的命令和结果；不要只写“测试通过”。
- 对每个删除/接口移除写出“用户同意/不同意/保留公司版本”。
- 如果某个外网改动没有采纳，写清原因和公司侧现状。
- 若无法运行某项验证，写清缺什么，并把它当作未关闭风险。
