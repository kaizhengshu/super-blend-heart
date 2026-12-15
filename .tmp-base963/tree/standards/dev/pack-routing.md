# 开题怎么选

听完人的事后，按下表回数字；拿不准先问一句再选。  
切配置靠 `@bh-welcome` + [`registry/packs.yaml`](../../registry/packs.yaml)。  
换入口请新开 session（见 [`pack-isolation.md`](./pack-isolation.md)）。

| 这事更像… | 回 |
|-----------|-----|
| 改两处、问一句、当场能改完 | **0** chat |
| 要交付、可能跨系统、要交接 | **1** bh-dev-assist |
| 还在摸，先想清楚再写码 | **3** superpowers |
| 要 PRD/架构/角色链、偏审计 | **2** bmad |
| 要真工程技能、小步可组合（grill/tdd/规格化） | **4** mattpocock |

拿不准：一句话说清且马上能改完 → **0**；≥2 个系统或要给人接手 → **1**。  
敏感（权限/资金/合规）→ 怎么选都要走人确认，别只靠数字当批准（结案见 [`delivery-audit.md`](./delivery-audit.md)）。

对人确认时说清：选几、碰到哪些系统、一句话理由。  
人点头后再写任务头（[`task-frontmatter.md`](./task-frontmatter.md)）。操作说明：[`docs/howto/切换-Pack.md`](../../docs/howto/切换-Pack.md)。
