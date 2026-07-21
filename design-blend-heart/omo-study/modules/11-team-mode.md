# 11 — Team Mode / mailbox / tmux

## 1. 这块解决什么问题

在「单父 + 后台子任务」之上，提供 **显式多成员团队**：共享邮箱、共享任务表（文件锁认领）、可选 per-member worktree、可选 tmux 多窗格可视化。默认关闭，属实验能力。

## 2. 关键设计

```
team_mode.enabled
    → 注册 12× team_* tools
    → team_create(TeamSpec)
         → lead + members 会话
         → mailbox / tasklist / state 落盘 (~/.omo/teams 或项目 .omo/teams)
         → optional worktrees + tmux panes (opencode attach)
    → 协作：send_message / task_claim / shutdown 握手
    → team_delete 拆除
```

与 background-delegate 关系：

- **delegate-task**：父会话隐式派工、parent-wake 取结果  
- **Team Mode**：多对等成员 + 共享状态；只读顾问类 agent **硬拒**进队（应继续用 delegate）

分层：`packages/team-core`（mailbox/registry/tasklist/worktree/layout 原语）+ `features/team-mode`（OpenCode 适配：tools/hooks/session）+ `tmux-core`。

## 3. 关键实现

### 配置门闩

`team_mode.*`：enabled、tmux_visualization、max_parallel_members(≤8)、max_members、消息/墙钟/回合上限、payload/inbox 字节上限、mailbox 轮询间隔、base_dir。

启动：`create-plugin-module` 校验依赖（git/tmux）、`ensureBaseDirs`；skill `team-mode` 可单独 disable（工具仍可注册，文档有 D-29 警告）。

### 12 工具（`tool-registry-team-tools.ts`）

生命周期：`team_create/delete`、`shutdown_request/approve/reject`  
协作：`team_send_message`、`team_task_*`（create/list/update/get）  
查询：`team_status`、`team_list`

### TeamSpec / 资格

- Member：`subagent_type` 或 `category`（后者走 Junior，prompt 必填）  
- **Eligible**：sisyphus / atlas / sisyphus-junior  
- **Conditional**：hephaestus（需 `teammate: allow`）  
- **Hard-reject**：oracle/librarian/explore/…/prometheus — 不能写 mailbox  

### 存储与边界

- 声明：`~/.omo/teams/{name}/config.json` 或项目 `.omo/teams/`（项目覆盖用户）  
- 运行：state/mailbox/tasklist；task update **文件锁**  
- Bounds：默认 4 并行 / 8 成员、32KB 消息、120min、500 turns/member  

### tmux

`tmux_visualization`：每成员 pane + `opencode attach`；缺 tmux **不阻断**建队；delete/shutdown 收窗。BackgroundManager 对 team session `shouldSkipSession`，避免与 team-layout 双关 pane。

### Hooks / events

team-tool-gating、mailbox/status injector、event-team-handlers（idle wake hint 等）— 仅启用时接线。

## 4. 与 OpenCode 的融合点

| 点 | 方式 |
|----|------|
| 多会话 | client 为 lead/members 建 session |
| 可视化 | tmux + `opencode attach`（需 serve/serverUrl） |
| Tools | 条件注册 `team_*` |
| 权限 | teammate permission；tool-gating hook |
| 落盘 | 项目/用户 `.omo/teams`（非 OpenCode 原生） |

## 5. 对标 blend-heart

| | OmO Team | BH |
|--|----------|-----|
| 多 agent | 显式团队 + 共享 inbox/tasklist | Pack 单会话流程为主 |
| 协调物 | mailbox + 文件锁任务 | topic 文档 / 人工 |
| 隔离 | 可选 worktree | 系统边界靠 AGENTS/路径红线 |
| 默认 | OFF | 无对等 |

**可学**：资格表（谁能进协作面）；共享任务认领锁；墙钟/消息硬顶；可视化与编排解耦（tmux 失败不杀队）。  
**BH 慎用**：公司交付更常要审计与系统边界，Team Mode 烧配额且状态在 `.omo`；若借鉴，优先「共享任务板 + 资格」而非全套 tmux。

## 6. 优质提取

1. **Opt-in + 12 工具面清晰生命周期**  
2. **AGENT_ELIGIBILITY_REGISTRY** — 硬拒只读角色进队  
3. **team-core 抽出** — harness 中立状态原语  
4. **Bounds 全配置化**（成员/字节/时间/回合）  
5. **tmux 失败隔离** — 增强可关，核心可建队  

## 7. 风险 / 不适合直接抄

- 复杂度与竞态面接近另一个产品；BH 短期 ROI 可能低于 Pack 质量。  
- 与 background 双系统并存易让模型选错工具 — 需 prompt/资格引导。  
- 存储布局与 BH `design-docs` 产物根不一致。

## 8. 下一模块带着的问题

OmO 配置 SSOT（oh-my-openagent.jsonc / omo.json）如何加载合并？与 BH packs.yaml 对标点？
