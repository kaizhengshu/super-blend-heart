# 业务仓 AGENTS.md 模板

复制到**业务仓根目录**为 `AGENTS.md`（OpenCode 默认加载名）。  
登记系统见 `docs/howto/登记-业务系统.md`。路径映射见 `standards/dev/paths.md`。

> harness：~60–120 行**导向图**；缺内容时由 Agent **探查后起草、确认再落盘**（见 `biz-repo-agents.md`）。

```markdown
# <系统名> — Agent 导向图

> 一行职责。**系统ID**：`<id>`

## 栈

| 层 | 技术 |
|----|------|
| 语言 / 框架 | |
| 存储 / 中间件 | （无则写 in-memory / 无） |
| 类型 | 前端 / 后端 / BFF |

## 分层（依赖只向下）

```text
web / views  →  service / api-client  →  domain · repository
```

## 关联

- 上游 / 下游系统ID：（列出；无则写无）
- 关键契约 / 接口：（路径或文档）

## 约定

- 先读本文件再改代码；路径由 blend-heart 用户配置 `%USERPROFILE%\.config\blend-heart\project_map.md` 解析。
- 跨系统先读对方仓根 `AGENTS.md`。  
- （其它仓内约定，一两句）

## 先看哪里


| 任务        | 打开  |
| --------- | --- |
| HTTP/页面入口 |     |
| 核心业务      |     |
| 配置 / 端口   |     |


## 约束

- MUST: 改代码前已读本文件  

## 非标补充（可选）

若本仓非常规：另见根目录 `探索指南.md`（没有则忽略）。
