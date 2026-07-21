# blend-heart — 会话架构说明

> 本文件是 Agent 进仓后的**控制面摘要**：先理解分层与边界，再按需打开单文件。禁止预读整树。

## 1. 定位

`blend-heart` 是团队 AI 的**跨项目开发底座**（运行于 OpenCode）。

| 边界 | 说明 |
|------|------|
| 本仓 | 方法、约定、Agent/命令、技能挂载、共享调用图 |
| 业务仓 | 经**系统 ID** 引用；节点与本机路径在 **`config/project_map.md`（本机私有，勿提交）** |
| 产物 | 写入当前 Pack 的 `output`（见 `config/packs.yaml`），默认在 `../design-docs/<pack>/` |

工作区打开本目录；不把业务仓路径写进可提交内容。

## 2. 业务真相（改代码前必读）

跨系统设计与改仓，**不以聊天记忆为准**：

| 真源 | 范围 | 回答什么 |
|------|------|----------|
| `config/project_map.md` | **本机私有** | 子系统表：**系统 / 路径 / 角色 / 技术栈 / 探索指南**；进仓读仓根 `AGENTS.md` |
| `config/systems-graph.md` | 可共享 | 系统间**调用边**（谁调谁）；按边划改动面与验收范围 |

模板：`config/project_map.example.md` → 复制为 `project_map.md` 后按本机改。

**纪律：** 只用表里的**系统** ID 定位业务仓；路径只读「路径」列；多仓先对 graph；一次深读一个系统。

登记：`docs/howto/登记-业务系统.md`。INDEX：`config/base-index.yaml`。

## 3. 分层

```
开题 / 路由          @bh-welcome · config/packs.yaml
        ↓
会话主 Agent         packs.<id>.agent（默认日常：@bh-dev-assist）
        ↓
怎么做（模块）        modules/<pack>/
业务真相              project_map.md（本机）· systems-graph.md（共享）
约定 INDEX            config/base-index.yaml → 按 when 再 read path
栈与契约              docs/stacks/ · standards/
按需能力              plugin/hourly-skills/ · .opencode/plugins/
体检                  plugin/tools/bh-doctor/
```

- **Pack**：一次会话的方法论与产物边界；**同一 session 不换 Pack**。
- **Module**：该 Pack 的「怎么做」正文（流程、模板）。
- **业务真相**：本机节点+路径（map）与共享调用边（graph）。
- **base-index**：约定/地图的目录，只声明 `id + summary + when + path`，按需展开。
- **vendor/**：上游方法包镜像，只读升级，禁止改正文。

## 4. 默认开发路径（bh-dev-assist）

意图澄清 → 计划（可勾选）→ 批准 → `/bh-start-work` → 按系统执行 → 校验 → 交付

流程真源：`modules/bh-dev-assist/workflow-outline.md`  
能力开关（Goal / 全力干 / Team 等）：`config/bh-dev-assist.yaml`

计划与执行必须挂**系统 ID**，并以 §2 的 map / graph 划边界。

## 5. 硬约束（MUST / MUST NOT）

**MUST**
- 需要用户回答问题，有选择项时，使用AskUserQuestion询问
- 跨系统改代码前先读 `project_map` + `systems-graph`（及本题涉及系统的仓根 `AGENTS.md`）。
- 路径相对 `blend-heart/`；可提交内容禁止个人盘符与本机绝对路径（`project_map.md` 除外）。
- 业务仓只认系统 ID；本机路径只认 `project_map` 表的「路径」列。
- 产物只写当前 Pack 的 `output`。
- 需用户选择时用 `question` 弹窗；无弹窗能力再退回文字选项。
- 先按本文定位，再 `read` 单文件；禁止预读整树。

**MUST NOT**

- 修改 `vendor/` 方法包正文。
- 提交 `project_map.md`、密钥、`.env`。

## 6. 能力索引（按关注点）

| 关注点 | 真源 |
|--------|------|
| **系统 / 路径 / 角色 / 栈** | **`config/project_map.md`**（私有；模板 `project_map.example.md`） |
| **系统调用边** | **`config/systems-graph.md`** |
| Pack 定义与挂载 | `config/packs.yaml` |
| 开题 / 续跑 | `@bh-welcome` · `docs/howto/开题与续跑.md` · `scripts/bh-topic-*.mjs` |
| 日常流程 | `@bh-dev-assist` · `modules/bh-dev-assist/` |
| 登记业务系统 | `docs/howto/登记-业务系统.md` |
| 人用说明 | `docs/howto/` |
| 栈约定 | `docs/stacks/<stack>/README.md`（先索引再单文件） |
| 协作与结案契约 | `standards/dev/` · `standards/platform/` |
| 开工 / 停 / 交接 | `/bh-start-work` · `/bh-stop` · `/bh-handoff` |
| 底座体检 | `node plugin/tools/bh-doctor/index.mjs`（`--catalog` 列 base-index） |

底座维护见 `docs/maintainers/底座维护.md`；共建角色见 `standards/platform/co-building.md`。
