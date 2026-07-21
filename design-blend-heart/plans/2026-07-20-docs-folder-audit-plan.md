# docs/ 目录审计与收敛计划

> **For agentic workers:** 按任务勾选执行；先删空目录与无正文占位，再改引用与 README。

**Goal:** 核对 `blend-heart/docs/` 每个文件夹的作用、引用、存在必要与结构合理性；空目录删除；占位与错位文档收敛，符合「索引 + 按需单文件 / 有正文再落盘」知识库规范。

**Architecture:** `docs/` 只放**可复用知识与操作手册**；契约在 `standards/`；设计记忆在 `design-blend-heart/`；验收真源在 `test-blend-heart/`；Pack 产物在 `design-docs/`。空槽位用索引表「首篇再建」声明，不预建空目录。

**Tech Stack:** Markdown 知识树；引用面：`README` / `howto` / `standards/platform/co-building.md` / `lessons-reflux.md` / `base-index.yaml`

## Global Constraints

- 不恢复已删的 `docs/architecture/`、`docs/介绍.md`
- 不新建无正文的 `frontend/` / `mobile/` 等预留空目录
- 有内容的 howto / ops 登记 / stacks/java 索引模式保留
- 改路径后跑 `node plugin/tools/bh-doctor/index.mjs`

---

## 审计结论总表（现状 2026-07-20）

| 目录 | 文件数 | 作用（设计意图） | 主要引用 | 存在必要 | 设计是否合理 | 建议 |
|------|--------|------------------|----------|----------|--------------|------|
| `howto/` | 9 | 人怎么用底座（Day1、切 Pack、试用） | README、modules、pack-routing、Day1 | **必须留** | 合理；有指针型 howto（共建/默认工作流）可接受 | **保留**；可选合并纯指针文 |
| `maintainers/` | 1 | 改底座时的地图入口 | 根 README、AGENTS 迁出、maintenance | **必须留** | 合理（与会话红线分离） | **保留** |
| `ops/` | 3 | 接入/运维操作 | Day1、co-building、biz-agents-template | **部分留** | `登记新业务系统` 合理；`验收体系计划` **错位** | **保留登记**；验收文迁出或改指针 |
| `stacks/` | 1+java/8 | 公司技术栈约定（INDEX+单文件） | base-index `cap-java-backend`、modules/java | **必须留** | 已对齐地图式按需读 | **保留**；父 README 勿预建空子目录 |
| `cases/` | 1（仅 README） | 实战案例沉淀 | co-building、历史 CHANGELOG | **暂无必要** | 空壳占位违背「有正文再落盘」 | **删目录**；索引写「首篇再建」 |
| `pitfalls/` | 0 | 踩坑回流 | co-building、lessons-reflux | **暂无必要** | 空目录无价值 | **删目录**；回流文改「首篇再建」 |
| `domain/` | 0 | 领域知识 | co-building、docs/README 表 | **暂无必要** | 空目录 | **删目录**；README/共建表改「首篇再建」 |
| `decisions/` | 0 | ADR | docs/README 表 | **暂无必要** | 空目录；ADR 也可进 design-blend-heart | **删目录**；需要时再建或指到 design-blend-heart |

### 规范对齐（知识库最佳实践）

| 原则 | 本仓落法 |
|------|----------|
| 有正文再建目录 | 删除零文件 / 仅 README 占位目录 |
| 教程 vs 契约分离 | howto=教程；standards=契约；勿把验收计划当 ops 手册 |
| 索引 + 按需加载 | stacks/java 已示范；cases/pitfalls 首篇起同样用 README 表 |
| 单一真源 | 验收方法论 → `test-blend-heart/docs/测试体系.md`；勿在 docs/ops 保留长计划正文 |
| Diátaxis 粗分 | howto≈tutorials；stacks/domain≈reference；cases/pitfalls≈explanation/experience；maintainers/ops≈how-to for operators |

---

## 文件级备注

### 保留且健康

