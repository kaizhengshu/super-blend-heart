# 系统级调用关系（systems-graph）

## 结论

| 问题 | 答案 |
|------|------|
| 要用户配置吗？ | **要。** 系统级关系以配置为真源。 |
| 能自动扫吗？ | **可以作辅助**，结果须人确认后写回配置。 |
| 真源文件 | `config/systems-graph.md`（边表为 SSOT；同文件 Mermaid 为视图） |
| 节点文件 | `config/project_map.md`（本机系统ID + 路径；勿提交） |
| 表达什么 | **系统间调用关系**（edge：from → to + protocol/contract） |

## 为什么不用纯自动扫描当真源

1. 系统级要的是架构事实（谁依赖谁、什么协议），不是依赖树噪声。  
2. HTTP/Dubbo/消息常有动态调用，扫描易漏或误报。  
3. 多人协作需要稳定、可评审的关系图。  

## 维护流程

```
改代码涉及跨系统调用
    → 更新 systems-graph 边表
    → 必要时更新本机 project_map 与仓根 AGENTS.md（非标再改探索指南）
    → design-docs 影响分析引用 edge_id / 系统ID
```

可选（内容期）：扫描工具输出「建议边」→ 人工 Approve → 合并进 `systems-graph.md`。

## Agent 用法

1. 圈系统：本机 `project_map`  
2. 看怎么连：`systems-graph`  
3. 解析路径：`project_map` 表「路径」列  
4. 跨系统改动：启用 `bh-hourly-cross-impact`，边表为输入  

## 边字段约定

| 字段 | 含义 |
|------|------|
| edge_id | 稳定边 ID（kebab） |
| from / to | 系统ID |
| protocol | http / dubbo / mq / grpc / other |
| contract | 路径模式、接口名、topic 等 |
| direction | sync / async |
| note | 人类可读说明 |
