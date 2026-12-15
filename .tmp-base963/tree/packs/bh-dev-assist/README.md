# Method Pack：bh-dev-assist

公司默认跨系统日常开发助手（澄清 → 规格 → 计划 → 批准 → 开工 → 交付）。

| | |
|--|--|
| 登记 | `registry/packs.yaml` → `route_id: "1"` · `agent: bh-dev-assist` |
| 产物 | `../design-docs/bh-dev-assist/<topic>/` |
| 技能 | 无 Pack 专属树；hourly 见本 Pack doc-index |
| 运行时 | `bh-dev-runtime`（topic tools；门禁由提示词） |

## 内容层

| 文件 | 作用 |
|------|------|
| [`workflow-outline.md`](./workflow-outline.md) | 阶段 SSOT |
| [`dispatch.yaml`](./dispatch.yaml) | 派活 I/O |
| [`artifact-seed.yaml`](./artifact-seed.yaml) | Pack 产物 seed（once / per_system / inject_blocks） |
| [`welcome-after.md`](./welcome-after.md) | 选 Pack 后追加口播（接在收需求之后） |
| [`_template/`](./_template/) | 题内骨架（含 `<!-- bh-topic-init:systems -->` 锚点） |
| [`doc-index.yaml`](./doc-index.yaml) | 本 Pack 发现叠加 |
| [`references/`](./references/) | 自用（可选） |

开题：`node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic <题> --system-ids a,b`  
系统可在开题时留空，仅用于启动阶段帮助收敛；不要求后续回填。本 Pack 的实际系统范围以题目录中的最终规格/计划产物为准。  
上手：`docs/howto/上手.md` · `docs/howto/工作流-bh-dev-assist.md`
