# AGENTS.md 瘦身设计（安全红线 + UX）

**Status:** Accepted  
**Date:** 2026-07-17  
**Scope:** 仅改根目录 `AGENTS.md`；不改 welcome 插件、Pack、业务仓 AGENTS。

## 1. Context

- `spine` / `manifest` 将根 `AGENTS.md` 标为会话自动加载的 charter。
- 开题「怎么用 / 选 Pack」已由 `bh-session-welcome` 覆盖（空会话引导 → 写 `active_pack` → 挂载 → reload）。
- 进仓必读、阶段流程已由各 Agent / Pack 真源（如 `workflow-outline`、业务仓 `AGENTS.md`）承担。
- 根文件继续写「必读配置 / 上手步骤 / Pack 表 / CLI」会与插件和其它真源重复，且用户已多次标为无关。

## 2. Goal

根 `AGENTS.md` 只保留：

1. **安全 / 隔离硬限制**（防窜轨、猜路径、改错边界）
2. **少量通用体验要求**（对用户简体中文）

全文约 **10–15 行**。不做使用说明书。

## 3. Non-goals

- 不写必读配置清单、开题步骤、Pack 入口表、doctor/CLI、howto / README 指针。
- 不解释欢迎插件（避免与运行时引导双份）。
- 不改会话短红线措辞（原 `docs/architecture/spine.md` 已删；现见 `AGENTS.md` / `docs/maintainers/底座维护.md`，非本设计必做）。
- 不改业务仓 `AGENTS.md` 约定。

## 4. Target content

实现时将 `AGENTS.md` 替换为以下正文（可微调标点，不增段落）：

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

## 5. Division of responsibility

| Concern | Owner |
|---------|--------|
| 开题选 Pack / 挂载 reload | `bh-session-welcome` + `applyPackRoute` / `resolveMount` |
| Pack entry / output / skills | `config/user.yaml` + `config/packs.yaml` |
| 阶段与交付步骤 | Pack 入口 Agent + `modules/*/workflow-outline.md` 等 |
| 进仓栈与命令 | 业务仓根 `AGENTS.md` |
| 会话全程安全 / UX 通约 | **根 `AGENTS.md`（本设计）** |

## 6. Verification

- [ ] 根 `AGENTS.md` ≤ 约 15 行有效内容，无 howto / Day1 / CLI / Pack 表。
- [ ] 含 Pack 锁、产物根、系统 ID、路径基准、vendor、私密文件、简体中文。
- [ ] 空会话开题仍只依赖 welcome（本改不破坏插件）。

## 7. Implementation note

单文件替换即可；无插件 / 配置 schema 变更。无 git 仓时跳过 commit，由维护者稍后纳入版本控制。
