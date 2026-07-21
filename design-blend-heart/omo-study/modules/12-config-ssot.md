# 12 — 配置加载与 SSOT

## 1. 这块解决什么问题

OmO 如何把「用户/项目多层 JSONC」合成一份运行时 `OhMyOpenCodeConfig`，并与演进中的 harness 中立 `omo.json` 并存；对照 BH 的 YAML Pack SSOT。

## 2. 关键设计

### 双轨（今日零交互）

| 轨 | 文件 | 读者 | 状态 |
|----|------|------|------|
| OpenCode Ultimate | `oh-my-openagent.json[c]`（遗留 `oh-my-opencode.json[c]`） | `loadPluginConfig` | 生产主轨 |
| Harness-neutral | `omo.json[c]` | `omo-config-core` | Senpi task 已用；OpenCode 未接入 |

合并哲学：`omo.json` 先在无历史包袱的 Senpi 落地；OpenCode 迁移是 ROADMAP 后续。

### OpenCode 插件配置层

```
用户 OpenCode 配置目录（多路径）上的 plugin config
        ⊕ 项目祖先链 .opencode/oh-my-openagent.json[c]（近者优先）
        → mergeConfigs → Zod OhMyOpenCodeConfigSchema
        → applyDisabledProviders 等后处理
```

遗留名：检测到 legacy basename 可 **migrate** 到 canonical；双文件并存打日志劝删。

## 3. 关键实现

### 加载器（`plugin-config/layered-config-loader.ts`）

- `detectPluginConfigFile`：canonical + legacy basenames  
- `getUserConfigLayers`：`getOpenCodeConfigDirs`  
- `getCanonicalAncestorPathsNearestFirst`：从项目目录走到 home，收集 `.opencode` 下插件配置  
- `mergeConfigs`（`config-merger.ts`）：  
  - agents / categories / team_mode / claude_code：**deepMerge**  
  - disabled_* 列表：**mergeUniqueStrings**（并集）  
  - 其余字段：浅覆盖  
- `agent_definitions` 路径解析相对 configDir  
- Schema：`OhMyOpenCodeConfigSchema`（巨型：agents、categories、hooks 裁剪、background、goal、skills、team_mode…；`ralph_loop`→`goal` 迁移）

### omo-config-core

- Loader：用户 `%APPDATA%/omo` 或 XDG → 项目祖先 `.omo/omo.json[c]`（近者最高）  
- Merge：对象深并、数组/标量替换；剥离 `__proto__` 等  
- 失败层进 `diagnostics` 跳过；终检失败 → 默认配置 + diagnostic（不 throw）  
- Writer：注释保留的原子写  
- Schema strict（未知键拒绝）

### 与运行时装配

`create-plugin-module`：`loadPluginConfig(directory, input)` → 驱动 managers/tools/hooks、disabled_* 门闩。

## 4. 与 OpenCode 的融合点

| 点 | 机制 |
|----|------|
| 配置目录 | 跟 OpenCode 用户 config dirs + 项目 `.opencode/` |
| 插件注册 | 安装器写 `opencode.json` plugin 数组（另一文件） |
| 宿主 skills.paths | 运行时另读（模块 08），非 OhMyOpenCodeConfig 唯一源 |
| config hook | `configHandler` 把 agents 等写入宿主运行时 config |

注意：**插件行为配置**（oh-my-openagent）≠ **宿主投影配置**（opencode.json）≠ **未来 omo.json**。

## 5. 对标 blend-heart

| | OmO | BH（CURRENT） |
|--|-----|----------------|
| 日常文件 | 一份大 JSONC（可多层） | `user.yaml` + `packs.yaml` 等分工 |
| SSOT 风格 | 功能开关/模型/类别挤在一 schema | Pack/能力/系统图分文件 |
| 合并 | deepMerge + disabled 并集 | `resolveMount`：user ⊕ packs |
| 演进 | 双轨 omo.json 过渡 | hardcut 已删冗余 yaml |
| 严格度 | omo.json strict；OpenCode schema 大而全 | 底座根靠 `packs.yaml` 存在性 |

**可学**：多层 walk + 近者优先；disabled_* 并集语义清晰；legacy→canonical 迁移；中立 config-core + 适配器。  
**BH 已更好**：控制面按职责拆文件，避免「上帝 JSON」。可学 OmO 的 **诊断不抛死** 与 **prototype pollution 防护**。

## 6. 优质提取

1. **Canonical/legacy basename + 自动迁移**  
2. **mergeConfigs：深并对象 / 并集 disabled 列表**  
3. **omo-config-core：diagnostics 容错 + atomic writer**  
4. **双轨并存文档说清零交互** — 避免假装已统一  
5. **配置后处理**（disabled_providers 改写 fallback 链）

## 7. 风险 / 不适合直接抄

- 单文件巨型 schema 难审；BH 勿把 Pack 塞回一个 json。  
- 两套配置并存期心智负担 — 迁移要有明确 cutover。  
- deepMerge 对数组「整表替换」需文档，否则用户以为能追加。

## 8. 下一模块带着的问题

内置 MCP 如何创建、OAuth、与 skill MCP、disabled_mcps 如何裁剪？
