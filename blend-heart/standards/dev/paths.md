# 路径约定

所有共享文档、Agent、Skill、Method Pack 中的路径，默认以 **`blend-heart/` 为基准**。

**工作区切线（勿混淆）：**

| 目录 | 是什么 |
|------|--------|
| `blend-heart/` | **唯一底座**（本仓） |
| `../design-docs/` | 任务旁挂产物（非底座） |
| `../test-blend-heart/` | **官方验收夹具根**（非底座） |
| 业务仓 | **底座之外**；本机 `project_map` 表「路径」列；**仓根必有 `AGENTS.md`**；`探索指南.md` 仅非标可选（[`biz-repo-agents.md`](./biz-repo-agents.md)） |

## 唯一产物根（按当前 Pack）

| 当前 workflow | 唯一落点（相对 blend-heart） |
|---------------|------------------------------|
| **chat** | `../design-docs/chat/<topic>/`（可选） |
| **bh-dev-assist**（默认） | `../design-docs/bh-dev-assist/<topic>/` |
| **bmad** | `../design-docs/bmad-output/<topic>/` |
| **superpowers** | `../design-docs/superpowers/`（topic 子目录；升级 vendor 后可跑 link 脚本） |
| diagram-design（hourly） | `../design-docs/diagrams/` |

每个 topic 目录须有 **`task-topic.md`**（契约；目录名 === frontmatter `topic`）。见 [`task-frontmatter.md`](./task-frontmatter.md)。

跨 Pack 交接：在**目标 Pack 的唯一根**内放摘要拷贝；不要把产物写进另一个 Pack 的目录。

| 其它 | 相对 blend-heart |
|------|------------------|
| 业务仓 | `config/project_map.md` 表「路径」列 |
| 任务旁挂总根 | `../design-docs/` |

禁止在可提交文档里写盘符绝对路径（`project_map.md` 私有文件除外）。

## project_map.md（本机私有）

```bash
cp config/project_map.example.md config/project_map.md
```

表列：`系统 | 路径 | 角色 | 技术栈 | 探索指南`。路径相对 `blend-heart/` 或绝对路径均可。**勿提交**。  
共享拓扑用 [`config/systems-graph.md`](../../config/systems-graph.md)，不要靠提交私有 map 对齐全员。

## Agent 交接

只写相对路径 + 系统ID，例如：`../design-docs/bh-dev-assist/order-filter/design.md`。

任务级覆盖：`standards/dev/task-frontmatter.md`。
