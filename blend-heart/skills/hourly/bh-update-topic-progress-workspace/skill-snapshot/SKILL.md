---
name: bh-skill-topic-progress
description: >
  在底座需要管理续跑读取时使用，或在 Pack 运行到关键节点需被动记录桥接状态时使用
  （题旁 topic-progress.md）。触发续跑读取：续跑、welcome「c」、继续已有题、问干到哪了/
  进度/下一刀。触发被动记录：Pack 阶段或里程碑刚推进、会话收尾/收工、needs_human 要人
  拍板——即使用户未提 topic-progress 也要用。不要用于写 Pack 正文（PRD/故事/spec）或
  Pack 原生状态文件；不要因琐碎改动或笔误触发。
---

# 题进度账本

续跑用的**平台桥接笔记**。细节真源始终是**当前 Pack** 自有文件。

## 铁律

```
无 task-topic.md 的题目录 → 不写账本
有实质进度变化才写；琐碎改动不写
只写 topic-progress.md；绝不改 Pack 原生树或契约锁定字段
写入必须符合 templates/topic-progress.md（用 scripts 落盘/校验）
```

违反字面即违反精神。

## 流程（按序执行）

### A. 续跑 / 「干到哪了」

1. `read` 本题 `task-topic.md`（契约；确认 `topic` / `pack_id`）。
2. 若同目录存在 `topic-progress.md`，立刻 `read`。
3. 若账本有 `native_hint` 列表（或已知 Pack 路径），逐条 `read` 再摘要。
4. 若当前 Pack 另有原生状态/计划文件，优先读那些再摘要。
5. 用一两句话对齐现状，再交当前 Pack **入口 skill**。
6. 本会话内若进度实质变化 → 转 B；否则结束时勿空写。

### B. 更新账本

**仅当**出现实质变化：阶段/里程碑跳变、目标完成或失败、`needs_human`、会话收尾且有可交接信息。

1. 确认题目录内已有 `task-topic.md`。
2. **用脚本整文件写入**（勿手拼、勿追加长日志；`--native-hint` 可重复）：

```bash
node skills/global/bh-skill-topic-progress/scripts/write-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>" \
  --summary "<一句话现状>" \
  --next "<下一刀>" \
  [--needs-human true] \
  [--native-hint "<路径1>"] \
  [--native-hint "<路径2>"]
```

3. Pack 材料与账本冲突时：**以 Pack 为准**，再跑一次写入脚本改正账本。
4. 写完跑校验：

```bash
node skills/global/bh-skill-topic-progress/scripts/check-topic-progress.mjs \
  --dir "{当前 Pack output}/<topic>"
```

## 跳过写入

| 情况 | 动作 |
|------|------|
| 改笔误 / 调格式 / 阶段未变 | 不碰账本 |
| 用户只给 Pack 路径、无 `task-topic.md` | 说明不在题账上；建议开题；**禁止**在题外建账本 |
| 开题刚初始化、尚无实质进度 | 不建空账本 |
| 要写的是 Pack 正文或原生状态 | 走当前 Pack skill；本 skill 退出 |

## 模板

真源：[templates/topic-progress.md](templates/topic-progress.md)

```markdown
# topic-progress（底座桥接 · 非 Pack 真源）

- updated: YYYY-MM-DD HH:mm
- summary: <一句话现状>
- next: <下一刀从哪接>
- needs_human: false
- native_hint:
  - <相对当前 Pack 真源的路径；可多条>
```

`pack_id` / `topic` **不**写入本文件（以旁路 `task-topic.md` 为准）。无路标时整段省略 `native_hint`。

## 验收

- [ ] `check-topic-progress.mjs` 退出 0
- [ ] 未改 `task-topic.md` frontmatter
- [ ] 未改任何 Pack 原生树或原生状态文件
- [ ] `native_hint` 若有则为列表（可多路径）

## 红旗 — 立刻停下

- 「顺手改一下 Pack 里的进度好同步」→ 停；只改正账本
- 「开题先放个空 topic-progress」→ 停；有实质更新再建
- 「把 Pack 正文全文抄进 summary」→ 停；短 summary + `native_hint` 列表
- 「没有题目录，先写在 Pack 产物旁边」→ 停；先开题
- 「手写 markdown 比跑脚本快」→ 停；仍用 `write-topic-progress.mjs`
