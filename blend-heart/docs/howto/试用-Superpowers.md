# 试用：Superpowers

官方包 **superpowers** v6.1.1（镜像：`vendor/superpowers/`）。  
选型：[`切换-Pack.md`](./切换-Pack.md)。

## 启用

```yaml
# config/user.yaml
active_pack: superpowers
```

或 `@bh-welcome` 回 **`3`** → `@bh-superpowers` → 按 **`using-superpowers`** 推进。  
技能挂载：`bh-pack-skills`（`plugin/hourly-skills/superpowers/`）。  
产物：`../design-docs/superpowers/`。

切回：`active_pack: bh-dev-assist`，**新开 session**。

## 常用技能（Pack 树内）

| 技能目录 | 用途 |
|----------|------|
| `using-superpowers` | 入口纪律 |
| `brainstorming` | 开题澄清 → specs |
| `writing-plans` | 写实现计划 |
| `subagent-driven-development` / `executing-plans` | 按计划执行 |
| `systematic-debugging` | 排错 |

路径根：`plugin/hourly-skills/superpowers/<名>/SKILL.md`。

## 怎么跑

1. brainstorming → `../design-docs/superpowers/specs/`  
2. Approve → writing-plans → `.../plans/`  
3. 执行；改业务仓：系统ID → overrides → 仓根 `AGENTS.md`

接入摘要：[`modules/superpowers/README.md`](../../modules/superpowers/README.md)。
