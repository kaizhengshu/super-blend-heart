# 路径约定

所有共享文档、Agent、Skill、Method Pack 中的路径，默认以 **`blend-heart/` 为基准**。

技能目录路径（定时任务 `skillPaths`、`registry/packs.yaml` 的 `common_skills` / `pack_common_skills` / `packs.<id>.skills`）同口径：相对 `blend-heart/` 或绝对路径均可。

**工作区切线（勿混淆）：**

| 目录 | 是什么 |
|------|--------|
| `blend-heart/` | **唯一底座**（本仓） |
| `../design-docs/` | 任务旁挂（非底座；开题题目录挂在此下） |
| `../test-blend-heart/` | **官方验收夹具根**（非底座） |
| 业务仓 | **底座之外**；本机 `project_map` 表「路径」列；**仓根必有 `AGENTS.md`**；`探索指南.md` 仅非标可选（[`biz-repo-agents.md`](./biz-repo-agents.md)） |

## 开题目录（底座可控）

题目录挂靠根取自 [`registry/packs.yaml`](../../registry/packs.yaml) 当前 Pack 的 `output`（**挂靠用**，不是 Pack 正文白名单）：

```text
{packs.yaml → output}/<topic>/
  task-topic.md       ← 底座契约（必须；见 task-frontmatter.md）
  topic-progress.md   ← 底座桥接账本（可选；见 bh-update-topic-progress）
  …                   ← Pack 运行正文：路径由 Pack / 技能 / vendor 自定，本文件不规定
```

| 谁 | 写什么 |
|----|--------|
| blend-heart | 建题 → `task-topic.md`；里程碑被动更新 `topic-progress.md` |
| Pack | 方法论运行与正文产出（底座控不住具体路径） |

续跑：读 `task-topic.md`（认 `pack_id`）→ 若有则读 `topic-progress.md` → 交 Pack。  
同题禁止中途改 `pack_id`；换方法请新开题。

## project_map.md（本机私有）

```bash
cp config/project_map.example.md config/project_map.md
```

表列：`系统 | 路径 | 探索指南`。路径相对 `blend-heart/` 或绝对路径均可。角色与技术栈写在各仓根 `AGENTS.md`。**勿提交**。  
跨系统依赖写在仓根 `AGENTS.md`（或团队知识库），不要靠提交私有 map 对齐全员。

**读写视角防错：** `config/project_map.md` 是相对 `blend-heart/` 的简写。底座内（`blend-heart/` 下）直接写 `config/project_map.md`；从工作区根出发必须写全 `blend-heart/config/project_map.md`，不要在仓库根找 `config/`。

## Agent 交接

写相对路径 + 系统 ID，例如题目录 `../design-docs/<pack-output>/<topic>/` 与涉及的 `system_id`。  
Pack 正文路径以该 Pack / 技能为准，勿假定全在题目录内。

任务契约：[`task-frontmatter.md`](./task-frontmatter.md)。
