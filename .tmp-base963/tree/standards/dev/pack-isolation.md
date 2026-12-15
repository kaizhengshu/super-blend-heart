# Pack 隔离（防中途窜流程）

## 问题

可以从默认 **bh-dev-assist** 开干，会话中途却被拉进 BMAD / Superpowers。现已叠加 OpenCode **`permission.skill` 硬门禁**（插件按 `pack-load.active_pack` / `packs.yaml` 注入）。

## 宿主版本前提（重要）

当前团队默认宿主是 **OpenCode V1**（如 `1.18.x`）：

| 机制 | V1 | V2 beta（`opencode2`） |
|------|----|------------------------|
| `permission.skill` deny/allow | ✅ | ✅ |
| `metadata.opencode/autoinvoke: false` | ❌ 忽略 | ✅ |
| hourly 不占 `<available_skills>` | 用 **commands**，勿放 `.opencode/skills/` | 可用 autoinvoke 或 commands |

## 三层策略（V1 落地）

| 类型 | 位置 | 自动发现（skill 列表） | 手动调用 | 谁控制 |
|------|------|------------------------|----------|--------|
| Pack 绑定 | `skills/pack/bmad/`、`skills/pack/superpowers/` | **仅**对应 `active_pack`（paths 注入） | 同左（`skill` 调用；BMAD **无** `/bmad-*` 斜杠命令） | `bh-pack-skills` → `permission.skill` + paths |
| 全局按需（hourly） | 正文 `skills/hourly/*`；斜杠命令**按需**配 `.opencode/commands/bh-hourly-*.md`；题进度 `bh-update-topic-progress` 经 `pack_common_skills` 挂载 | 题进度：Pack 后挂；其余默认否 | 有命令则 `/bh-hourly-*`；题进度由 system_nudge / `skill`；否则 doc-index | commands、INDEX 或 pack_common |
| 约定与地图 | `registry/doc-index.yaml` | 流程内声明 INDEX | Agent `read` path | 非 Pack 挂载 |

### Pack → skill 白名单

| `active_pack` | skill 工具可见 / 可加载 |
|---------------|-------------------------|
| `chat` | 仅 common（若有）；不挂方法论树；`@bh-chat` |
| `bh-dev-assist` | 默认 deny Pack 专属技能；hourly 走 commands |
| `bmad` | 仅 `bmad-*`；注入 `skills.paths` → `skills/pack/bmad` |
| `superpowers` | 注入 `skills/pack/superpowers`；**deny** `bmad-*` |

实现：`.opencode/plugins/bh-pack-skills.js` + `.opencode/lib/bh-pack-mount-lib.js`。  
会话主 Agent（`packs.yaml` → `agent`）：`bh-chat` / `bh-dev-assist` / `bh-bmad` / `bh-superpowers`。

### 手动调用（V1）

| hourly | 正文 | 斜杠命令（现行） |
|--------|------|------------------|
| cross-impact | `skills/hourly/cross-impact/` | **无**（doc-index / 话术启用） |
| diagram-design | `skills/hourly/diagram-design/` | **无**（试用；不进公共 INDEX） |
| code-wiki | `skills/hourly/code-wiki/` | `/bh-hourly-code-wiki` |
| bh-update-topic-progress | `skills/hourly/bh-update-topic-progress/` | system_nudge / `skill`（`pack_common_skills` 挂载） |

**没有** `bh-hourly-superpowers`（用 Pack `superpowers`）。  
V1 勿把 hourly 正文放进 `.opencode/skills/`（会被扫进 `<available_skills>`）。

## 允许怎么换 Pack

| 方式 | 何时 | 人改什么 |
|------|------|----------|
| **`pack-load.active_pack`** | 新会话 / 新 topic | 只改 `control/pack-load.yaml`（见 `docs/howto/切换-Pack.md`） |
| 任务 frontmatter `pack_id` | **开题时** | 只影响该 topic |
| 开题引导 1/2/3 | 空会话 | 写 `active_pack` 并立即 reload |

切 Pack 后 **新开会话**，以便重算 `permission.skill` 与 `skills.paths`。

## 禁止

1. **同一 `topic` 进行中**改 `pack_id` / 换 Pack。  
2. 在 `@bh-dev-assist` 会话里把 `bmad-*` / Superpowers 主流程当主线。  
3. 把产物写进非当前 Pack 根。  
4. 靠模型「顺手」启用另一套方法论补阶段。

## Agent 标准应答

若用户在 bh-dev-assist 进行中要求换 Pack：

> 当前 topic=`…` 锁定 pack_id=`bh-dev-assist`。中途不能换 Pack。  
> 选项：1）继续当前流程；2）结案后新开 topic，改 `pack-load.active_pack`（见 docs/howto/切换-Pack.md）。

技能可见性以 **`permission.skill` + paths 注入** 为准；编排话术仍须遵守本规范。
