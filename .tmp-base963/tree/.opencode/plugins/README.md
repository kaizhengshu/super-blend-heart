# .opencode/plugins

OpenCode 运行时插件入口（`.opencode/opencode.json` → `plugin[]`）。  
实现在 [`../lib/`](../lib/README.md)；本目录只装配与挂 Hooks。

## 生产三插件（顺序固定）

真源：`lib/bh-route-lib.js` → `HOST_PLUGINS`（须与 `opencode.json` 一致）。

```text
① bh-pack-skills     挂载 skills / permission / Pack system（doc-index + nudge）
        ↓
② bh-session-welcome 开题选 Pack · 写 active_pack · 切入口 Agent
        ↓
③ bh-dev-runtime     共用能力 +（仅 bh-dev-assist）开发门禁/工具
```

| 插件 | 作用 | 依赖 lib | 通用？ |
|------|------|----------|--------|
| `bh-pack-skills.js` | `config`：LoadResult → skills.paths；Pack 模式 `chat.params` → `input.system`（doc-index + 全局/Pack nudge） | load-result · pack-system · route(root) | 是 |
| `bh-session-welcome.js` | 欢迎 Agent · `bh_choose_route` / `bh_switch_agent` · 续跑 topic · pin 主 Agent | route · pack-mount | 是（产品路由） |
| `bh-dev-runtime.js` | 接线 `createRuntime` → tools/hooks/dispose | create-runtime | 入口通用；重逻辑见 yaml/Pack |

## 各插件速览

### ① `bh-pack-skills.js`

| 项 | 说明 |
|----|------|
| 时机 | OpenCode `config` |
| 开题未选 Pack | 只挂 common（+ local skills）；技能 deny |
| 已选 Pack | `resolveLoadResult` → paths / permission.skill |
| system | Pack 模式写入 `input.system`：`[bh-doc-index]` → `[bh-system-nudge]`（全局）→ `[bh-pack-system]`（Pack 叠加） |
| 特例 | welcome / guide 不灌 Pack system |

### ② `bh-session-welcome.js`

| 项 | 说明 |
|----|------|
| 引导 | 启动 toast「融核启动」；仅 `/bh-start-topic` 后启用 `@bh-welcome`（默认 Agent 为 OpenCode `build`） |
| 工具 | `bh_choose_route` · `bh_switch_agent` |
| 动作 | 写 `pack-load.active_pack` → reload（**不改**盘上 opencode.json skills）→ 切入口 |
| 其它 | 续跑已有 topic；会话内钉主 Agent |

### ③ `bh-dev-runtime.js`

| 项 | 说明 |
|----|------|
| 共用 | `platform.effective`：邻近 AGENTS、压缩保全、弱催办（任意 Pack 可开） |
| 独有 | 仅 `active_pack === bh-dev-assist`：topic 门禁 · `bh_runtime_*` |
| 工具 | `bh_runtime_ensure_role` · `bh_runtime_start_work`；弱催办开时另有 `bh_continuation_stop` |

## 切 Pack

开题回 `0`–`3`，或改 `control/pack-load.yaml` 后**新开 session**。  
说明：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md)。

体检：`node tools/bh-doctor/index.mjs`（plugin 列表 / HOST_PLUGINS / mount）。

## 核对结论（本次）

| 结论 | 说明 |
|------|------|
| 三插件均在用 | 均列入 `opencode.json` + `HOST_PLUGINS` |
| 无死插件 | 本目录无多余 `.js` |
| 非通用 | ③ 重逻辑绑 bh-dev-assist（见 lib README） |
| 关联删除 | 无生产引用的 `lib/bh-gate-lib.js` 已删（不在本目录） |
