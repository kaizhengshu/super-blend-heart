# bh-welcome 固定开题引导（新人向 · 配置真源）

> 日期：2026-07-21  
> 状态：已实现（见 plan；待新 session 冒烟）  
> 范围：开题欢迎文案与注入逻辑；不改 `bh-dev-runtime` 门禁

## 1. 问题

现状（用户截图）：点「开始」后 `bh-welcome` 常 **interrupted**，会话落到 **bh-chat**，自我介绍成「直接对话干活」，并读 `project_map` / `systems-graph` 像已开工。新人尚未选 Pack，体验像乱入。

目标：固定流程 **B**——问好 → 按配置介绍业务系统 → 按配置列出 Pack（默认推荐日常开发）→ `question` 点选 → 切入口 Agent。全程像真人短句引导，不编造系统/Pack。

## 2. 固定流程（口播口径）

### ① 问好

> 你好。我是 **blend-heart** 的开题引导，先带你选这趟怎么走。

禁止：「还不是写代码的那个」等自我贬低/划界废话。

### ② 业务系统（必须先读再讲）

真源：`config/project_map.md`（系统 / 角色 / 技术栈；路径列本机私有）。  
点名即可：`config/systems-graph.md`（调用边；开题不必展开表）。

口播骨架：

> 我先读一下本机的业务系统表 `config/project_map.md`。  
> （按表列出；无文件/无行则说明还没配，可指向 howto 登记。）  
> 系统之间的调用关系在 `config/systems-graph.md`，后面用得上再看。  
> 我们先定这趟怎么走。

禁止：未读文件就报「认到 N 个」或臆造系统名。

### ③ Pack 能力（必须来自配置）

真源：

| 用途 | 文件 |
|------|------|
| Pack 定义 / label / route_id | `config/packs.yaml` |
| 本机启用哪些 | `config/user.yaml` → `enabled_packs` |
| 默认推荐规则 | `standards/dev/pack-routing.md`（默认推荐 route **`1`** / `bh-dev-assist`，拿不准选它） |

口播骨架：

> 可选路线来自配置（`packs.yaml` + 本机启用列表）。下面按配置列出；多数公司需求选 **日常开发**，拿不准也选它。点一下就好。

`question` 的 options：**不得手写死** 0/1/2/3 文案；用 `buildRouteQuestionSpec`（或等价）从配置 + 续跑列表生成。`label`/`description` 取自 Pack `label` 与续跑进度格式。

弹窗：

- header：`这趟怎么干`
- question：`接着上次，或新开一趟。多数人选日常开发。点一下就行。`

### ④ 点选后

1. `bh_choose_route`（choice = label）  
2. `bh_switch_agent`  
3. 确认句（按选项，短）：

| 类 | 确认句 |
|----|--------|
| 日常开发（1） | 好，走日常开发。我们先把事说清楚、写计划，你点头后再开工。 |
| 聊聊（0） | 好，那就随便聊、小改。事变复杂了再说，我们换条路。 |
| 续跑（c1…） | 好，接着上次那题。我先看一眼进度，再跟你对齐。 |
| BMAD / Superpowers 等 | 好，走这条。步骤按流程带你。 |

## 3. 架构与改动面

```
启动 / 「开始」
  → 钉死主 Agent = bh-welcome（直至选路成功）
  → 注入固定引导正文（含：读 project_map 指令 + Pack question 规格）
  → bh-welcome：read project_map → 口述系统表 → 调 question
  → 用户点选 → bh_choose_route → bh_switch_agent
```

### 改哪些

| 路径 | 改什么 |
|------|--------|
| `.opencode/agents/bh-welcome.md` | 固定流程与口播；强制 read `project_map`；Pack 选项跟配置；禁止扮演 chat 开工 |
| `.opencode/lib/bh-route-lib.js` | `buildRoutePrompt` / `buildRouteQuestionSpec` 文案换成上述口径；可附带「请先 read project_map」步骤；options 仍从 packs/续跑生成 |
| `.opencode/plugins/bh-session-welcome.js` | 自动开题注入与 `ECHO_SYSTEM` 对齐新口径；加强钉 `bh-welcome`，降低 interrupted 后掉进 `bh-chat`；检测「已引导」关键词随新文案更新 |
| （可选）小工具/纯函数 | 解析 `project_map.md` 表行为结构化摘要，供 prompt 注入，减少模型漏读——若做，放 `bh-route-lib` 或旁路 lib，欢迎注入时可预填「已解析系统列表」 |

### 不改

- `bh-dev-runtime` 的 stage / start_work / 写拦截  
- `packs.yaml` 字段语义（只消费，不借机重构）  
- BMAD / Superpowers 方法论正文  

## 4. 行为约束

1. **开题完成前**：主 Agent 保持 `bh-welcome`；禁止用 bh-chat 口吻「你说吧想做什么」当开场。  
2. **配置真源**：系统只出 `project_map`；Pack 只出 `packs.yaml` ∩ `enabled_packs`；推荐理由对齐 `pack-routing.md`。  
3. **优先 `question` 弹窗**；弹不出再请人回数字（后备）。  
4. `active_pack` 在选路前可能是 `chat`（user.yaml 现状）——**不得因此用 chat Agent 做开场**；开场 Agent 固定 `bh-welcome`。  
5. 中途换 Pack：仍要求新开 session（现有约定不变）。

## 5. 验收

- 新 session 点「开始」：先见 ① 口径，再出现来自 `project_map` 的真实系统行（或「未配置」），再弹出 Pack/续跑选项。  
- 选项描述与当前 `packs.yaml` / 启用列表一致；增删 Pack 后无需改死文案。  
- 选 `1` 后切到 `bh-dev-assist`（或配置的 agent），确认句符合 §2.④。  
- 人为打断后再次说话：仍钉在引导或能重推开题，不默默变成 bh-chat 开工旁白。  
- 回归：续跑 `c1…`、`bh_choose_route` / `bh_switch_agent` 链路仍通。

## 6. 风险

- 仅改 Agent 文案不够：插件自动「开始」与 pin 逻辑不加强，仍会 interrupted → chat。须插件 + agent + route prompt 同改。  
- 预解析 `project_map` 若与模型再 read 重复，以「注入摘要 + 允许核对」为准，避免两套数字不一致。

## 7. 非目标

- 不做「先问需求再推荐」主路径（方案 A）；人可在 custom 输入里写需求，但不作为固定第一步。  
- 不做欢迎页可视化 UI（仍用 OpenCode `question`）。
