# 同步规则（sync-merge）

## 1. 基线与工具库

默认库在 `~/.config/blend-heart/merge-sync`：

| 路径 | 内容 |
|------|------|
| `baseline.json` | 基线清单：来源、syncId、每个文件的 SHA-256 与字节数 |
| `baseline/` | 上一次已同步的外网文件内容（相对 `blend-heart/` 根） |
| `config.json` | 本机扩展配置（可选） |
| `plans/<id>/` | 一次 plan 的产物：`plan.json`、`changes.diff`、`final/`、`conflicts/`、`apply.json`、`finalized.json` |
| `backups/<id>/` | apply 前备份的被覆盖/被删公司文件 |
| `history.jsonl` | finalize 记录 |

`BH_CONFIG_HOME` 会改变默认库位置；`BH_MERGE_SYNC_HOME` 或 `--store` 可直接指定库目录。库不随仓库分发，也不要提交。

基线永远是**外网状态**，不是公司合并后的状态。finalize 更新基线范围：

- full：所有纳入范围的外网文件集合与内容（`--include` 时只更新 include 命中的路径）；
- partial：本次提供的文件 + 显式声明的删除；
- 因公司特殊情况未采纳、或公司侧保留旧版本的外网改动，基线仍按外网更新，公司的差异会留在公司代码里，下次作为“公司侧改动”被三方合并保护；
- 更新前工具会重新扫描外网输入并比对 plan 时的摘要，外网目录在 plan 之后有变化会拒绝 finalize；
- 未通过验证不要 finalize；finalize 后工具会拒绝 rollback（基线不能随代码一起回退），只能重新 plan 或人工处理。

- 首次没有库内基线时，可用 `--base <上次外网整份目录>` 代替 `baseline init` 完成首次 full 合并；它不能与 `--include` 同用（否则基线不完整），已有基线后也不再接受 `--base`（`--port` 除外）。
- **旧基线丢失时**：不要伪造基线。先让用户确认：以当前外网整份 `baseline init` 作为新起点（只对未来改动自动合并）；或者对某个已有功能做单功能移植：外网 git 导出该功能开始前/完成后两份完整快照，用 `plan --base <开始前> --incoming <完成后> --mode full --port [--include <glob>]`。`--port` 允许在已有基线或没有基线时指定功能 base、允许 `--include`，但 apply 后不能 finalize，主基线不变；处理完需要的功能后再按用户确认建立主基线。
- 没有外网 git 历史也没有旧快照时，无法自动还原过去外网改了什么；只能先从当前外网建立新基线，再按用户给出的功能范围逐项做一次性人工核对/模型合并。

`baseline init --force` 会替换现有基线，只在明确要重建基线时使用；旧基线丢失后的新起点必须经用户确认。

## 2. 哪些内容不参与同步

完整默认列表以 `scripts/sync-merge.mjs` 的 `DEFAULT_EXCLUDE` 为准，主要类别：

- 运行态/日志/归档：`control/batch/runs|deliveries|trigger-queue`、`control/observability`、`control/missions`、`control/superagent`、`archives`、`*.pid`、`*.log`、`history` 运行产物等。
- 依赖与构建产物：`node_modules`、`bh-web/dist`、缓存。
- 本机配置/环境适配：`AGENTS.md`（基座与工作区根）、`docs/agent-guidance/`、`.cursor/`、`config/project_map.md`、`config/local-env.yaml`、用户任务真源、`bh-web/public/bh-control-config.json`、本机技能目录等。
- 运行时真源：`control/batch/jobs.yaml`、`control/batch/templates.yaml` 等实际清单，只随离线升级/人工处理，不由本流程覆盖。
- 备份/发布/临时目录：`.bh-base/`、`.bh-backups/`、`bh-releases/`、`.pack-migrate-backup-*` 等。

公司自己确认为“公司专属、绝不能被外网覆盖”的文件，写进库根 `config.json`：

```json
{
  "extraExclude": [
    "registry/skill-mounts.yaml",
    "control/pack-load.yaml",
    "公司专属目录/**"
  ],
  "sensitive": [
    "registry/packs.yaml",
    "control/batch/execution-standards.md"
  ]
}
```

