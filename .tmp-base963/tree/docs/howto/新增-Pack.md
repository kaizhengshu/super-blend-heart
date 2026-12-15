# 新增 Method Pack

> 场景：新的一套「怎么做」（登记层 + 内容层）。  
> 设计：`design-blend-heart/specs/2026-07-28-pack层-登记与内容二分-设计.md`

## 1. 判定

| 问题 | 新 Pack | 否 → |
|------|---------|------|
| 只是单个按需步骤？ | 否 | [新增-hourly-skill.md](./新增-hourly-skill.md) |
| 已有 vendor 整包？ | — | 投影到 `skills/pack/` + 薄接入壳，勿 fork 正文 |
| 需要独立产物根与入口？ | 是 | 继续 |

## 2. 复制内容层脚手架

```bash
cp -r packs/_template packs/<your-pack>
```

编辑 `README.md` · 按需填 `doc-index.yaml` · 改 `system-capabilities.yaml`（加载哪些系统基础能力）· 自用材料进 `references/`（可选）。

有阶段时再加 `workflow-outline.md`；有工人派工再加 `dispatch.yaml`（stages ⊆ outline）。  
选 Pack 后要追加对人说明：复制 `welcome-after.md.example` → `welcome-after.md`，并在 `registry/packs.yaml` 该 Pack（或 `defaults.welcome_after`）指到该文件；设 `welcome_after: false` 可关闭。  
可选 `artifact-seed.yaml` 配置 Pack 产物 seed（锚点注入、状态合并等，见 `packs/bh-dev-assist/artifact-seed.yaml`）。

## 3. 登记层

[`registry/packs.yaml`](../../registry/packs.yaml)：

```yaml
packs:
  <your-pack>:
    label: "开题选项文案"
    entry: <agent-or-skill-id>
    entry_type: agent   # 或 skill
    agent: bh-<your-pack>
    output: ../design-docs/<your-pack>
    skills: []            # 或 [skills/pack/<your-pack>]
    route_id: "4"         # 不与已有冲突
```

若有技能树：

```yaml
    skills:
      - skills/pack/<your-pack>
```

可选 `allow` 是底座**最终**技能白名单（模式列表）。一旦写出，未命中的挂载技能（含 `common_skills`）一律不可调；需要 common / local 时要么把对应名或前缀写进 `allow`，要么**不要写** `allow`（默认：挂载集内全放行）。

## 4. 薄 Agent

```text
.opencode/agents/bh-<your-pack>.md
```

只写角色 / 硬门 / 协议（`[bh-doc-index]`、当前 Pack 装载）；**不要**写死 packs 路径长名单。

系统提示两层（均进 `input.system`，文件不存在则跳过）：

- **全局（全 Pack）**：改 [`registry/system-nudge.md`](../../registry/system-nudge.md)（`packs.yaml` 顶层 `system_nudge`）
- **Pack 叠加（可选）**：复制 `packs/_template/system-nudge.md.example` → `packs/<id>/system-nudge.md`（`defaults.pack_system_nudge`；本 Pack 可 `pack_system_nudge: false`）

长文仍走 Skill / doc-index。

## 5. 用户面

新 Pack 写入 `packs.yaml` 后开题即可见（`disabled_packs` 默认空=全开）。

试验也直接改 `registry/packs.yaml`，用分支 / PR 管控；不要另开本机旁路登记。

## 6. 验证

```bash
node verification/scripts/test-resolve-mount.mjs
node tools/bh-doctor/index.mjs --json
```

OpenCode：`@bh-welcome` → 新 route → 新 session 验证入口。

## 7. 检查清单

- [ ] 内容层必选壳：README · doc-index · system-capabilities.yaml · references/
- [ ] 跨 Pack 纪律进 `registry/system-nudge.md`；本 Pack 特有才加 `packs/<id>/system-nudge.md`
- [ ] 登记层 `packs.yaml` 字段齐全
- [ ] 薄 Agent 已加
- [ ] `output` 登记在 [`registry/packs.yaml`](../../registry/packs.yaml)（题目录挂靠根；Pack 正文路径自定）
- [ ] Pack 隔离见 [`standards/dev/pack-isolation.md`](../../standards/dev/pack-isolation.md)
- [ ] 需要产物 seed 时提供 `artifact-seed.yaml`（可选）
- [ ] doctor 绿

## 参考

| Pack | 形态 |
|------|------|
| bh-dev-assist | 自建流程（outline + dispatch + _template） |
| bmad / superpowers | vendor 薄接入壳 + skills/pack |
| chat | 无阶段空壳 |
