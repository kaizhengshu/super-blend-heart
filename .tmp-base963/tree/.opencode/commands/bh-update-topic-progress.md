---
description: 把当前需求进度写进 topic-progress.md（summary / next / native_hint）
---

# /bh-update-topic-progress

把当前需求的进度写进 `topic-progress.md`，方便下一会话或夜间续跑接得上。

## 步骤

1. `read` 本题 `task-topic.md`，确认 `topic` / `pack_id`。
2. 若同目录已有 `topic-progress.md`，先 `read`（保留已有 `native_hint`）。
3. 用脚本落盘并校验：

```bash
node skills/hourly/bh-update-topic-progress/scripts/write-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>" \
  --summary "<一句话现状>" \
  --next "<下一刀>"

node skills/hourly/bh-update-topic-progress/scripts/check-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>"
```

`summary` 写短，`next` 写成可执行动作；细节用 `--native-hint` 指向 spec/plan。
