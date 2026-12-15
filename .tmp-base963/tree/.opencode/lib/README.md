# .opencode/lib

宿主侧共享实现（插件只接线）。  
调用方：`.opencode/plugins/` · `tools/` · `verification/scripts/`。

> 审核日：2026-07-30。证据：import 图 + 冒烟（见文末）。  
> **批跑（P8）已整段退役**，待重新设计；勿再引入 `batch-jobs` / `bh-batch*`。

## 大功能图

按职责看（不是按目录）：

```mermaid
flowchart TB
  subgraph PLUGINS["插件接线"]
    PSK["pack-skills"]
    PRT["bh-dev-runtime 插件<br/>始终加载"]
    TOOLS["tools / doctor / CLI"]
  end

  subgraph A["① Pack 装载"]
    MOUNT["pack-mount<br/>挂谁 · pack-load · map"]
    LOAD["load-result<br/>装载唯一出口"]
    DOC["doc-index 合并"]
    REG["registry 体检"]
    PLAT["platform<br/>capabilities → effective"]
    THREAT["context-threat"]
    MOUNT --> LOAD
    DOC --> LOAD
    PLAT --> LOAD
    THREAT --> LOAD
    REG -.-> TOOLS
  end

  subgraph B["② 开题与路由"]
    ROUTE["route<br/>开题 · 续跑 · reload · 切 Agent"]
    TOPIC["topic-contract<br/>task-topic.md"]
    ROUTE --> TOPIC
  end

  subgraph C["③ 共用会话能力<br/>看 system-capabilities 挂不挂"]
    PROX["agents-proximity<br/>邻近 AGENTS"]
    COMP["compaction-preserve<br/>压缩保全"]
    CONT["continuation<br/>弱催办"]
    NOTIFY["user-notify<br/>短通知"]
    PROX --> NOTIFY
    COMP --> NOTIFY
  end

  subgraph D["④ Assist 独有<br/>仅 active_pack=bh-dev-assist"]
    STAGE["topic-stage<br/>题 / stage / 工人门禁"]
  end

  ASM["create-runtime<br/>装配器"]

  PSK --> A
  PRT --> ASM
  ASM --> C
  ASM --> D
  TOOLS --> A
  TOOLS --> B
  ROUTE --> ASM
```

读图要点：

| 块 | 一句话 |
|----|--------|
| **① 装载** | 决定挂哪个 Pack、文档索引、能力开关、威胁扫描；出口是 `LoadResult` |
| **② 路由** | 开题 / 续跑 / 切 Agent；题契约是 `task-topic.md` |
| **③ 共用能力** | 任意 Pack 都可能开；挂在 runtime 上，靠 capabilities + control |
| **④ Assist 独有** | 只有 `bh-dev-assist`：题舞台 / 工人门禁 |
| **装配器** | 插件入口：把 ③（+ 有条件的 ④）接到 hooks / tools |

**插件 `bh-dev-runtime` 始终加载**；非 assist Pack 仍可走 ③，**不走** ④。

## 顶层 · 通用控制面

| 文件 | 作用 | 状态 | 主要调用方 |
|------|------|------|------------|
| `bh-pack-mount-lib.js` | Pack 挂载 · pack-load · project_map 路径 · local skills | **活** | pack-skills · route · doctor · 多测试 |
| `bh-load-result-lib.js` | 装载唯一出口 LoadResult | **活** | pack-skills · doctor · resolve-load-result |
| `bh-doc-index-lib.js` | 公共⊕Pack doc-index 合并 | **活** | load-result · pack-system · doctor |
| `bh-pack-system-lib.js` | Pack → `input.system`（doc-index + 全局/Pack nudge） | **活** | pack-skills |
| `bh-registry-lib.js` | packs / doc-index 路径体检 | **活** | doctor · test-registry-index |
| `bh-platform-lib.js` | system-capabilities → `effective` | **活** | create-runtime · load-result · platform-effective |
| `bh-context-threat-lib.js` | contextPack threat scan | **活** | load-result · test-context-threat |
| `bh-route-lib.js` | 开题路由 · 续跑 · reload · 切 Agent · HOST_PLUGINS | **活** | session-welcome · create-runtime · tools |
| `bh-topic-contract-lib.js` | `task-topic.md` init/check/列表 | **活** | topic CLI · route · topic-stage |
| `bh-compaction-preserve-lib.js` | 压缩保全**配置**解析 | **活** | compaction-preserve-runtime · tests |
| `bh-continuation-lib.js` | 弱催办**策略**解析 | **活** | create-runtime · continuation tests |

## 顶层 · 共用能力引擎

| 文件 | 作用 | 状态 | 挂载条件 |
|------|------|------|----------|
| `bh-agents-proximity.js` | 邻近 AGENTS.md 注入 | **活** | `proximity_agents` |
| `bh-compaction-preserve-runtime.js` | 压缩前/后 hook | **活** | `compaction_preserve` |
| `bh-continuation-manager.js` | idle 弱催办引擎 | **活** | `weak_continuation`（system-capabilities） |
| `bh-user-notify.js` | toast / 会话短通知 | **活** | proximity · compaction 内部用 |

## `bh-dev-runtime/` · Pack 独有 + 装配

| 文件 | 作用 | 状态 |
|------|------|------|
| `create-runtime.js` | 装配共用引擎 +（assist）topic tools / hooks | **活** · 插件入口 |
| `topic-stage-manager.js` | 题 / stage / ensureStartWork / 工人名单 | **活** · 仅 `active_pack=bh-dev-assist` |

## 已删除

| 文件 | 原因 |
|------|------|
| `background-manager.js` | 恒关未生产；整段删除（再要另设计） |
| `bh-batch-lib.js` · `registry/batch-jobs.yaml` · `tools/bh-batch/` · `test-batch-jobs` | P8 批跑 v1 整段退役，待重设计 |
| `bh-compaction-pointer-lib.js` | 仅 re-export 旧名；无生产/测试 import |
| `bh-dev-assist-config` · `bh-gate-lib` · `control/runtime` · `systems/` | 更早退役 |

## Hooks（谁挂）

| Hook | 条件 | 来源 |
|------|------|------|
| `tool.execute.after` | proximity 开 | agents-proximity + notify |
| `experimental.session.compacting` / `autocontinue` | compaction 开 | compaction-preserve-runtime |
| `tool.execute.before` / `bh_runtime_*` | assist Pack | topic-stage |
| `chat.params` → `input.system` | Pack 模式 | pack-skills ← pack-system |
| `event` / `chat.message` | 共用清理 / 弱催办 | create-runtime |

## 冒烟证据（本机）

```text
test-platform-effective · test-resolve-mount · test-resolve-load-result
test-doc-index-merge · test-pack-system · test-bh-update-topic-progress · test-registry-index · test-context-threat
test-topic-contract · test-local-skills · test-disabled-packs
test-bh-doctor-proximity · test-bh-compaction-preserve · test-bh-compaction-pointer
test-continuation-should-nudge · test-bh-dev-runtime-slice1/2 · test-config-combo-matrix
```
