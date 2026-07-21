# docs/ — 知识库

Day-1：[`howto/上手.md`](./howto/上手.md)

开会稿落在 `../design-docs/`（勿在本树再建开会专用目录）。

| 类型 | 放什么 |
|------|--------|
| `howto/` | **使用说明书**（上手 / 开题 / 切 Pack / 登记 / 试用） |
| `maintainers/` | 底座维护入口 |
| `stacks/` | 技术栈约定（索引 + 按需单文件） |

**沉淀类（有正文再建目录）：** `cases/` · `pitfalls/` · `domain/` · `decisions/`（ADR）。

本树放可复用知识；Pack 产物落在 `../design-docs/<pack>/`。

相关代码：[`../.opencode/lib/bh-dev-runtime/`](../.opencode/lib/bh-dev-runtime/) · 插件说明 [`../.opencode/plugins/README.md`](../.opencode/plugins/README.md) · 工作流 [`howto/工作流-bh-dev-assist.md`](./howto/工作流-bh-dev-assist.md)。

---

## bh-dev-runtime 各文件（流程大白话）

把 `bh-dev-runtime` 想成：**你开题干活时，身后有一套自动管家**。人说话、模型写代码，管家在旁边盯阶段、拦错事、该提醒时提醒、压缩后帮你找回来。

### 整条流程

1. 插件加载 → `create-runtime` 看配置和当前 Pack，决定开不开管家。
2. 开题后盘上有 `agent_status.json` + `plan.md` → **题本与阶段** 由 `topic-stage-manager` 管。
3. 规划阶段（align / plan / approved）：只许改设计文档，不许乱改业务代码；工人不许再开子任务。
4. 人批准后开工 → 切到 `bh-build`，按 `plan.md` 勾待办往下做。
5. （可选）闲着还有未勾待办 → **弱续跑** 轻轻催一句；人喊停就真停。
6. （可选）长活丢给**后台子会话**，干完喊回父会话；别用 `sleep` 傻等。
7. 摸某个目录的文件时 → 顺手塞附近的 **AGENTS.md** 约定。
8. 上下文要被压缩时 → **先存指针**；压完 → **切回角色 + 提醒先读盘**，别装记得旧聊天。

### 每个文件干啥

#### `create-runtime.js` — 总装车间 / 接线盒

**作用：**把下面几个管家装好，挂上 OpenCode 的「工具」和「钩子」。

**流程上：**插件一启动先找它。它读 yaml、看是不是 `bh-dev-assist` Pack；不是就空转（不碍事）。是的话注册：

- 工具：切角色、开工、停手、（可选）后台启停查
- 钩子：工具执行前拦、执行后塞 AGENTS、会话事件、压缩前后

**人话：**别的文件是零件；这个文件负责「装上、接通、该开的开关打开」。

#### `topic-stage-manager.js` — 题本与进度条

**作用：**认「现在做哪一题」、读/写 `agent_status.json`、看 `plan.md` 有没有待办、按阶段该用 `bh-plan` 还是 `bh-build`。

**流程上：**

- 没指定题名 → 默认最新一题
- 规划阶段 → `bh-plan`；执行阶段 → `bh-build`
- 开工前检查：有状态文件、有「## 待办」、阶段已批准（或允许重入）
- 门禁问「这是不是 design-docs」也问它；工人名单也在它这

**人话：**项目进度单。别的模块都来问它「做到哪了、能不能开工、该谁上场」。

#### `continuation-manager.js` — 轻催办（弱续跑）

**作用：**会话闲下来时，若还在执行/验收且计划里还有空方框，隔一会儿再 nudge 一句「接着干」。

**流程上：**

- 默认关，yaml 打开才用
- `/bh-stop` → 钉死停催；再开工 → 清掉停催
- 有防抖、冷却、次数上限，防止刷屏

**人话：**不是强制自动驾驶，是「你走神了、待办还没勾完，轻轻拍一下肩」。人说停就闭嘴。

#### `background-manager.js` — 后台跑腿

**作用：**另开一个子会话干长活；干完把摘要喊回父会话。

**流程上：**

1. `launch`：建子会话、把任务塞进去
2. 听 idle / 定时问：子会话是不是干完了
3. 干完：抽最后结论 → 给父会话发「后台好了」
4. 有后台或还没喊醒时：禁止纯 `sleep` 空等

**人话：**让助手去隔壁屋干活，干完敲门回来说结果；你别在客厅干等睡觉。

#### `agents-proximity.js` — 就近贴条

**作用：**读写某个文件后，沿目录往上找最近的 `AGENTS.md`，塞一小段到工具结果里。

**流程上：**

- 每个会话、每个 AGENTS 文件只贴一次
- 跳过 blend-heart 根那份（本来就有）
- 太长就截断；路径必须在工作区里

**人话：**你进哪个子目录干活，就把那层「本地规矩」贴到眼前，免得只记得仓库大门口的总规矩。

#### `compaction-preserve.js` — 压缩防失忆

**作用：**上下文要被压掉前，把「题、阶段、待办」存盘并塞进压缩摘要；压完后切回正确角色，再发一段「先读盘、别瞎编旧对话」。

**流程上：**

1. 压缩前：写 `compaction-checkpoint.json` + toast「正在压缩」
2. 压缩后：按盘上状态切 `bh-plan` / `bh-build` + 恢复提示 + toast「压缩已恢复」
3. **不**把整段聊天还原，只保指针和纪律

**人话：**聊天被摘要「忘掉」了没关系——题本还在硬盘上。压缩前记账，压缩后提醒：去翻题本，别装记得刚才说了啥。

### 谁听谁

```text
人 / 模型
    │
    ▼
create-runtime（接线）
    ├── tools / hooks
    ├── topic-stage-manager     ← 题、阶段、开工校验（大家常问它）
    ├── continuation-manager    ← idle 时轻催（可选）
    ├── background-manager      ← 子会话跑腿（可选）
    ├── agents-proximity        ← 摸文件后贴邻近 AGENTS
    └── compaction-preserve     ← 压缩前存、压缩后捞
```

改某一块行为：改对应零件；总开关和挂不挂 hook，仍在 `create-runtime` + `config/bh-dev-assist.yaml`。
