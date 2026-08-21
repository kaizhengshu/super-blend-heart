# 控制台（运维台）大架子 · 对标调研

> 日期：2026-08-06  
> 诉求：blend-heart 需要**控制面控制台**；先有大架子，**首期内容可只有跑批模块**；后续可挂文档区等。  
> 协议锚点：P8.12「控制面独立运维页」；产品面含文档区（上手→场景）。

---

## 1. 结论（先看）

控制台要拆成两层对标，**不要混成一个仓库问题**：

| 层 | 问题 | 主参考 | 星数（约） | 借什么 |
|----|------|--------|------------|--------|
| **壳 Shell** | 布局、侧栏、路由模块槽、权限、主题 | [vue-vben-admin](https://github.com/vbenjs/vue-vben-admin)（首选）或 [ant-design-pro](https://github.com/ant-design/ant-design-pro) | 33k / 39k | 企业后台架子：侧栏+顶栏+模块路由+空模块占位 |
| **信息架构 IA** | 控制台里有哪些一级入口、跑批长什么样 | [Cronicle WebUI](https://github.com/jhuckaby/Cronicle) + 已签收 P8/文档区规划 | 5.8k | Schedule / History / Job Details；侧栏模块可扩展 |
| **AI 产品台（次）** | 工作区型控制台怎么分区 | [Dify](https://github.com/langgenius/dify) Studio 侧栏分区 | 151k | 「平台控制台 ≠ 聊天窗」的模块分区感 |

**不推荐当架子源：**

| 项目 | 原因 |
|------|------|
| Open WebUI / AnythingLLM | 聊天/工作区产品，Admin 是附庸；硬改成运维台成本高 |
| 桌面 LLM Scheduler 独立 Vue 站 | 只有跑批、无模块槽；会锁死「小站」形态 |
| 整仓引入 Cronicle | UI 老、与 Agent 作业模型不合；只借 IA |

**建议产品形态：**

```text
bh-console（控制面控制台 · 独立进程/入口）
├── Shell：侧栏 + 顶栏 + 模块路由槽（借 Vben/Pro）
├── 模块（首期实现）
│   └── 跑批 Batch     ← Cronicle IA + Hermes/P8 语义
├── 模块（占位，侧栏可见或灰显）
│   ├── 文档 Docs      ← 上手教程 → 场景故事（协议已规划）
│   └── 底座体检       ← 可选挂 bh-doctor 只读
└── 后端 API：只谈控制面契约；不进 OpenCode IDE 内嵌真相
```

首期：**架子完整 + 仅「跑批」可点通**；其它侧栏项可 `coming soon`。

---

## 2. 壳层对标（Admin Framework）

### 2.1 Vue Vben Admin — **壳首选（若走 Vue）**

- https://github.com/vbenjs/vue-vben-admin · ~33.1k★ · MIT  
- Vue3 + Vite + TS + Monorepo；Ant Design Vue / Element Plus / Naive / Shadcn 可选  
- 动态路由、权限、i18n、主题开箱  

**为什么贴 BH：**

- 桌面样例已是 Vue + Element Plus → 团队熟悉度高  
- 「模块 = 路由包」天然对应控制台模块槽  
- 可裁成极瘦壳：删演示页，只留 Layout + 一个 Batch 路由  

**注意：** 整仓很重；实现时宜 **裁剪脚手架**，不要背全量 demo。

### 2.2 Ant Design Pro — **壳备选（若走 React）**

- https://github.com/ant-design/ant-design-pro · ~38.6k★ · MIT  
- 官方企业后台范式：ProLayout、权限路由、CRUD 页型  

**何时选：** 团队更熟 React/Umi；否则优先 Vben（与样例栈一致）。

### 2.3 壳层要固定的最小能力（与具体框架无关）

| 能力 | v1 要求 |
|------|---------|
| Layout | 侧栏 + 内容区；可选顶栏状态（调度器开/关、当前底座路径） |
| Module registry | 侧栏由「模块清单」驱动，非写死三个菜单 |
| Route slots | `/batch/*` 首期；`/docs` `/review` 占位路由可先 501/空页 |
| Auth（可后置） | v1 可本机免登或简单 token；结构预留 |
| API base | 指向控制面 HTTP，不直连 Runner 厂商 SDK |

---

## 3. 信息架构对标（控制台里有什么）

### 3.1 已签收产品意图（底座内）

来自架构纪要：

- 控制面**独立运维页**（不在宿主 IDE 内嵌为真相）  
- v1：作业 CRUD / 启停 / 立即跑 / 最近记录  
- 规划：跑批历史、**文档区**（上手→场景，非协议）

### 3.2 Cronicle WebUI — **跑批模块 IA 主参考**

页结构（可映射为 Batch 子路由）：

| Cronicle | BH 跑批模块建议 |
|----------|-----------------|
| Home（活跃作业 / 即将触发） | 跑批概览 |
| Schedule（事件 CRUD） | 作业列表 / 编辑 |
| History / Job Details | 跑史 / 单次详情 + 日志 |
| Admin（插件、用户…） | **不上提到控制台顶级**；底座配置另议 |

实时日志（Socket）可后置；v1 轮询或静态日志即可。

### 3.3 Dify Studio — **「大台子」分区感（次参考）**

- 侧栏分：应用 / 知识库 / 工具 / 设置…  
- 启发：控制台是 **运维与配置台**，不是第二聊天窗  
- 许可偏特殊 → **只借分区思路，不 fork**

### 3.4 Open WebUI / AnythingLLM — **仅借 Admin 子页清单**

- 高星，但是 **Chat 主产品**  
- 可看其 Admin：用户、模型、用量  
- **不要**当 BH 控制台壳；模块模型反了（聊天为核、运维为边）

---

## 4. 建议的控制台模块地图（架子设计）

```text
侧栏
├── 概览 Overview          （可选 v1：调度状态 + 最近失败）
├── 跑批 Batch             ★ 首期唯一实装
│     ├── 作业
│     ├── 跑史
│     └── （编辑抽屉/页：prompt | workflow）
├── 文档 Docs              ○ 占位（上手 / 场景）
└── 系统 System            ○ 占位（doctor / 版本 / 底座根）
```

**模块契约（架子级，先定接口再填肉）：**

```text
ConsoleModule {
  id: string           // "batch" | "docs" | ...
  title: string
  navOrder: number
  routes: Route[]      // 挂到 Shell
  status: "live" | "placeholder"
  apiPrefix?: string   // "/api/batch"
}
```

跑批模块 `live`；其余 `placeholder` 仍注册进侧栏，避免以后拆站。

---

## 5. 与跑批对标的关系（更新）

| 原先（02） | 更新 |
|------------|------|
| Cronicle = 运维台模块 UX | 仍成立，但是 **Batch 模块内** UX |
| 缺「大架子」参考 | **补 Vben / Ant Design Pro 作 Shell** |
| 样例独立 Vue 站 | 降级为 Batch 页实现参考，**不得**当控制台根 |

完整借轮子栈（控制台视角）：

```text
Shell 布局/路由     ← Vben 或 Ant Design Pro（裁剪）
Batch 页 IA         ← Cronicle
Batch 作业语义      ← Hermes / P8
OpenCode 执行       ← opencode-scheduler + 样例 SDK 细节
```

---

## 6. 落点建议（设计级，未实现）

| 路径设想 | 角色 |
|----------|------|
| `blend-heart/bh-web/`（或日后仓外同名目录） | 控制台**页面源码**（2026-08-06 已定 · 单层 Vite） |
| `tools/bh-console-api/` | 薄 BFF + 托管 `bh-web/dist` |
| 控制面 API（作业表/调度） | 属底座②，bh-web 只消费 HTTP |
| **不进** `.opencode/` 当真相 UI | 与 P8.12 一致 |

**决议：** 前端用单层 `bh-web/`（Vue3 + Element Plus）；不 fork Vben monorepo；布局 IA 仍借 Vben/Cronicle；BFF 仍名 `bh-console-api`。

---

## 7. 壳选型决议

**2026-08-06：选 A — Vue Vben Admin 裁剪**

- 侧栏模块槽 + Batch 首期 live
- Element Plus 变体优先（与样例栈一致）
- 见 DISCUSSION Q4