- `extraExclude` 追加到默认排除列表；这些路径既不比较也不更新基线。
- `sensitive` 追加到默认敏感列表（默认含 `package.json`、lock 文件）；它们的改动在 apply 前需要 `--accept-sensitive`，并要在报告里说明确认结果。
- 配置在 plan 时读入并存进计划；finalize 按计划里的过滤条件工作。

## 3. 文件分类与合并

| 外部相对基线 | 公司情况 | 处理 |
|--------------|----------|------|
| 新增 | 公司没有 | 暂存新增 |
| 新增 | 公司已有且内容不同 | `both-added` 冲突，不自动覆盖 |
| 修改 | 公司文件 = 基线（忽略换行/BOM） | 直接采用外网内容 |
| 修改 | 公司文件也改过 | 文本三方合并；无冲突暂存，有冲突写冲突标记并进 `conflicts` |
| 修改 | 公司已删除 | `company-deleted` 冲突，不自动恢复 |
| 修改的二进制/非 UTF-8 | 公司也改过 | `binary` 冲突，不自动选择 |
| 删除 | 公司存在 | `deletions`，默认不删，必须人工确认 |
| 删除 | 公司已不存在 | 只记入计划并更新基线，无文件操作 |
| 公司独有文件 / 公司独有改动 | 外网无改动 | 不进入计划，原样保留 |

- 文本合并按行做，保留公司文件的行尾风格与 BOM；只差换行/BOM 视为内容一致。
- **机械合并只是初稿**：plan 给每个改动文件记录 `companyChanged`，并给出 `semanticReview` 列表（公司也改过的文件、冲突、删除项）。这些文件必须由模型结合 `company.diff`（公司相对基线的改动）与公司特有代码做语义合并/复核，结果写回 `final/`；不能直接把工具的文本合并结果当作最终结果。
- `changes.diff` 是 base→外网，`company.diff` 是 base→公司当前，供模型同时看到两边各自改了什么。
- 外网与公司都没改、或只有外网改而公司未改的文件，才可以直接采用外网内容；即便如此也要检查依赖与影响面。
- 工具跳过符号链接（不会同步）；基线/外网中仅大小写不同的路径会让工具停下，要求人工处理。
- 路径冲突、公司侧路径不是普通文件、基线文件哈希不符等安全异常都会中止 plan。
- 外部目录与公司目录不能相同，也不能互相包含；外网拷贝必须放独立目录。

## 4. 提案确认、删除与移除

- **提案与用户确认（强制）**：整理 `merge-proposal.md` 给用户逐项确认后，`apply` 必须带 `--accept-plan`；有实际待处理动作时，计划目录还必须存在非空 `merge-proposal.md`，否则引擎拒绝 apply。未得到确认不得加 `--accept-plan`。
- 用户只确认部分功能/文件时，用 `--include` 缩小范围重新 plan，或者只把该批功能放进计划；不要只从 `final/` 删文件就 apply/finalize——计划范围决定基线更新范围，未确认的外网改动会被误记为已同步（暂缓功能则会被永久跳过）。
- **文件删除**：`deletions[].needsConfirm=true` 的逐项确认；`apply` 只删除 `--deletions-file` 或 `--delete` 显式列出的路径。未列出的删除不会发生。
- **导出/路由/接口移除**：`removals` 由工具对 `.js/.cjs/.mjs/.jsx/.ts/.tsx/.vue` 做启发式识别（`export` 声明/导出列表、`module.exports`、`path: "/..."`、`"/api/..."`）。它是兜底，不是全集；配置键、YAML/注册表条目、测试、技能/Pack、文档中的功能删除仍需人工看 `changes.diff` 并逐个核对。
- apply 时，如果计划有冲突、移除或敏感文件，必须分别带 `--accept-conflicts`、`--accept-removals`、`--accept-sensitive`；`final/` 中还有冲突标记会被拒绝。这些开关是在替“已向用户确认”做断言，**没有得到用户确认不得自行加上**。
- 冲突文件：`final/<rel>` 是带标记的合并结果；解决方案写入 `final/<rel>`（保留公司意图和外部改动），或删除该文件表示不采纳本次冲突改动。冲突输入在 `conflicts/<rel>.{base,ours,theirs}`。

