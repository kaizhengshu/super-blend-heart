# 源样例还原：LLM Scheduler（OpenCode SDK 跑批）

> 来源：`C:\Users\xuxin\Desktop\bh_跑批\`（微信截图，共 10 张）  
> 原文档标题：**LLM Scheduler 系统 - 详细设计文档**  
> 还原日期：2026-08-06  
> 说明：本文件只忠实还原样例设计，**不代表** blend-heart 目标方案。

---

## 1. 系统概述

### 1.1 定位

基于 **OpenCode SDK** 的 LLM 定时任务调度系统，含：

1. **定时执行引擎**（进程内 cron）
2. **Web 管理面板**（任务 CRUD / 启停 / 查看结果）

读完原详设后，期望能从零搭出整套工程（引擎 + 后端 + 离线前端）。

### 1.2 核心能力（样例宣称）

| 能力 | 说明 |
|------|------|
| Prompt 定时执行 | 按 cron 表达式触发，向 OpenCode session 发 prompt |
| 可视化管理 | Web 管理多任务 |
| 任务独立配置 | 每任务自有 cron、session 策略、超时等 |
| 本地持久化 | 任务数据落盘：JSON + TXT（非 DB） |

### 1.3 技术栈

| 层级 | 技术 | 版本要求 |
|------|------|----------|
| 运行时 | Node.js | ≥ 18.0.0 |
| 定时引擎 | TypeScript (`.mts`) + tsx | tsx ≥ 4.19.0 |
| 定时库 | croner | ≥ 9.0.0 |
| Web 后端 | Node（`server/index.js`） | — |
| Web 前端 | Vue + Element Plus（本地 `libs/`，可离线） | — |

---

## 2. 项目结构

```text
llm-scheduler/
├── package.json
├── tsconfig.json
├── llm-scheduler.mts          # 定时引擎（核心）
├── server/
│   └── index.js               # Web API
├── frontend/
│   ├── index.html
│   ├── app.js                 # Vue 应用
│   └── libs/                  # 离线静态库
│       ├── vue.global.js
│       ├── element-plus.full.js
│       ├── element-plus-icons.min.js
│       ├── axios.min.js
│       └── theme-chalk/
└── [任务目录]/                  # 运行时按任务生成
    ├── config.json            # 调度配置
    ├── prompt.txt             # LLM 提示词
    ├── result.txt             # 执行结果
    ├── llm_task.log           # 执行日志
    └── .scheduler_state.json  # 运行态
```

任务目录在**首次创建任务时自动创建**。  
引擎进程通过环境变量 `SCHEDULER_TASK_DIR` 指向任务目录；默认 `process.cwd()`。

> 观察：样例是「**一进程 = 一任务目录**」模型；多任务由 Web 后端用**子进程**管理（见 §4）。

---

## 3. 核心模块：定时引擎 `llm-scheduler.mts`

### 3.1 职责

- 读任务目录 `config.json` 获取调度配置
- 初始化 OpenCode SDK 连接（必要时拉起 server）
- 按 cron 定时触发执行
- 管理 session（创建 / 复用 / 销毁）
- 发送 prompt 并等待 LLM 回复
- 写执行结果与日志
- 管理运行时状态（`running` / `idle`）

文档目录还规划了：Session 创建、Prompt 发送、回复文本提取、进程退出处理（截图 TOC 可见，正文未全录入）。

### 3.2 入口 `main`（还原）

启动顺序：

1. `loadConfig()` → `initLogger()` → `loadState()`
2. `initOpencode()` → `{ client, serverClose }`
3. 注册 `SIGTERM` / `SIGINT` / `SIGHUP` → `shutdown`
4. `import("croner").Cron`，`new Cron(config.cron, async () => runTask(client))`
5. 打印下次触发时间
6. `await new Promise(() => {})` **永不 resolve**，进程常驻

**关键设计决策（样例原文）：**

- 启动后**不立即执行**，完全等 cron
- 用永不 resolve 的 Promise 保活
- 任务目录由 `SCHEDULER_TASK_DIR` 指定

### 3.3 配置加载

```text
TASK_DIR = env.SCHEDULER_TASK_DIR || process.cwd()
CONFIG_FILE = TASK_DIR/config.json
```

同步读文件 → `JSON.parse` → `Config`。

`config` 至少包含（从代码片段推断）：

| 字段路径 | 用途 |
|----------|------|
| `cron` | croner 表达式 |
| `opencode.hostname` / `port` / `startupTimeout` | SDK / server |
| `paths.stateFile` / `logFile` / prompt 路径等 | 落盘文件名 |
| session 策略、超时等 | 文档宣称有，截图未展开字段表 |

### 3.4 状态管理

文件：`TASK_DIR/.scheduler_state.json`（或 `config.paths.stateFile`）。

```typescript
interface TaskState {
  status: "idle" | "running";
  lastStart: string | null;   // 北京时间字符串
  lastEnd: string | null;
  lastStatus: string | null;  // "success" | "error" 等
  runCount: number;
  sessionId?: string;
}
```

`saveState()`：`JSON.stringify(taskState, null, 2)` 同步写盘。

### 3.5 日志

文件：`llm_task.log`（或 `config.paths.logFile`）。

- `console.log` + `fs.appendFileSync`
- 时间戳强制 `Asia/Shanghai`（`toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })`）

### 3.6 OpenCode SDK 初始化

```text
initOpencode():
  1. isPortListening(hostname, port)
  2. try sdk.createOpencode({ hostname, port, timeout: startupTimeout })
  3. catch：若端口已在听 → WARN 后直连（fallback）
  return { client, serverClose }
