# 业务仓 Agent 入口约定

> OpenCode 生产环境：每个业务仓根目录须有 `AGENTS.md`。  
> `探索指南.md`：非常规 / 复杂 / 非标项目的可选补充。

## 进仓必读 / 缺则帮建

本节是协作约定，不依赖名为 `harness-init` 的已安装技能，也不表示运行时会自动创建文档。只做发现 + 写导向图。

| 步骤 | 做什么 |
|------|--------|
| **0 · 探查** | 识别栈、入口、端口、关联系统ID、已有文档 |
| **1 · AGENTS.md** | ~60–120 行导向图（索引）；有则必读 |

### 硬规则

1. 系统ID → 用户配置 `~\.config\blend-heart\project_map.md` 表「路径」列解析本机路径。
2. 根目录已有 `AGENTS.md` → 先读完再改代码。  
3. 根目录没有 `AGENTS.md` → 停住，按模板起草，与人确认后落盘，再改业务代码。  
4. 若存在再读 `探索指南.md`；没有则忽略。  
5. 用系统ID 与 map 解析路径；先读 `AGENTS.md` 再改仓。  
6. 「写 AGENTS / 探查」落在业务仓根，与 Pack 产物树分开。

## 业务仓 `AGENTS.md` 形态

模板：[`biz-agents-template.md`](./biz-agents-template.md)。

- 指针到源码/命令；细节在代码与可选探索指南。  
- 只写探查到的事实（端口、命令、系统ID）。  
- `MUST` / `MUST NOT` / `VERIFY` 写清红线。

## 探索指南（可选）

适用：异构协议、特殊部署、强历史包袱、跨多域聚合等——模板见 [`exploration-guide-template.md`](./exploration-guide-template.md)。  
常规 CRUD / 标准技术栈仓：维护 `AGENTS.md` 即可。
