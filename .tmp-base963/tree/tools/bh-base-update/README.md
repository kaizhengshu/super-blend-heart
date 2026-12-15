# bh-base-update — 底座离线分发与增量合并

纯 Node 零依赖工具：把 `blend-heart` 打包成 zip 分发，同事端导入后**只合并底座清单内文件**，
同事自己添加的工具/配置永不覆盖；同事改过的底座文件自动三方合并，合不了的保留双方并出报告。

## 维护者（打包发布）

```bat
# 版本号以 README.md 前 5 行内的 vX.Y.Z 为准（无需传参）
node tools/bh-base-update/make-release.mjs

# 或指定输出目录 / 覆盖已存在产物
node tools/bh-base-update/make-release.mjs --out D:\releases --force
```

产出（默认 `../bh-releases/bh-base-<版本>/` + `.zip`）：

- `bh-release.json`：版本 + 全量文件 sha256 清单（清单 = 底座文件边界）
- `tree/`：新底座全量内容（已剔除本机私有/产物/日志/缓存，见 `release-excludes.json`）
- `update-base.bat` + `更新说明.txt`：同事端引导

### node_modules 口径（用户无需手动更新）

- 常规 `node_modules/`（含 `bh-web/node_modules` 前端构建依赖）**不随包分发**：
  打包时剔除、升级时保留本机；缺依赖导致无法重建前端时提示「从其他机器拷贝后重建」。
- 唯一随包更新的依赖是 `.opencode/node_modules`（插件/技能通道最小运行时：
  `@opencode-ai`、`toml`、`yaml`、`zod`），`make-release` 显式打进包并进清单，升级时自动对齐。
  升级清单中该目录的变化折叠为一行汇总（如「覆盖 .opencode/node_modules/（插件运行时）」），
  避免几百个依赖文件刷屏；重建前端失败等提示会写入升级清单的 buildNote，页面以告警展示。
- 插件运行时依赖**本机优先、绝不产生冲突**：缺失 → 补齐；与新版一致 → 跳过；
  与上一版底座一致 → 跟随更新；本机自己安装/修改过 → 保留本地（不视为冲突）；
  上游停止分发而本机改过 → 同样保留本地不冲突。

### 本机文件白名单（keep-local.json）

`tools/bh-base-update/keep-local.json` 是本机文件白名单：底座通常不带、由同事自行添加的路径
（如根目录的 `rebuild-bh-web.bat`）升级时**永不删除、永不覆盖、不产生冲突**；本机缺失且底座提供时才补齐。
路径相对 `blend-heart/`，支持与 `release-excludes.json` 相同的 glob 模式；维护者按需增删条目。
发布包根自带该配置（`make-release` 捆绑进包），升级时优先读**包内新版白名单**，同事端旧策略不影响新包行为。

### 打包剔除（本机私有 / 运行时标记）

- `config/project_map.md`、`config/local-env.yaml`、`.env`、密钥、日志、前端构建产物等；
- `control/batch/console-api.pid` 等运行时 PID / 状态文件：不进包，升级与备份均跳过。

### 系统运维类任务（随包升级强制覆盖）

发布包会自动携带 `control/batch/jobs.yaml` 中的系统运维类任务（`type=system-maintenance`），
以及显式底座维护任务（`scope=base` / `managedBy=base` / `visibility=maintenance`）。

- **系统运维类任务按任务整体强制覆盖**：底座为权威，导入时用包内任务整体替换本机同 ID 任务
  （含调度、名称、脚本路径等），本机改动不再保留（仅保留本机 `disableAudit` 审计字段）；
  本机缺失则新增。管理范围沿用任务本身（用户任务升级后仍是用户任务）。
- **系统运维类模板按 ID 强制覆盖**：`control/batch/platform-templates.yaml` 中 `type=system-maintenance`
  的模板，升级时按模板 ID 用包内定义整体覆盖本机同名模板，不走三方合并；本机缺失则新增。
- 其余底座维护任务仍按 Job ID 与上一版快照做字段级三方合并：上游独有修改自动应用，本机修改保留；
  同一字段两边都改时保留本机并在升级报告中记录。

其他普通用户任务不参与离线升级。

## 同事端（升级）

```bat
# 已有底座：在 blend-heart 目录内
update-base.bat --package D:\share\bh-base-0.9.1.zip

# 全新安装（目标目录为空）
update-base.bat --package D:\share\bh-base-0.9.1.zip --target D:\work\blend-heart --fresh

# 或解压 zip 后用包内引导脚本
update-base.bat D:\work\blend-heart --fresh
```

> 全新安装建议：直接拷贝一台已装好的底座目录（含 `bh-web/node_modules`），再跑一次升级命令对齐到最新；
> 发布 zip 不含 node_modules / 前端构建产物，从 zip 全新建需自行装依赖并重建。

选项：`--dry-run` 预览不写盘；`--no-restart` 跳过重建/重启；`--trust-base` 首次升级强制覆盖（谨慎）。
`--delete-pending` 备份并执行全部「待确认删除」（默认只登记不删除；也可不带包单独运行清理待删除项）。

退出码：`0` 完成 ｜ `2` 有冲突/人工清单（看 `.bh-base/report-<版本>.md`） ｜ `3` 已最新 ｜ `4` 合并完成但重建/重启失败 ｜ `1` 错误。

## 状态与备份（同事机器）

