# blend-heart — 会话架构说明

> 本文件是 Agent 进仓后的**控制面摘要**：先理解分层与边界，再按需打开单文件。禁止预读整树。

## 1. 定位

`blend-heart` 是团队 AI 的**跨项目开发底座**（运行于 OpenCode）。


| 边界  | 说明                                                                                          |
| --- | ------------------------------------------------------------------------------------------- |
| 本仓  | 方法、约定、Agent/命令、技能挂载                                                                         |
| 业务仓 | 经**系统 ID** 引用；节点与本机路径在 `config/project_map.md`**（本机私有，勿提交）**                                |
| 产物  | 写入当前 Pack 的 `output`（见 `registry/packs.yaml`），默认在 `../design-docs/<pack>/，开题内容强制，pack内容不强制` |


工作区打开本目录。

## 2. 业务真相（改代码前必读）

跨系统设计与改仓，**不以聊天记忆为准**：


| 真源                      | 范围       | 回答什么                                                |
| ----------------------- | -------- | --------------------------------------------------- |
| `config/project_map.md` | **本机私有** | 子系统表：**系统 / 路径 / 探索指南**；角色与技术栈、调用约定在各仓根 `AGENTS.md` |


**纪律：** 只用表里的**系统** ID 定位业务仓；路径只读「路径」列；跨仓先读相关仓根 `AGENTS.md`；一次深读一个系统。

## 3. 分层

```
开题 / 路由          @bh-welcome · registry/packs.yaml · control/pack-load.yaml
        ↓
会话主 Agent         packs.<id>.agent（默认日常：@bh-dev-assist）
        ↓
怎么做（Pack 正文）   packs/<pack>/
业务真相              config/project_map.md（本机）· 仓根 AGENTS.md
题进度账本            题目录 topic-progress.md（summary/next/native_hint；宿主写钩子 + skill）
约定 INDEX            registry/doc-index.yaml ⊕ packs/<pack>/doc-index.yaml → 按 when 再 read path
栈与契约              docs/stacks/ · standards/
平台能力              registry/system-capabilities ⊕ Pack · control/continuation|compaction
定时跑批              control/batch/ · tools/bh-scheduler · bh-batch-runner
观测面                bh-web/（控制台）· bh-agent/（融融）
按需能力              skills/{global,pack,hourly,local} · .opencode/plugins×3
体检                  tools/bh-doctor/
```

- **Pack**：一次会话的方法论与产物边界；**同一 session 不换 Pack**。正文在 `packs/<id>/`（流程、模板、dispatch）。
- **业务真相**：本机节点+路径（`config/project_map.md`）；跨系统关系从仓根 `AGENTS.md` / 代码与按需知识库获取，不以底座内 graph 文件为真源。
- **doc-index**：约定/地图的目录（公共 ⊕ Pack），只声明 `id + summary + when + path`，按需展开。
- **topic-progress**：底座桥接摘要，非 Pack 真源；业务改码路径不进 `native_hint`。
- **vendor/**：上游方法包镜像，只读升级，禁止改正文。
- **结构图：** `../design-blend-heart/show_docs/diagrams/01-base-architecture.html` · 控制台帮助/架构图。



## 4. 默认开发路径（bh-dev-assist）

意图澄清 → 计划（可勾选）→ 批准 → `/bh-start-work` → 按系统执行 → 校验 → 交付

流程真源：`packs/bh-dev-assist/workflow-outline.md`  
共用能力挂载：`packs/bh-dev-assist/system-capabilities.yaml`；弱催办策略见 `control/continuation/`。门禁/开工纪律由提示词约束。

计划与执行必须挂**系统 ID**，并以 §2 的 map + 仓根 `AGENTS.md` 划边界。

## 5. 硬约束（MUST / MUST NOT）

**MUST**

- 需要用户回答问题，有选择项时，使用AskUserQuestion询问
- 跨系统改代码前先读 `project_map` 及本题涉及系统的仓根 `AGENTS.md`。
- 业务仓只认系统 ID；本机路径只认 `project_map` 表的「路径」列。
- 产物只写当前 Pack 的 `output`。
- 需用户选择时用 `question` 弹窗；无弹窗能力再退回文字选项。
- 先按本文定位，再 `read` 单文件；禁止预读整树。

**MUST NOT**

- 修改 `vendor/` 方法包正文。
- 提交 `project_map.md`、密钥、`.env`。



## 6. 能力索引（按关注点）


| 关注点                | 真源                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------ |
| **系统 / 路径 / 探索指南** | `config/project_map.md`（私有；模板 `config/project_map.example.md`）；角色/栈 → 仓根 `AGENTS.md` |
| Pack 定义与挂载         | `registry/packs.yaml`                                                                |
| 开题 / 续跑            | `@bh-welcome` · `docs/howto/开题与续跑.md` · `tools/topic/bh-topic-*.mjs`                 |
| 日常流程               | `@bh-dev-assist` · `packs/bh-dev-assist/`                                            |
| 登记业务系统             | `docs/howto/登记-业务系统.md`                                                              |
| 人用说明               | `docs/howto/`                                                                        |
| 栈约定                | `docs/stacks/<stack>/README.md`（先索引再单文件）                                             |
| 协作与结案契约            | `standards/dev/` · `standards/platform/`                                             |
| 开工 / 交接            | `/bh-start-work` · `/bh-update-topic-progress`                                       |
| 底座体检               | `node tools/bh-doctor/index.mjs`（`--catalog` 列 doc-index）                            |

