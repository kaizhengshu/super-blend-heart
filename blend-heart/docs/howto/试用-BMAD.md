# 试用：BMAD

官方投影 **bmad-method v6.10.0**。入口技能：**`bmad-help`**。  
选型：[`切换-Pack.md`](./切换-Pack.md)。

## 启用

`config/user.yaml`：

```yaml
active_pack: bmad
```

或 `@bh-welcome` 回 **`2`** → `@bh-bmad` → 加载 **`bmad-help`**。  
产物：`../design-docs/bmad-output/`。  
改业务仓：系统ID → overrides → 仓根 `AGENTS.md`。

切回：`active_pack: bh-dev-assist`，**新开 topic / session**。

## 装了什么（速查）

| 路径 | 说明 |
|------|------|
| `vendor/_bmad/` | 安装实体 |
| `plugin/hourly-skills/bmad/` | Pack 技能树 |

升级 / 重装 / junction：见 [`modules/bmad/README.md`](../../modules/bmad/README.md)。

用法：进 Pack 后加载 skill **`bmad-help`**，再按推荐调用其它 `bmad-*` 技能（无独立 `/bmad-*` 斜杠命令目录）。
