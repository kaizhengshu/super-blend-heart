# 可脚本化操作（省 token）— 维护者说明

不进 SKILL 正文：避免每次触发多灌一段元说明。Skill 流程里只保留「跑 write / check」。

模型只判「要不要写 / 写什么语义」；**格式、落盘、校验**跑脚本。

| 脚本（拟 / 已有） | 作用 | 省什么 |
|------------------|------|--------|
| `write-topic-progress.mjs` | 按模板整文件写入 `topic-progress.md` | 不手拼字段顺序与标题 |
| `check-topic-progress.mjs` | 校验必填键、短摘要 | 不把验收清单逐条推理 |
| （可选）`resolve-topic-dir.mjs` | 由 `pack_id`+`topic` 解析题目录 | 少读 packs.yaml / 猜路径 |
| （可选）接入 `bh-topic-check` | 确认旁路有 `task-topic.md` | 与契约校验复用 |

**仍必须由模型做：** 读 Pack 真源后的语义摘要（`summary` / `next`）、何时该写/跳过。卡人待拍板写进 `next`/`summary`，无 `needs_human` 字段。

**示例命令（维护者 / 调试用，不进 SKILL 正文）：**

```bash
node skills/hourly/bh-update-topic-progress/scripts/write-topic-progress.mjs \
  --dir ../design-docs/bmad-output/订单超时优化 \
  --summary "PRD/架构已齐；实现做到故事 2/5" \
  --next "从故事 3 继续实现" \
  --native-hint "_bmad-output/planning-artifacts/prds/prd-order-timeout-2026-08-04" \
  --native-hint "_bmad-output/planning-artifacts/prds/prd-order-timeout-2026-08-04/.memlog.md"

node skills/hourly/bh-update-topic-progress/scripts/check-topic-progress.mjs \
  --dir ../design-docs/bmad-output/订单超时优化
```
