# 新增 hourly skill（接入模拟）

> 场景：公司自建、**按需启用**、与系统地图或规范配套的技能。  
> 示例：已有 `skills/hourly/cross-impact/`。

## 1. 判定

| 问题 | hourly | 否 → |
|------|--------|------|
| 几乎每个会话都要用？ | 否 | 考虑 `skills/global/` |
| 整包方法论多 skill？ | 否 | 走 [新增-Pack.md](./新增-Pack.md) + `skills/pack/` |
| 仅特定场景显式启用？ | 是 | 继续 |

## 2. 创建正文

```text
skills/hourly/<name>/
  SKILL.md          # 必需
  README.md         # 可选
```

- Skill ID：`bh-hourly-<name>`（见 [`standards/platform/naming.md`](../../standards/platform/naming.md)）
- 步骤写清：输入 · 输出 · 何时停止

## 3. 命令入口（可选）

若希望斜杠命令触发，可在 `.opencode/commands/bh-hourly-<name>.md` 写短指引 → Agent `read` `skills/hourly/<name>/SKILL.md`。  
现有 hourly（cross-impact、diagram-design）**也可**只靠对话显式启用 + doc-index `when`，不强制建 command。

## 4. 登记 doc-index（与地图/规范配套时）

- **跨 Pack 必备** → [`registry/doc-index.yaml`](../../registry/doc-index.yaml)  
- **跟某 Pack 工作流绑定**（如 cross-impact 跟 bh-dev-assist）→ [`packs/<pack>/doc-index.yaml`](../../packs/)

示例（bh-dev-assist）：

```yaml
# packs/bh-dev-assist/doc-index.yaml
entries:
  bh-hourly-<name>:
    summary: 一句话
    path: skills/hourly/<name>/SKILL.md
    when: 何时才 read
    kind: hourly
```

**不进 INDEX：** vendor 薄包装、纯试用、不进默认流程的工具向技能。

## 5. 验证

```bash
node tools/bh-doctor/index.mjs --catalog   # 新 id 出现
node tools/bh-doctor/index.mjs --json
```

开题选 `1` → `@bh-dev-assist`，声明 INDEX id+summary，按 `when` 触发 skill。

## 6. 检查清单

- [ ] 检索序已跑（[`co-building.md`](../../standards/platform/co-building.md)）
- [ ] 未与 Pack 内 skill 重名冲突
- [ ] 未挂进 `registry/packs.yaml`（hourly 不是 Pack 树）
- [ ] doctor 绿
