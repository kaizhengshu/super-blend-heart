# .opencode/lib

宿主侧共享库，供 `plugins/*`、`scripts/*`、`verification/scripts/*` import。  
逻辑进 lib；`.opencode/plugins/*` 只做装配与挂到 OpenCode Hooks。

## 顶层

| 文件 | 作用 |
|------|------|
| `bh-pack-mount-lib.js` | Pack 挂载 SSOT（`resolveMount` → `skills.paths` / `permission.skill`） |
| `bh-route-lib.js` | 开题路由、续跑、写 `active_pack`、reload、`HOST_PLUGINS`、`switchPrimaryAgent` |
| `bh-topic-contract-lib.js` | `task-topic.md` 契约 init / check / 列表 |
| `bh-dev-assist-config.mjs` | `config/bh-dev-assist.yaml` 唯一读取入口（含 `runtime.*` / `features.*`） |

## `bh-dev-runtime/`（供 `plugins/bh-dev-runtime.js`）

装配序：**config → managers → tools → hooks**（仅 `active_pack === bh-dev-assist` 时重逻辑生效）。

| 文件 | 作用 |
|------|------|
| `create-runtime.js` | 组装 managers / tools / hooks，返回给插件挂载 |
| `topic-stage-manager.js` | topic + `agent_status` / `plan.md` 待办；`ensureStartWork`；角色映射 |
| `continuation-manager.js` | 弱续跑 stop 旗标、`shouldNudge`、idle 去抖/冷却 |
| `background-manager.js` | Background 子会话 launch→poll→parent-wake；纯 sleep 判定 |
| `agents-proximity.js` | 读/改文件后邻近 `AGENTS.md` 注入（跳过仓根） |
| `compaction-preserve.js` | 压缩前 checkpoint + context；压缩后 restore + toast |

### 插件挂出的主要 Hooks

| Hook | 来源 |
|------|------|
| `tool.execute.before` | 意图门禁、工人禁 task、Background 禁纯 sleep |
| `tool.execute.after` | 邻近 AGENTS |
| `event` | idle 续跑、Background child idle、compaction 备份、session.deleted 清理 |
| `experimental.session.compacting` | 压缩前保全 |
| `experimental.compaction.autocontinue` | 压缩后自动还原 |

配置开关：`config/bh-dev-assist.yaml` → `runtime.*` / `features.compaction_preserve`。  
占位文件 `plugins/bh-compaction-preserve.js` **不要**再注册为生产插件（已并入 runtime）。
