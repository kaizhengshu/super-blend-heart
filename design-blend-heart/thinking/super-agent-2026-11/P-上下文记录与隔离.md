# P · 上下文记录与隔离：每个大上下文都要有一本账

> 2026-11-23 · 回应「每个大型上下文应该有一个上下文记录，进行隔离进度控制」
> 结论：对，但要把「上下文窗口」和「上下文记录」分开。记录是账本，窗口是工作台。

---

## 1. 先把三个东西分开

| | 是什么 | 生命周期 | 谁写 |
|---|---|---|---|
| **上下文窗口** | 模型这一次实际看到的 token | 一次调用/一轮 | 运行时组装，模型不写 |
| **上下文记录** | 这个任务/节点的持久账本：目标、状态、尝试、证据、决策、检查点 | 跨会话、跨重启 | 控制面（唯一写者） |
| **产物** | 文档、代码、报告、文件 | 长期 | 执行者/人，按写范围 |

**大上下文的“记忆”不应该靠把全部历史塞回窗口，而应该靠记录 + 选择性装载。**

---

## 2. 记录是一棵树，不是一本大账

```text
Mission 记录（根）
├─ Node A 记录（子）
│   └─ Run / Subagent 记录（孙）
├─ Node B 记录
└─ Node C 记录
```

- **Mission 记录**：目标、计划版本、节点状态、预算、开放问题、检查点、事件账本。
- **Node 记录**：目标、Pack、写范围、尝试次数、装载清单、证据、收件箱、检查点。
- **Run / Subagent 记录**：这次执行的 session、日志、token、工具结果。

父记录**只读子记录的报告与证据**，不读完整轨迹。这就是隔离。

---

## 3. 一条记录至少要有这些字段

```json
{
  "contextId": "node:pay-v2/m-impl",
  "parent": "mission:pay-v2",
  "kind": "workflow",
  "goal": "实现兼容层与 API 适配",
  "state": "running",
  "attempts": 1,
  "progress": 42,
  "clock": 185,
  "tokens": 12,
  "writeScope": ["src/**"],
  "loaded": ["task-topic.md", "topic-progress.md", "brief", "pack:mattpocock"],
  "evidence": ["src/pay/compat.ts"],
  "inbox": [],
  "checkpoint": "checkpoints/pay-v2/m-impl.json",
  "parentSees": "report + evidence only"
}
```

关键不是字段多，而是**每个字段都能回答一个控制问题**：

- 现在在哪？`state / progress / clock`
- 试过几次？`attempts`
- 凭什么能做？`writeScope / policyVersion`
- 做了什么？`evidence`
- 在等谁？`inbox`
- 重启从哪继续？`checkpoint`
- 父上下文能看到什么？`parentSees`

---

## 4. 隔离的三条硬规则

1. **父不读子全文**：父只收 `report + evidence`；细节按引用取。
2. **一个上下文一个写者**：Mission 记录只由 Mission 控制面写；Node 记录只由该节点写；产物按写范围。
3. **记录不是聊天记录**：不把 transcript 当账本；窗口可以丢，记录不能丢。

这三条同时解决：上下文污染、重复写、重启丢失、审计困难。

---

## 5. 进度控制：记录驱动，不是 UI 驱动

- 节点状态机：`scheduled → pending → running → awaiting / done / failed`；
- 每次状态变化写事件，更新记录；
- 到点/依赖满足才派工；
- 失败只重置该节点及下游，记录保留 attempt；
- 审批是记录里的 `inbox` 项，不是内存弹窗；
- 重启后从 `checkpoint` 恢复，不重新描述需求。

---

## 6. 落到 BH 应该放哪

| 记录 | 位置 | 说明 |
|---|---|---|
| 题记录 | `design-docs/<pack>/<task_id>/task-topic.md` | 已有契约 |
| 题进度 | 同目录 `topic-progress.md` | 已有，但只有 summary/next/native_hint |
| Mission 记录 | `control/batch/missions/<mission_id>/context.json` | 新增，控制面唯一写 |
| Mission 事件 | 同目录 `events.jsonl` | 追加写，可回放 |
| Mission 检查点 | 同目录 `checkpoints/latest.json` | 恢复用 |
| Node 记录 | `.../nodes/<node_id>.json` | 目标、状态、证据、attempt |
| Run 记录 | `control/batch/runs/<run_id>/` | 已有 |

**不要**把 Mission 记录塞进 `topic-progress.md`：账本只有三个字段，塞六态会污染 Agent 的续跑输入。

---

## 7. Demo 里已经加了什么

- 每个节点详情新增 **「上下文记录（隔离）」**：contextId / parent / 装载清单 / 证据 / 收件箱 / 检查点 / `context.json`。
- Mission 概览新增 **「上下文记录（隔离）」**：根记录、子上下文数、检查点、事件账本、`mission-context.json`。
- 记录由 `Mission.contextRecord(id)` 生成，父记录只暴露子节点的 `state/attempts/tokens/evidence` 摘要。

---

## 8. 还需要你定的三件事

1. **记录粒度**：一个节点一条，还是一个 Run 一条？现在演示是节点一条 + Mission 一条。
2. **上下文装载清单**：要不要把“这次模型实际读了哪些文件/消息”也记下来？（可审计，但成本高）
3. **保留策略**：Mission 记录保留多久？事件账本是否归档？失败节点的记录是否保留？

---

## 9. 一句话

> **上下文窗口可以丢，上下文记录不能丢；父上下文只读报告，不读全文。**
> 记录负责“进度可控”，隔离负责“上下文不污染”，两者是一件事的两面。
