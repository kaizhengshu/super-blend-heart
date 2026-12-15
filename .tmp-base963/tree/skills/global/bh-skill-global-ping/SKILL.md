---
name: bh-skill-global-ping
description: >
  Blend-heart smoke skill for verifying common_skills mount of skills/global.
  Use when the user says global-ping, 全局 ping, or asks to verify common_skills /
  skills/global loading. Do not use for real product work.
---

# 全局挂载冒烟（common_skills）

本 Skill 仅用于验证：`registry/packs.yaml` → `common_skills: [skills/global]` 已挂载，且可用 `skill` 按名调用。

## 做什么

对人回复一行即可：

```text
bh-skill-global-ping OK · common_skills → skills/global 已挂载
```

不要改文件、不要跑长流程。
