# registry/

L2 **能力登记册** SSOT（机器可读）。

| 文件 | 用途 |
|------|------|
| [`packs.yaml`](./packs.yaml) | 工作方式索引：manifest · route_id · status；入口、output、skills 来自 manifest（登记同名字段可覆盖）；顶层 `system_nudge` |
| [`skill-mounts.yaml`](./skill-mounts.yaml) | 仓库默认的 `common_skills` / `pack_common_skills` 挂载；用户追加写入用户目录 |
| [`doc-index.yaml`](./doc-index.yaml) | 跨 Pack 文档发现 INDEX（约定/地图/按需 hourly） |
| [`system-capabilities.yaml`](./system-capabilities.yaml) | **系统基础能力**清单（proximity / compaction）；Pack 加载开关在 `packs/*/system-capabilities.yaml` |
| [`system-nudge.md`](./system-nudge.md) | 全 Pack 共用系统提示 → `input.system`（`[bh-system-nudge]`）；Pack 叠加见 `packs/*/system-nudge.md` |
| [`welcome-boot.md`](./welcome-boot.md) | 开题 boot 提示词（宿主插 Pack options 后 `session.prompt`） |

## Skill 挂载字段约定
- `skill-mounts.yaml` 的 `common_skills`：未选 Pack 的开题引导也加载；Pack 可用 `include_common: false` 排除。
- `skill-mounts.yaml` 的 `pack_common_skills`：选定 Pack 后加载；Pack 可用 `include_pack_common: false` 排除。
- 用户追加文件：`~\.config\blend-heart\skill-mounts.yaml`；只追加，不覆盖仓库默认值。
- 相对 Skill 路径以 `blend-heart/` 为基准；绝对路径按运行平台的 Node 规则处理，不展开 `~`。用户配置根可由 `BH_CONFIG_HOME` 覆盖。
- `packs.yaml` 中同名字段仍作为缺少 `skill-mounts.yaml` 时的兼容回退。
- Pack manifest 的 `skills` 是独有技能配置；用户 `skill-mounts.yaml` 的 `packs.<id>` 是追加目录数组，当前由 Pack 配置页或 API 编辑。

- `usage_note?`：选 Pack 后口播的**使用说明**（相对 `packs/<id>/` 的 Markdown 文件）。
  约定内容四块：依赖清单 / 底座已自动处理 / 需用户自行安装 / 使用方式。
  纯展示，**不执行、不校验、不拦截**；做不到的事（如安装 Python）写明让用户自行安装。
- `welcome_after?` / `pack_system_nudge?`：缺省名称由 `packs.yaml` 的 `defaults` 提供，按 Pack 目录解析。

Pack 门禁与开工纪律由各 Pack 提示词约束；共用运行时按会话 Pack 解析能力，退役 Assist 工具不再注册。`active_pack` 不是全局配置开关。
团队脚本（doctor / topic）在 `tools/`，由人、CI 或会话主动调用，不进本目录 INDEX。  
现行跑批由 `control/batch/`、`tools/bh-scheduler/` 与 `tools/bh-batch-runner/` 提供；已退役的是旧 `batch-jobs.yaml` 结构。

读取库：`.opencode/lib/bh-registry-lib.js` · `.opencode/lib/bh-platform-lib.js`
