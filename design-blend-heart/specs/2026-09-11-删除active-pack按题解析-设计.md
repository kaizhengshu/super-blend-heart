# 2026-09-11 · 删除 active_pack，技能/上下文/能力按题解析

> 状态：✅ 已落地
> 2026-09-21 更正：本文“会话快照技能配置”的假设经双会话实测被否定；技能目录与执行隔离现改由会话级 skill 实现，见 [修复设计](2026-09-21-session-skill-isolation.md)。全局交接不能作为会话隔离机制。
> 相关：`2026-08-06-控制台与跑批-design.md`、`2026-09-03-开题任务名同步OpenCode会话名-设计.md`、`2026-09-10-会话命名按任务ID与执行编号-设计.md`

## 1. 目标

删除全局 `active_pack`（`control/pack-load.yaml` 的 `active_pack`），让：

- 技能挂载、系统提示（doc-index/nudge）、Pack 专属工具与能力都按**会话所属 Pack** 解析（题 `task-topic.md` 的 `pack_id`，或 `bh-welcome-session.json` 的 session→pack）。
- 无题的会话（welcome / chat / 未开题）只挂 common（guide），不设任何默认 Pack。
- 不引入 `default_pack`，不引入 union 挂载 + `permission.ask` 门禁。

真源依据（已读 opencode 1.18.19 内嵌 bundle 确认）：
- `skill` 工具执行走 `t.ask({ permission:"skill", patterns:[name], ... })`，`permission.ask` 带 `sessionID`。
- `available_skills` = 全局 `skills.paths` 列表 ∩ 会话 `permission.skill`。
- `config` 钩子全局、无 `sessionID`；`experimental.chat.system.transform` / `chat.params` / `tool.execute.before` 带 `sessionID`。
- 会话在创建时快照当时的配置（仓库注释 + 实测并发各看各的 skill）。

## 2. 交接机制（替换 active_pack）

- 新增「装载交接」通道：`resolveEffectiveLoadResult` 已优先读 `control/batch/runtime-load.json`。
- 统一为**一个交接文件**，由「开题/续跑/批跑」在建会话前写入**完整 loadResult**（`resolveLoadResult({ mode:"pack", packIdOverride })`），reload 后 `config` 钩子读它挂 skills；无交接 → guide。
- `runtime-load.json` 现有批跑写入不变；人工路径复用同一文件（写入后不按 runId 清理，直到下一次交接覆盖；会话已快照故无碍）。
- 竞态：交接是单槽；`写→reload→建会话` 未原子化时仍可能串。批跑已有 `hasRunningDifferentPack` 串行化；人工路径补一个「路由中锁」（同根互斥），把这段变原子。

## 3. 消费者改动清单

| # | 文件 | 现用 active_pack | 改法 |
|---|------|------------------|------|
| 1 | `bh-pack-mount-lib.js` | `resolveActivePackId` / `readActivePack` / `writePackLoadActivePack` / `shouldMountActivePack` | 删 `active_pack` 读写；`shouldMountActivePack` → 「是否有交接」；`resolveMount` 改按 `packIdOverride` |
| 2 | `bh-load-result-lib.js` | `resolveLoadResult` auto 分支读 active_pack | auto = 「有交接 → pack；否则 guide」 |
| 3 | `bh-route-lib.js` | `applyPackRoute` 写 active_pack + armed | 改：组 loadResult 写交接 + 路由中锁；`readActivePack` 的 prev 去掉 |
| 4 | `bh-session-welcome.js` | 续跑写 active_pack（经 applyPackRoute） | 不变入口，随 #3 |
| 5 | `bh-dev-runtime/create-runtime.js` | 初始化 `readActivePack` 定能力/tools | 能力与 `bh_runtime_*` 门禁改**按会话**：hook/tool 里用 `sessionID` 解析会话 Pack；无 Pack → 只挂二级共用（registry 默认） |
| 6 | `bh-dev-runtime/topic-stage-manager.js` | `isPackActive` 读 active_pack | 改为按会话 Pack 判定（传入 session pack 或由调用方解析） |
| 7 | `bh-topic-contract-lib.js` | 校验比对 active_pack | 直接比对题 `pack_id`（已有），去掉 active_pack |
| 8 | `bh-compaction-preserve-runtime.js` | 默认 Pack 显示 | 用会话/题 pack，无则 `?` |
| 9 | `bh-console-config-lib.js` | 展示/回写 active_pack | 删；只维护 `disabled_packs` |
| 10 | `bh-host-boot-lib.js` / `bh-route-lib.js` | 口播/日志里的 active_pack 显示 | 删或改为「本会话 Pack」 |
| 11 | 前端 `ConfigLoad.vue` | （已删展示） | 无 |
| 12 | `verification/scripts/*`（test-disabled-packs / welcome-wizard / resolve-mount / config-combo-matrix / continue-topic-branches / host-boot / compaction-pointer / 等） | 写 `active_pack:` 夹具 | 改夹具走交接；断言改「会话 Pack」 |