- `howto/新人Day1.md`、`切换-Method-Pack.md`、`开题与续跑-topic.md`、三个 `试用-*.md`
- `maintainers/底座维护.md`
- `ops/登记新业务系统.md`
- `stacks/java/*`（README 索引 + 主题单文件）

### 建议收敛（非空但可瘦）

| 文件 | 问题 | 建议 |
|------|------|------|
| `howto/共建-贡献能力.md` | 几乎纯指针 → co-building | **保留指针**（新人入口）或并入 Day1「以后再读」一行后删除 |
| `howto/默认工作流-bh-dev-assist.md` | 指针 → workflow-outline | **保留**（config/modules 多处引用） |
| `ops/验收体系计划.md` | 自承真源已迁 test-blend-heart；长文在 docs 易误导 | **改为 10 行指针**指向 `test-blend-heart/docs/测试体系.md`，或整篇迁 `design-blend-heart/plans/` 后删 |
| `ops/README.md` | 表未列验收文 | 随验收文处理更新 |
| `cases/README.md` | 占位无案例（CHANGELOG 曾有案例已不在） | 随目录删除 |
| `stacks/README.md` | 预留 frontend/mobile 文字 OK | **不要**创建空目录 |

---

## Task 1: 删除空目录与无正文占位

**Files:**
- Delete: `docs/decisions/`、`docs/domain/`、`docs/pitfalls/`（空）
- Delete: `docs/cases/`（仅占位 README）

- [x] 删除上述四个目录（含 cases/README）
- [x] `git status` 确认无残留空路径依赖

## Task 2: 更新索引与共建/回流引用

**Files:**
- Modify: `docs/README.md`
- Modify: `standards/platform/co-building.md`
- Modify: `standards/dev/lessons-reflux.md`
- Modify: `docs/cases` 相关链接（若有）

- [x] `docs/README.md` 类型表：去掉空槽，改为「沉淀类：首篇案例/踩坑/领域/ADR 再建对应目录」一行说明
- [x] co-building 检索序与贡献表：路径改为「`docs/cases|pitfalls|domain`（有正文时）」或「首篇落盘再建」
- [x] lessons-reflux：踩坑落点改为「`docs/pitfalls/`（目录不存在则首篇创建）」

## Task 3: 收敛 `ops/验收体系计划.md`

**Files:**
- Modify or Move: `docs/ops/验收体系计划.md`
- Modify: `docs/ops/README.md`
- Optional: `design-blend-heart/plans/` 或仅留指针

- [x] 推荐：**整篇改为短指针**（≤15 行）→ `test-blend-heart/docs/测试体系.md` + 夹具 README
- [x] 若需保留阶段备忘：移到 `design-blend-heart/plans/2026-07-xx-验收体系备忘.md`，docs 只留指针（本轮仅短指针，未迁备忘）
- [x] 更新 ops/README 表格

## Task 4: （可选）howto 指针文再瘦

- [ ] 评估 `共建-贡献能力.md`：若 Day1 已链 co-building，可删指针文并改引用
- [ ] **默认不做**：除非引用面已清完

## Task 5: 验证

- [x] `rg "docs/(cases|pitfalls|domain|decisions)" blend-heart --glob '!vendor/**' --glob '!CHANGELOG.md'`
- [x] `node plugin/tools/bh-doctor/index.mjs`
- [x] CHANGELOG Unreleased 记 Removed/Changed

---

## 执行后目标树

```
docs/
  README.md                 # 类型索引 +「沉淀类首篇再建」
  howto/                    # 保留
  maintainers/              # 保留
  ops/                      # 登记 +（短）验收指针
  stacks/
    README.md
    java/                   # 索引 + 单文件
```

无 `cases/` `pitfalls/` `domain/` `decisions/` 直至首篇正文 PR 再建。

---

## 风险

| 风险 | 缓解 |
|------|------|
| 共建文档仍写绝对路径导致 404 | Task 2 同步改措辞 |
| 有人本地还记着旧案例路径 | CHANGELOG 说明；案例已不在树内 |
| 验收计划被外部书签 | 指针文件保留原路径一段时间 |
