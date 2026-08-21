---
name: bh-update-topic-progress
description: >
  Use when blend-heart must manage topic resume reads, or when Pack runtime progress
  should be recorded at key moments into topic-progress.md (beside task-topic.md).
  Trigger 续跑读取: 续跑、welcome「c」、继续已有题、问干到哪了/进度/下一刀.
  Trigger 记录: 设计/规格/计划落地、对人分享或交接、阶段或子任务完成、子代理/工人交回、
  收工或卡人待拍板 — even if the user never says topic-progress. Do not use for Pack
  正文 (PRD/故事/spec) or Pack 原生状态文件; do not use for 琐碎改动 or 笔误.
---

# 题进度账本

底座只记**桥接摘要**，方便下一会话接得上。Pack 自有文件才是细节真源——改 Pack「为了同步账本」会制造双源，续跑反而漂。

宿主会经写钩子维护 `native_hint`（文档路径）；本 Skill 负责 `summary` / `next` 语义精修。

## 何时读 / 何时写

| 时机 | 动作 |
|------|------|
| 续跑、welcome「c」、继续已有题、问进度/下一刀 | 先读契约与账本，再交 Pack |
| 设计/规格/计划落地、分享或交接、阶段/子任务完成、子代理交回、收工、卡人待拍板 | 用脚本重写账本（重点 summary/next） |
| 笔误、无阶段变化、只写 Pack 正文、尚无 `task-topic.md` | 不写账本 |

## 续跑

1. `read` 本题 `task-topic.md`（确认 `topic` / `pack_id`）。
2. 若有同目录 `topic-progress.md`，立刻 `read`。
3. 对 `native_hint` 列表（若有）逐条 `read` Pack 材料；冲突以 Pack 为准。
4. 用一两句话对齐现状，再交当前 Pack 入口 skill。
5. 本会话若出现上表「写」时机 → 转「更新」。

## 更新

路径必须是 `task-topic.md` **同目录** 的 `topic-progress.md`。字段形状见 [templates/topic-progress.md](templates/topic-progress.md)。

用脚本落盘与校验（会与已有 `native_hint` 合并，勿故意清空路标）：

```bash
node skills/hourly/bh-update-topic-progress/scripts/write-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>" \
  --summary "<一句话现状>" \
  --next "<下一刀>" \
  [--native-hint "<路径>"]...

node skills/hourly/bh-update-topic-progress/scripts/check-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>"
```

`--native-hint` 可重复；宿主已记的路标会保留。仅在 bash 等旁路产出时补路径。不要把 `pack_id` / `topic` 写入账本。不要改 Pack 原生树或 `task-topic.md` 锁定字段。业务仓改码细节不进 `native_hint`。

## 边界

- 用户只给 Pack 路径、无题契约：说明不在题账上，建议开题；禁止在题外建账本。
- summary/next 保持短；细节用 `native_hint` 指向文档产物。
