# control/

L1 **控制面** — Pack 装载选择与共用能力本机策略（有默认即可跑；按需改）。

| 文件 | 用途 |
|------|------|
| [`pack-load.yaml`](./pack-load.yaml) | `active_pack` · `disabled_packs`（开题路由写入；**非必填**） |
| [`pack-load.yaml.example`](./pack-load.yaml.example) | 新机器模板（复制为 `pack-load.yaml`） |
| [`continuation/`](./continuation/) | 弱催办**怎么催**（次数 / 冷却 / 文案）；**挂不挂**在 `system-capabilities` |
| [`compaction-preserve/`](./compaction-preserve/) | 压缩保全本机主策略（怎么跑）；挂不挂在 system-capabilities 的 `compaction_preserve` |
| [`batch/`](./batch/) | 跑批 SSOT（`jobs.yaml` · 未来 `runs/`）；见 [`batch/README.md`](./batch/README.md) |

**边界：** 不手改 `.opencode/opencode.json` 选 Pack；登记在 [`registry/packs.yaml`](../registry/packs.yaml)。  
读取库：`.opencode/lib/bh-route-lib.js`（pack-load）· `bh-continuation-lib.js`（弱催办）· `bh-compaction-preserve-lib.js`（压缩保全配置）。

新机器：`cp control/pack-load.yaml.example control/pack-load.yaml`（若尚无）。弱催办：在 `packs/<id>/system-capabilities.yaml` 设 `weak_continuation: true`（或改 registry default）。

Pack 独有门禁 / 开工纪律由提示词约束。

兼容：旧 `control/session.yaml` / `control/user.yaml` 仍可读；写入一律落到 `pack-load.yaml`。
