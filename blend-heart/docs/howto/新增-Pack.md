# 新增 Method Pack

独立工作方法、入口和产物根才需要 Pack。单一能力优先 [新增按需技能](新增-hourly-skill.md)。

## 1. 建立内容目录

在 `blend-heart/` 下用 cmd 复制脚手架到未占用目录：

```bat
xcopy packs\_template packs\my-pack\ /E /I
```

修改 README 和所需配置；空的 doc-index 不要保留示例条目。当前脚手架仍需自行补 `pack.yaml`。

## 2. 添加 manifest

创建 `packs/my-pack/pack.yaml`：

```yaml
format_version: 1
id: my-pack
version: 0.1.0
label: 我的方法包
entry: bh-my-pack
entry_type: agent
agent: bh-my-pack
output: ../design-docs/my-pack
skills: []
```

如果入口是技能，设置 `entry_type: skill` 和实际 Skill 名，并将技能目录加到 `skills`。相对路径以底座根解析；可分发配置不要写本机绝对路径。

## 3. 加入注册表

在 [registry/packs.yaml](../../registry/packs.yaml) 现有 `packs` 下增加条目，不覆盖其他 Pack：

```yaml
  my-pack:
    manifest: packs/my-pack/pack.yaml
    route_id: 5
    status: active
```

示例编号 5 使用前仍需确认未占用。当前格式是 `packs_version: 2`；旧内联字段仍有兼容读取，新 Pack 使用 manifest。

## 4. 添加入口与可选能力

- 创建 `.opencode/agents/bh-my-pack.md`，参考现有 Agent 的 frontmatter，只写角色、入口与必要纪律。
- 技能正文放 `skills/pack/my-pack/`；上游镜像经投影接入，不修改 `vendor/`。
- 系统能力用 `system-capabilities.yaml`；压缩和续跑策略按需覆盖。
- `doc-index.yaml` 登记本 Pack 需要按场景读取的文档；全局约定归公共索引。
- `welcome-after.md`、`system-nudge.md` 为可选短说明；`artifact-seed.yaml` 为可选题目种子。

非空 `allow` 数组会限制最终可调用技能，包含 common 在内；若无特殊限制可省略。挂载默认项来自 [skill-mounts.yaml](../../registry/skill-mounts.yaml)，不是新 Pack 的正文。

## 5. 验证

```bat
node verification/scripts/test-topic-output.mjs
node verification/scripts/test-skill-mount-config.mjs
node tools/bh-doctor/index.mjs --json
```

再在新 OpenCode 会话用 `/bh-start-topic` 选择该 Pack，检查入口、实际技能列表、题契约及文档落点。静态检查通过不能替代这一步。

旧 `test-resolve-mount.mjs` 仍硬编码已移除 Pack，且会写真实装载交接；不要将它当作当前安全验收入口。

参考：[Superpowers manifest](../../packs/superpowers/pack.yaml) · [Matt Pocock manifest](../../packs/mattpocock/pack.yaml)。新文档产物必须落到 `output/题名/`，已有业务文件原位修改。