`.bh-base/`（gitignore，不进包）：

- `state.json`：当前版本 + 清单 + 影子版本
- `shadow/`：上一版本干净底座（三方合并 base）
- 备份在底座上级目录 `.bh-backups/`：升级前整体备份（backup-<版本>-<时间戳>.zip，保留最近 3 份，不进底座）
- `conflicts/`：`*.local` 同事原版 / `*.new` 新版底座内容
- `report-<版本>.md`：更新报告

## 规则速览

| 情形 | 处理 |
|------|------|
| 上游未变、同事改过 | 不动，保留本地 |
| 上游变了、同事未改 | 覆盖新版 |
| 上游变了、同事改过（影子可用） | 行级三方合并；冲突写标记 + 备份原版 |
| 二进制双方都改 / 同名新文件 | 双方保留 + 报告 |
| 上游删除（升级包缺失文件） | **不自动删除**，登记「待确认删除」，控制台确认或 `--delete-pending` 后才删 |
| 清单外路径 | 永不触碰 |

### 待确认删除（防止他人包删掉你的新增）

多用户互相打包分发时，升级包可能不含你新增的文件（如你自己加的 Pack / 模板 / 脚本）。
当前行为：**删除一律不自动执行**，登记到 `.bh-base/pending-deletions.json`，升级照常完成；
在控制台「离线升级 → 待确认删除」页确认：

- 「保留」→ 写入 `.bh-base/user-keeps.json`（本机保留清单），以后升级不再提示、不删除、不覆盖；
- 「确认删除」→ 先备份到 `.bh-base/conflicts/<rel>.deleted` 再删除；
- 新包重新包含该文件 → 自动移出待确认；
- CLI 默认只打印清单，`--delete-pending` 执行全部待确认删除。

`--trust-base` 强制模式仍直接删除（显式要求）；插件运行时依赖（`.opencode/node_modules`）上游停止分发时静默保留，不进待确认。

涉及 `bh-web/` 变更且无冲突时自动 `vite build`；在本底座目录内执行（未显式 `--target`）且控制台在运行（8787）时自动重启。

## 冲突解决（控制台图形化）

升级产生冲突后，打开控制台「帮助 → 冲突处理」（`/base-update/conflicts`），用三栏视图逐块合并：
用本地 / 用新版 / 两者都要 / 自定义编辑；二进制等不可按行合并的冲突提供「保留本地 / 采用新版底座 / 标记已解决」。
列表顶部提供「一键全部保留本地 / 一键全部用新版」批量解决（二次确认，原版仍在 `conflicts/*.local` 可找回）。
冲突索引：`.bh-base/conflicts/index.json`。

想不升级就试冲突界面：`node tools/bh-base-update/make-test-conflicts.mjs` 会在底座根 `_bh-test/`
生成 2 个文本冲突（3 处冲突块含整块替换 / YAML 样式 2 处）与 1 个手工冲突
（该目录已加入 `release-excludes.json`，不会进升级包）；测完 `--clean` 一键清理。

### 本机门禁块（`[bh-env-gate]`）免更新

`registry/system-nudge.md` 中 `[bh-env-gate] begin` ～ `end` 是本机工具环境（可用/缺失工具），
按机器生成、不属于上游内容：新旧版本差异仅落在门禁块内时自动保留本地、不出人工清单；
其他位置有真实变更时正常合并，门禁块也不会混入冲突（本地门禁自动保留）。

## 离线升级纯页面化（控制台）

控制台「帮助 → 离线升级」提供全程页面操作：

- 上传升级包：raw zip 上传 → 自动跑 `apply-update --skip-restart`（重建前端但不自杀式重启）→ 返回统计与冲突清单 → `restart-console.mjs` 延迟 2 秒重启控制台；
- 生成升级包：跑 `make-release --force`，可下载 / 查看历史包；
- 接口：`/api/v1/base-update/status | package | generate | download | packages`。

CLI 仍是进阶通道（无控制台 / 离线脚本环境）。

## 发布包根目录引导（三模式）

发布包 zip 根目录自带升级工具本体（`tools/bh-base-update/`）与 `update-base.bat` 引导脚本；
`make-release --full` 额外捆绑 Node 运行时（`runtime/node.zip`）产出全量包（`-full.zip`），供完全空白机器从零新建。
dist 不进包：从零新建后现场构建前端（有 `bh-web\node_modules` 时自动 `vite build`）。

`make-release --workspace` 产出 `super-blend-heart-<版本>-clean.zip`（纯净工作区）：解压后整体复制到 D 盘即可——
包含纯净 `blend-heart/`、自带 `config/project_map.md`（mallgoods 映射）与只有结构骨架的 `test-blend-heart/mallgoods/` 空项目，
方便快速体检使用。
引导脚本自动检测：

- 目标 `D:\super-blend-heart\blend-heart` 存在 → 增量升级（保留本地工具/配置）；
- 不存在 → 从零创建完整底座（机器有 Node 时现场构建前端；无 Node 则提示用 -full 全量包）；
- 目标机器已有控制台「离线升级」页面 → 直接用页面，无需脚本。

`update-base.bat <目标目录>` 可指定其他位置；Node 优先级：包内 runtime → 目标 `.tools` → PATH；
包内 node.zip 解压仅用 tar（Windows 10+ 自带），不依赖 PowerShell；tar 失败时提示改用 -full 全量包或安装 Node。
