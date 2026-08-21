# Hermes Agent · 3 分钟懂原理

> 真源：[官方 Architecture](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture) · 本仓镜像：`source/`  
> 读完应能回答：**谁调谁、核心在哪、能力怎么装、会话怎么存**

---

## 0. 它是什么（15 秒）

[Nous Research](https://nousresearch.com) 的 **自进化个人 AI Agent**（Python，MIT）。  
同一套「大脑」跑在：终端 CLI、20+ 消息平台网关、IDE（ACP）、定时任务、批跑。  
扩展靠 **skills / plugins / toolset 配置**，核心 `AIAgent` 尽量不动。

---

## 1. 总图：多入口 → 一核心（30 秒）

```text
┌─ 入口（差异停在这里）────────────────────────────────────┐
│  cli.py          gateway/run.py       acp_adapter/          │
│  batch_runner    API Server          Python import          │
└────────────┬───────────────┬────────────────┬──────────────┘
             └───────────────┼────────────────┘
                             ▼
              ┌──────────────────────────────┐
              │  AIAgent  (run_agent.py)      │  ← 唯一主循环
              │  run_conversation()           │
              └──────────────┬───────────────┘
                             │
     ┌───────────────────────┼───────────────────────┐
     ▼                       ▼                       ▼
 prompt_builder        runtime_provider         model_tools
 (组 system prompt)    (选 provider/api_mode)   (工具 schema + 分发)
     │                       │                       │
     └───────────────────────┼───────────────────────┘
                             ▼
                    LLM API ↔ tool_calls 循环
                             │
                             ▼
              hermes_state.py (SQLite + FTS5 会话)
```

**设计铁律（AGENTS.md）**

1. **Prompt 前缀缓存神圣** — 长对话复用同一 system prompt 前缀；中途换 toolset / 改 prompt 会烧钱。  
2. **核心要窄** — 每个 core tool 都会随每次 API 调用发出；新能力优先：CLI 命令 + skill → 插件 → 最后才是新 core tool。

---

## 2. 一轮对话怎么跑（45 秒）

以 CLI 为例（Gateway / Cron 同理，只是入口和回调不同）：

```text
用户输入
  → HermesCLI.process_input()
  → AIAgent.run_conversation()          # 薄转发 → agent/conversation_loop.py
       1. prompt_builder 组装 system prompt（identity / skills / AGENTS.md / memory）
       2. runtime_provider 解析 (provider, model) → api_key + api_mode
       3. model_tools.get_tool_definitions(enabled_toolsets) → 本次可用工具 schema
       4. 调 LLM（chat_completions / codex_responses / anthropic_messages 三模式）
       5. 有 tool_calls → model_tools.handle_function_call() → 写回 messages → 回到 4
       6. 无 tool_calls → 最终回复 → 回调展示 → 写入 SessionDB
```

**关键文件**

| 文件 | 干什么 |
|------|--------|
| `run_agent.py` | `AIAgent` 类；对外 API |
| `agent/conversation_loop.py` | 主循环实现（从 run_agent 抽出） |
| `agent/prompt_builder.py` | system prompt 分层组装 |
| `hermes_cli/runtime_provider.py` | 18+ provider 统一解析 |
| `model_tools.py` | 工具发现 + schema 收集 + dispatch |
| `tools/registry.py` | 中央注册表；各 `tools/*.py` import 时 `register()` |
| `toolsets.py` | 工具分组（~28 组）；按场景启用子集 |
| `hermes_state.py` | SQLite 会话 + FTS5 全文检索 |

---

## 3. 能力从哪来（30 秒）

```text
tools/registry.py          ← 70+ 内置工具，import 时自注册
        ↑
toolsets.py                ← 把工具打包成 toolset（research / messaging / …）
        ↑
hermes_cli/tools_config.py ← hermes tools：按平台/场景开关
        ↑
skills/ + optional-skills/ ← SKILL.md，slash 命令注入上下文
        ↑
plugins/                   ← ~/.hermes/plugins、./.hermes/plugins、pip 入口点
```

**加载链（与 BH 底座 §5.7 同路）**

```text
选功能 / 选平台
  → 按配置过滤 toolset + skills
  → 注入上下文 + 工具 schema
  → 交给 AIAgent 核心
```

工具依赖链（官方文档）：

```text
tools/registry.py  (无依赖)
       ↑
tools/*.py  (各文件 registry.register())
       ↑
model_tools.py  (触发 discover_builtin_tools)
       ↑
run_agent / cli / gateway / batch
```

---

## 4. 其他子系统（各 10 秒）

| 子系统 | 作用 | 入口 |
|--------|------|------|
| **Gateway** | Telegram/Discord/Slack… 长驻进程；消息 → AIAgent → 回平台 | `gateway/run.py` |
| **Session** | 会话 lineage（压缩后父子链）、按平台隔离 | `hermes_state.py`, `gateway/session.py` |
| **Cron** | 自然语言描述定时任务，投递到任意平台 | `cron/` |
| **Plugins** | 注册 tool / hook / CLI 命令 | `hermes_cli/plugins.py` |
| **ACP** | VS Code / Zed / JetBrains IDE 集成 | `acp_adapter/` |
| **Memory** | 跨会话记忆；可插拔 provider | `agent/memory_manager.py`, `plugins/memory/` |

---

## 5. 对 blend-heart 的三条启发（30 秒）

详见 [`modules/18-bh-crosswalk.md`](./modules/18-bh-crosswalk.md) 与 [`../specs/2026-07-23-底座架构-需求讨论.md`](../specs/2026-07-23-底座架构-需求讨论.md)。

| Hermes | 我们的底座 |
|--------|------------|
| 多入口 → 同一 `AIAgent` | 多入口 → **可替换核心槽**（不换登记体系） |
| 平台差异在 CLI/Gateway 适配 | 宿主差异尽量停在 **① 入口** |
| `registry` + `toolsets` 过滤 | **能力登记册** + 按选择装载 |
| SQLite/终端/模型解析在运行时 | **⑤ 协议内核** 只锁团队协议，不照搬实现 |

**不抄**：Hermes 整仓 Python runtime、70+ core tools、Gateway 20 平台、prompt 缓存优化细节。  
**要借**：入口/核心分离、登记式能力加载、窄核心 + 边缘扩展。

---

## 6. 想再深一点（可选）

| 下一步 | 官方章节 |
|--------|----------|
| 主循环细节 | [Agent Loop Internals](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture/agent-loop-internals) |
| Prompt 分层 | [Prompt Assembly](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture/prompt-assembly) |
| 上下文压缩 | [Context Compression](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture/context-compression-and-caching) |
| Gateway | [Gateway Internals](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture/gateway-internals) |

本仓源码路径速查：`source/run_agent.py` · `source/agent/conversation_loop.py` · `source/tools/registry.py`
