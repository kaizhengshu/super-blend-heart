# AGENTS.md 安全红线瘦身 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将根目录 `AGENTS.md` 替换为仅含安全/隔离红线与通用 UX 的短契约（约 10–15 行）。

**Architecture:** 单文件全文替换；开题引导仍由 `bh-session-welcome` 负责，本改不触插件与 Pack 配置。真源规格：`../specs/2026-07-17-agents-md-safety-ux-design.md`。

**Tech Stack:** Markdown only。

## Global Constraints

- 不写必读配置清单、开题步骤、Pack 表、CLI、howto / README 指针、欢迎插件说明。
- 正文须与设计 §4 Target content 一致（可微调标点，不增段落）。
- 无 git 仓时跳过 commit 步骤。

## File map

| File | Responsibility |
|------|----------------|
| `AGENTS.md` | 会话自动加载的 MUST / MUST NOT 短红线（唯一改动面） |
| `../specs/2026-07-17-agents-md-safety-ux-design.md` | 已 Accepted 规格（只读） |

---

### Task 1: Replace root AGENTS.md

**Files:**
- Modify: `AGENTS.md`（全文替换）
- Test: 人工核对（无自动化测试套件覆盖该文件正文）

**Interfaces:**
- Consumes: 设计文档 §4 目标正文
- Produces: 根 `AGENTS.md` 仅含 MUST / MUST NOT

- [ ] **Step 1: 写入目标正文**

将 `AGENTS.md` 全文替换为：

```markdown
# blend-heart

## MUST
- 路径以 `blend-heart/` 为基准；可提交内容禁止个人盘符绝对路径。
- 业务系统只用系统 ID，禁止猜本机路径。
- 同一 session 锁定当前 Pack；禁止中途换 Pack。
- 产物只写入当前 Pack 的 `output`（见 `config/packs.yaml`）。
- 对用户使用简体中文（标识符 / 路径 / 命令可英文）。

## MUST NOT
- 修改 `vendor/` 方法包正文。
- 把业务仓或 `design-docs` 当作底座治理结构来改。
- 提交 `overrides.local.yaml`、密钥或 `.env` 类私密文件。
```

- [ ] **Step 2: 核对验收**

检查：

1. 文件行数约 ≤ 20（含空行/标题）。
2. 不含：`README`、`Day1`、`howto`、`doctor`、`apply-pack-route`、`必读`、Pack 入口表、工作流步骤编号。
3. 含：Pack 锁、`output`、系统 ID、路径基准、`vendor/`、私密文件、简体中文。

- [ ] **Step 3: Commit（若有 git）**

```bash
git add AGENTS.md
git commit -m "docs: slim AGENTS.md to safety and UX red lines"
```

无 `.git` 则跳过并注明。

---

## Spec coverage (self-review)

| Spec requirement | Task |
|------------------|------|
| 仅安全/隔离 + UX | Task 1 Step 1 |
| 10–15 行、无使用说明 | Task 1 Step 2 |
| 不改 welcome / Pack | 无其它任务 |
| 验证清单 §6 | Task 1 Step 2 |
