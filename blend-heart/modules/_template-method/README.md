# Method Pack 模板

复制为 `modules/<code>/` 后：

1. 改 `module.yaml`（须 `kind: method_pack` 与 `workflow`）
2. 在 `config/packs.yaml` 登记（`entry` / `output` / `skills` / `route_id`）
3. Agent / 技能落到 `.opencode/` 或 `vendor/`（官方包参考 `bmad` / `superpowers` 的 `source:`）
4. 跑 `bh-doctor`
