# .opencode/plugins

OpenCode 运行时插件（由 `.opencode/opencode.json` → `plugin` 列表加载）。  
实现尽量在 [`../lib/`](../lib/README.md)；本目录只做入口与宿主接线。

## 生产三插件（`HOST_PLUGINS`）

顺序固定：**挂载 → 欢迎 → 运行时**。真源：[`../lib/bh-route-lib.js`](../lib/bh-route-lib.js) 的 `HOST_PLUGINS`。

### ① `bh-pack-skills.js` — 做什么

按当前 Pack **挂载技能**，让宿主只加载该 Pack 允许的 skills。

| 项 | 说明 |
|----|------|
| 时机 | OpenCode `config` 阶段（及 server.connected 调试快照） |
| 输入 | `config/user.yaml` 的 `active_pack` + `config/packs.yaml`（开题未选 Pack 时忽略，只挂 common） |
| 动作 | `resolveGuideMount` 或 `resolveMount` → 写 `skills.paths`、放行 `permission.skill` |
| 额外 | 仅本会话已选定 superpowers 时注入 bootstrap；开题欢迎语不随 Pack 变 |
| 工具 | `bh_debug_pack_skills`（调试挂载结果） |
| 真源 | `lib/bh-pack-mount-lib.js` |

### ② `bh-session-welcome.js` — 做什么

**开题引导**：空会话进欢迎 Agent，人选 Pack 后写入日选并切到流程入口。

| 项 | 说明 |
|----|------|
| 引导 | 进入 `@bh-welcome`（与 `default_agent` 对齐） |
| 工具 | `bh_choose_route`（选 0–3 / Pack）· `bh_switch_agent`（切主 Agent） |
| 动作 | 写 `user.active_pack` → reload（skills 由 ① 在 config 钩注入，**不改** `opencode.json`）→ 切入口 Agent |
| 其它 | 续跑已有 topic；会话内钉死主 Agent，避免跑偏到 Build |
| 真源 | `lib/bh-route-lib.js` |

### ③ `bh-dev-runtime.js` — 做什么

**仅 bh-dev-assist** 下的开发运行时：门禁、开工、邻近约定、压缩保全等。

| 项 | 说明 |
|----|------|
| 生效条件 | `active_pack === bh-dev-assist`；其它 Pack 加载但重逻辑 no-op |
| 工具 | `bh_runtime_ensure_role` · `bh_runtime_start_work` · `bh_runtime_stop`；bg 开时 `bh_runtime_bg_*` |
| Hooks | 批准前禁改业务文件 · 开工须 approved · 邻近 AGENTS.md · 压缩保全/恢复 |
| 可选 | 弱续跑、Background（默认关，见 `config/bh-dev-assist.yaml`） |
| 真源 | `lib/bh-dev-runtime/`（`create-runtime.js` 装配） |

## 非生产 / 勿注册

### `bh-compaction-preserve.js` — 做什么

**什么都不做**（空 stub）。压缩保全已并入 ③ `bh-dev-runtime`（`features.compaction_preserve`）。  
**不要**再写入 `opencode.json`。

## 切 Pack

开题 `@bh-welcome` 回 `0`–`3`，或改 `config/user.yaml` 后**新开 session**。  
说明：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md)。

体检：`node plugin/tools/bh-doctor/index.mjs`（含重复 plugin / HOST_PLUGINS / mount 一致性；`--json` 供 CI）。
