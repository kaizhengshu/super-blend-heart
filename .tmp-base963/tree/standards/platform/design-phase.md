# 设计阶段定义（定标准 · 定规范 · 定架子）

## 阶段目标

把 blend-heart 建成「可长期填充内容、而不必推倒重来」的骨架，支撑：

- 一人对接 10+ 前后端系统  
- 多人协作、会话可交接  
- 向「需求描述进、中间黑盒」演进（当前黑盒档位 L0）

## 本阶段「完成」标准

- [x] 宪章含场景、分层、黑盒档位、路径模型  
- [x] 系统注册用系统ID；本机路径在 `config/project_map.md`  
- [x] 角色流水线与 design-docs 产物契约存在  
- [x] Skill 默认/手动分流约定存在  
- [x] 多人协作规范存在（`collaboration.md`）  
- [x] 命名 / 清单 / 模块化 / 维护契约  
- [x] Method Pack：默认 **bh-dev-assist** + BMAD / Superpowers 可选；`permission.skill` + `skills.paths` 隔离  
- [x] Pack `output`（题目录挂靠）+ `task-frontmatter` + `bh-doctor`  
- [x] 会话规则文件为 OpenCode 默认 **`AGENTS.md`**
- [x] 治理层契约：路由 / 交付审计 / lessons 回流（`standards/dev/delivery-audit.md`、`standards/dev/task-frontmatter.md` 等）  
- [x] 百人共建契约：先搜后建、分层贡献、禁止暗挂（`standards/platform/co-building.md`，v0.8.9）  
- [ ] 试点小队按系统ID + `config/project_map.md` 跑通一次任务交接（内容期验证）  
- [ ] 试点小队按官方 `bmad-help` 跑通一条 BMAD 需求（内容期验证）
## 本阶段刻意不做（留给内容期）

- 厚领域 knowledge / 全面安全红线库  
- L1/L2 全自动圈选与无人值守改码  
- 多 IDE 适配、安装器自动化  
- 把业务规范写到可替代各仓 Lint 的粒度  
- `/bh-<module>-<action>` 命令的 OpenCode 实装（设计期只定命名）  
- Pack **内部**阶段裁剪、doctor 校验 topic（治理接口已定，实现后补）  
- CODEOWNERS / 自动「相似 Skill 查重」机器人（共建契约已定，工具后补）

## 内容补充阶段纪律

1. 优先增量写入 `docs/`、`standards/dev/`（开发约定）或 `standards/platform/`（底座契约）、`tools/` · `skills/`、角色与 Skill 正文。  
2. 非必要不改 `AGENTS.md` 分层表与目录名。  
3. 改路径模型或产物契约视为底座大版本，需全员告知。
