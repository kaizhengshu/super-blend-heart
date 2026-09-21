# registry/

L2 **能力登记册** SSOT（机器可读）。

| 文件 | 用途 |
|------|------|
| [`packs.yaml`](./packs.yaml) | 工作方式索引：route · entry · output · skills；顶层 `system_nudge` |
| [`skill-mounts.yaml`](./skill-mounts.yaml) | 仓库默认的 `common_skills` / `pack_common_skills` 挂载；用户追加写入用户目录 |
| [`doc-index.yaml`](./doc-index.yaml) | 跨 Pack 文档发现 INDEX（约定/地图/按需 hourly） |
| [`system-capabilities.yaml`](./system-capabilities.yaml) | **系统基础能力**清单（proximity / compaction）；Pack 加载开关在 `packs/*/system-capabilities.yaml` |
| [`system-nudge.md`](./system-nudge.md) | 全 Pack 共用系统提示 → `input.system`（`[bh-system-nudge]`）；Pack 叠加见 `packs/*/system-nudge.md` |
| [`welcome-boot.md`](./welcome-boot.md) | 开题 boot 提示词（宿主插 Pack options 后 `session.prompt`） |

## Skill 挂载字段约定
- `skill-mounts.yaml` 的 `common_skills`：未选 Pack 的开题引导也加载，选 Pack 后继续加载。
- `skill-mounts.yaml` 的 `pack_common_skills`：仅选定 Pack 后加载，未选 Pack 的开题引导不加载。
- 用户追加文件：`%USERPROFILE%\\.config\\blend-heart\\skill-mounts.yaml`；只追加，不覆盖仓库默认值。
- 所有 Skill 目录路径均可写成相对 `blend-heart/` 的路径或绝对路径（盘符、UNC、POSIX）。
- `packs.yaml` 中同名字段仍作为缺少 `skill-mounts.yaml` 时的兼容回退。
- `packs.<id>.skills` 仍是 Pack 独有技能目录配置。

- `usage_note?`：选 Pack 后口播的**使用说明**（相对 `packs/<id>/` 的 Markdown 文件）。
  约定内容四块：依赖清单 / 底座已自动处理 / 需用户自行安装 / 使用方式。
  纯展示，**不执行、不校验、不拦截**；做不到的事（如安装 Python）写明让用户自行安装。
- `welcome_after?` / `pack_system_nudge?`：见 packs.yaml 头部注释。

Pack 独有门禁 / 开工纪律由提示词约束；topic tools 由 `bh-dev-runtime` 在 active_pack=<pack> 时装配，**不进**系统基础能力清单。
团队脚本（doctor / topic）在 `tools/`，由人、CI 或会话主动调用，不进本目录 INDEX。  
**批跑（P8）已退役**，待重设计；勿再加 `batch-jobs.yaml`。

读取库：`.opencode/lib/bh-registry-lib.js` · `.opencode/lib/bh-platform-lib.js`