## 5. 依赖与离线约束

- 公司内网无出网：工具不安装依赖、不访问网络。
- plan 从改动过的 `package.json` 提取新增/移除依赖，并检查公司 `node_modules`、外网拷贝自带的 `node_modules`（package 目录下、base 根下、上一级）里是否已存在。
- 任一新增依赖“公司缺失”时，必须确认该模块如何到达公司机（随整份拷贝带入、手工拷贝模块、或放弃该依赖改动）；不能默认运行 `npm install`。
- lock 文件改动默认敏感；确认时可结合 `changes.diff` 判断是否只是无新增依赖的版本重排。

## 6. 工具命令与产物要点

| 命令 | 要点 |
|------|------|
| `plan` | 需要基线（或首次 full 的 `--base`；单功能移植用 `--base ... --port`，可 `--include`）；生成 `plan.json`、`changes.diff`、`company.diff`、`final/`（机械初稿）、`conflicts/`；不改公司文件 |
| `apply` | 需要 `merge-proposal.md` + `--accept-plan`（有动作时）；校验公司文件自 plan 后未变；备份；写 `final/`、按批准清单删文件；失败自动回滚 |
| `rollback` | 从 apply 备份恢复、删除本次新增文件；不改基线；已 finalize 的计划拒绝 rollback |
| `finalize` | 需要 apply 状态 `applied` + `--verified`；外网输入须与 plan 时一致；更新基线并写历史；`--port` 计划拒绝 |
| `baseline init` | 全量快照；已有基线需 `--force` |
| `status` | 基线信息与最近计划状态 |

- 计划的 `baselineOps` 记录 finalize 时要写入/删除的基线文件；计划也记录公司文件哈希，apply 时若公司文件被外部改过会拒绝覆盖。
- `--include` 限制本次范围：范围外的外网改动不出现在计划、不更新基线，留待以后处理。
- full 模式把基线有而外网整份没有的文件视为删除；partial 模式不把未提供的文件视为删除。

## 7. 已知限制

- 工具只做机械检测、三方合并初稿和门禁；冲突、语义适配、公司特有实现保护由模型完成，再经用户确认提案后 apply。文本冲突、二进制冲突、无法识别的删除必须人工判断，不做 AST 级自动重写。
- `apply` 只写计划内路径（`plan.files` 里的 staged/conflict 或批准删除）；模型若需要新增计划外的公司适配文件，必须在提案中说明并和用户确认另行处理。
- 不自动生成测试、不自动运行测试、不自动重建前端；这些由 Agent 按验收集执行。
- 不对公司仓库做 git 提交、推送、历史改写；备份与回滚由本工具自己的备份目录完成。
- 外网历史基线需要事先准备（上次外网整份快照 / `git archive`）；没有基线时只能先建立基线，不会凭空推断差异。
- 首次使用、工具本身以及 `AGENTS.md`/本机配置等环境文件，按本仓库的 §0 约定处理；公司版与主线不必环境一致。

## 终稿复核与并发保护（2026-12-15 修订）

- 目录模式排除 vendor/** 和 config/skill-mounts.yaml。每个目标独立存储。初始化、写入、回滚和收尾互斥，同一库不得并行执行多批任务。锁只保护单条命令。
- 提案完成后 review 生成 effective.diff 与 review.json，比较公司与最终稿。提案需逐项列出 keep 路径。用户确认后 apply 必须带 --review <digest> 和原有批准参数，摘要绑定计划、提案、写入内容及删除选择。摘要仅用于一致性核对，无法代替人工授权。
- apply 记录动作前后 SHA-256。回滚先整批检查备份与后续编辑。finalize 复核写后内容、基线版本及 verification.md 中本次 applyId，记录证据摘要。历史计划不要跨版本续用。多文件写入和基线更新无法保证断电原子性，操作前保留完整独立快照。