```

要点：

- **可复用已有 OpenCode server**（端口占用时不硬起第二份）
- SDK 启动失败但端口通 → 降级直连
- 返回 `serverClose` 供 shutdown 清理

### 3.7 任务执行流程 `runTask`（部分还原）

1. **防重叠**：`status === running` → 跳过本次 tick，打日志
2. 置 `running`，写 `lastStart`，`saveState()`
3. 读 `prompt.txt`；空则错误处理
4. `try`：按 **session 策略**决定创建 / 复用（后续正文截图未覆盖完整）
5. （推断，TOC 有）发 prompt → 抽回复文本 → 写 `result.txt` → 更新 `lastStatus` / `runCount` → 回 `idle`

---

## 4. Web 后端 `server/index.js`（TOC 级）

截图仅见目录，职责规划：

| 小节 | 主题 |
|------|------|
| 3.2.1 | 模块职责 |
| 3.2.2 | 基本配置 |
| 3.2.3 | **子进程管理**（每任务一个引擎进程） |
| 3.2.4 | 任务目录扫描 |
| 3.2.5 | 任务信息读取 |
| 3.2.6 | 创建任务 |

推断架构：

```text
浏览器 (Vue)
    ↓ HTTP
server/index.js  ——扫描/读写任务目录——→  多任务目录
    ↓ spawn
llm-scheduler.mts × N（每任务一进程，SCHEDULER_TASK_DIR=该目录）
    ↓ OpenCode SDK
OpenCode server（共享或按配置）
```

---

## 5. 数据面小结（样例）

| 产物 | 格式 | 真相含义 |
|------|------|----------|
| `config.json` | JSON | 调度与 OpenCode 连接配置 |
| `prompt.txt` | 文本 | 本任务唯一「业务输入」 |
| `result.txt` | 文本 | 最近一次模型输出 |
| `llm_task.log` | 追加文本 | 运行日志 |
| `.scheduler_state.json` | JSON | idle/running、次数、sessionId |

**没有：** 作业注册表、装载契约、Pack、投递声明、跑史索引、多租户/多系统、workflow 续跑。

---

## 6. 样例隐含架构图

```text
Web 管理台 (Vue + Element Plus, 离线 libs)
        │ REST
        ▼
server/index.js
  · 任务目录 CRUD / 扫描
  · 子进程生命周期（启停引擎）
        │ spawn × N
        ▼
llm-scheduler.mts（单任务）
  loadConfig → initOpencode → Cron → runTask loop
  防重叠 · session 策略 · 写 result/log/state
        │ SDK createOpencode / client
        ▼
OpenCode server + LLM session
```

---

## 7. 截图覆盖范围 / 缺口

| 已覆盖 | 未覆盖（TOC 有或宣称有，正文未拍全） |
|--------|--------------------------------------|
| 概述、技术栈、目录树 | Session 创建细节、复用/销毁策略字段 |
| main / loadConfig / state / logger | Prompt 发送 API、回复文本提取 |
| initOpencode 端口探测+fallback | 进程退出 `shutdown` 完整逻辑 |
| runTask 前半（防重叠+读 prompt） | config.json 完整 schema |
| Web 后端 TOC | API 路由表、前端页面与字段 |
| — | 超时、重试、告警、鉴权、多机 |

还原以截图为准；缺段不臆造实现细节。
