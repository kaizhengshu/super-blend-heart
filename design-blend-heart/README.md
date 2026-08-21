# design-blend-heart

**blend-heart 的长期设计记忆**（底座外）。  
存放：架构决策、规格、实现计划、你的思考与核对清单。  
**不进** OpenCode 会话默认上下文；改造底座时先打开本仓再动 `blend-heart/`。

## 工作区角色

| 路径 | 角色 |
|------|------|
| `blend-heart/` | 运行时底座（只留产品需要的配置/代码/契约） |
| **`design-blend-heart/`** | 设计真源与长期记忆（本目录） |
| `test-blend-heart/` | 验收夹具 + **设计图纸 / 推广图**（见 `docs/design-diagrams/`） |
| `design-docs/` | 任务 topic 产物旁挂（交付输出，非底座设计） |

## 目录约定

```text
design-blend-heart/
  README.md          ← 本说明
  CURRENT.md         ← 当前已落地架构快照（改造前必读）
  specs/             ← Accepted 设计规格
  plans/             ← 实现计划（可已执行完，作审计）
  archive/           ← 被取代的草案 / 过期笔记
  thinking/          ← 你的思考、核对清单、未定稿草稿
  hermes/            ← Hermes Agent 架构参考（源码镜像 + 3 分钟速览）
  omo-study/         ← Oh My OpenAgent 学习笔记
```

## 新开改造会话时

1. 读 [`CURRENT.md`](./CURRENT.md)  
2. 相关 `specs/` 决策  
3. 新想法写入 `thinking/` 或新建 `specs/YYYY-MM-DD-<topic>-design.md`  
4. 再改 `blend-heart/`；**设计文档不要写回 blend-heart**

## 从 `_kai_bh_design` 迁入

原 `blend-heart/_kai_bh_design/` 已清空并迁到本仓 `specs/` · `plans/` · `archive/`。  
历史文内若仍写 `_kai_bh_design/...` 路径，以本仓实际路径为准。
