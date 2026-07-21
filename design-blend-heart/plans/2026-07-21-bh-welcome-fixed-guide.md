# bh-welcome 固定开题引导 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把开题改成固定 B 流程：问好 → 读 project_map 讲系统 → 配置化 Pack 弹窗（推荐 1）→ 选路切 Agent；钉死 bh-welcome，避免掉进 bh-chat。

**Architecture:** 注入文案与 question 规格由 `bh-route-lib` 从配置生成；`bh-welcome.md` 规定口播与必读；`bh-session-welcome` 负责钉 Agent 与自动开题注入。可选预解析 project_map 表写入 prompt。

**Tech Stack:** OpenCode plugin JS、agent markdown、packs.yaml / project_map.md

**Spec:** `design-blend-heart/specs/2026-07-21-bh-welcome-fixed-guide-design.md`

## Global Constraints

- 系统名单只来自 `config/project_map.md`；Pack 选项只来自 `packs.yaml` ∩ `enabled_packs`
- 禁止未读文件报系统数；禁止开场扮演 bh-chat
- 默认推荐 route `1` / 日常开发；弹窗优先 `question`
- 不改 bh-dev-runtime 门禁；不改 packs 字段语义

---

### Task 1: 解析 project_map 摘要（可选但建议做）

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-route-lib.js`（或旁路若已有 parser）
- Test: 若仓内有 route-lib 测试则补一条；否则手工核对表行

- [ ] 实现 `summarizeProjectMap(root)`：读 `config/project_map.md`，解析 `| 系统 | 路径 | 角色 | 技术栈 |` 行，返回 markdown 表或「未配置」文案
- [ ] `buildRoutePrompt` 注入该摘要，并写明「口播须与此一致；可再 read 核对」

### Task 2: 改 buildRoutePrompt / QuestionSpec 文案

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-route-lib.js`

- [ ] `buildRouteQuestionSpec`：header=`这趟怎么干`；question=`接着上次，或新开一趟。多数人选日常开发。点一下就行。`；options 仍从续跑+packs 生成
- [ ] `buildRoutePrompt`：固定步骤 ①问好 ②读/展示系统 ③question ④ choose_route + switch_agent；去掉「立刻弹窗、不要介绍」的旧语气

### Task 3: 改 bh-welcome.md

**Files:**
- Modify: `blend-heart/.opencode/agents/bh-welcome.md`

- [ ] 写入固定口播与确认句表；强制先 read project_map；Pack 跟配置；禁止 chat 开工口吻

### Task 4: 改 bh-session-welcome 钉 Agent + 注入

**Files:**
- Modify: `blend-heart/.opencode/plugins/bh-session-welcome.js`

- [ ] `ECHO_SYSTEM` / 注入 system 对齐新口径（先系统再 question）
- [ ] 开题完成前持续 pin `bh-welcome`；检测「已引导」关键词含新文案（开题引导、project_map、这趟怎么干）
- [ ] 避免因 active_pack=chat 而用 chat 开场

### Task 5: 冒烟核对

- [ ] 新 session「开始」：先见问好+系统表（或未配置）+ question，不出现「我是 bh-chat」
- [ ] 选 1 后切 bh-dev-assist；续跑 c1 仍可用

---

**Commit:** 仅在用户要求时提交。
