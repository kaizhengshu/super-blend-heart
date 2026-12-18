# skills/global/

跨 Pack、极短正文。挂载由 `registry/packs.yaml` 决定，**不会**因放在本目录就自动进会话。

| 键 | 何时挂本目录（或所列路径） |
|----|----------------------------|
| `common_skills` | **非 Pack（welcome）也会挂**；选 Pack 后同样挂 |
| `pack_common_skills` | 仅已选 Pack（本目录也可写进该键，但不进开题） |

当前：`common_skills: [skills/global]`。

## 现有

| 目录 | Skill ID | 说明 |
|------|----------|------|
| [`bh-skill-global-ping/`](./bh-skill-global-ping/) | `bh-skill-global-ping` | 冒烟：验证 common 挂载；验证后可删 |
| [`bh-feature-merge/`](./bh-feature-merge/) | `bh-feature-merge` | 外网 super-blend-heart → 公司 blend-heart：基线识别改动、机械合并初稿、模型语义合并、合并提案用户确认、删除/接口移除/依赖门禁、回滚与验收；含旧合并包 A/B 流程 |