## 4. create-runtime 按会话能力的方案

- 删 `readActivePack` 的初始化判定。
- `bh_runtime_*` 工具仍注册，但在 `tool.execute.before`（有 `sessionID`）按 `resolveSessionPack(sessionID) === "bh-dev-assist"` 放行，否则返回「本会话非 bh-dev-assist」。
- 共用能力（proximity / compaction / weak_continuation）：由「registry + 会话 Pack 的 system-capabilities」按会话解析。hooked `event` / `tool.execute.after` / `chat.message` 里按 `sessionID` 解析；无会话 Pack → registry 默认（这些能力默认关）。

## 5. 新增工具函数

- `resolveSessionPack(root, sessionID)`：`bh-welcome-session.json[sessionID].pack` → 否则 `topic_rel` 的 `task-topic.md` `pack_id` → 否则 `null`（不落 default）。
- `writeLoadHandoff(root, loadResult)` / `readLoadHandoff(root)`：统一交接读写（复用/重命名 `bh-batch-runtime-load-lib.js`）。

## 6. 验收

- 无 `control/pack-load.yaml` 的 `active_pack`（文件只剩 `disabled_packs`）。
- 开题选 Pack / 续跑后：该会话 skills 等于 `packs.yaml[pack].skills`；另一 Pack 会话互不影响。
- 无题会话：只挂 common（guide），不挂任何 Pack 技能。
- 批跑 workflow / prompt 装载不变（仍走 job pack / skillPaths）。
- `bh-doctor`、相关 verification 脚本改后全绿。

## 7. 风险

- 触及底座装载唯一出口 `resolveLoadResult` 与插件初始化，需全量回归（bh-doctor + verification 批跑 + 人工开题/续跑）。
- 交接单槽竞态靠「路由中锁」兜底，锁的边界要覆盖 `写→reload→建会话`。

## 8. 落地状态（2026-09-11）

**已落地：**
- `control/pack-load.yaml` 删除 `active_pack`（只留 `disabled_packs`），`.example` 同步；控制台不再回写。
- 新增 `writeSessionLoadHandoff` / `readSessionLoadHandoff` / `resolveSessionPack`（`bh-pack-mount-lib.js`）：开题/续跑把该题 pack 落盘到 `.opencode/bh-session-load.json`，config 钩子经 `resolveEffectiveLoadResult` 读取（batch runtime-load 优先，其次交接，否则 guide）。
- `resolveLoadResult` auto→guide；pack 模式读交接；`bh-pack-system` 默认走 `resolveEffectiveLoadResult`。
- 删 `checkTopic` 的 `expectActive`/T06（校验只看题自身 `pack_id`）。
- `registry/system-capabilities.yaml` `weak_continuation` default 修正为 `false`。
- `bh-host-boot-lib` 口播 `active_pack：` → `Pack：`；`bh-doctor` 改用 `resolveEffectiveLoadResult`。
- `create-runtime` 全部改为**按会话**：`bh_runtime_*` 常驻注册、`tool.execute.before`（带 sessionID）按 `resolveSessionPack===bh-dev-assist` 放行；proximity/compaction/weak_continuation 在各自 hook 里按会话 `resolvePlatformEffective(resolveSessionPack(sessionID))` 判定；弱催办 nudge 文案/agent 按会话 `loadContinuationPolicy` 解析，时序取 control 基线。
- 兼容 shim：`readActivePack` / `resolveMount` / `writeUserActivePack` / `setPackMountArmed` 保留为交接语义。

**回归：** `bh-doctor` 59 OK；`verify-opencode-plugins-flow` 36 OK；`test-config-combo-matrix` 21/21；`test-bh-dev-runtime-slice2`、`test-continuation-should-nudge`、`test-bh-compaction-preserve`、`test-topic-contract`、`test-pack-system`、`test-disabled-packs`、`test-doc-index-merge`、`test-bh-compaction-pointer` 通过。一批 live/sim 夹具仍写 `active_pack:`（现被忽略），个别机器态/启发式脚本失败非本次回归。
