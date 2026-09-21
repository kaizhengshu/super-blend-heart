# 选择与切换 Pack

当前可选项来自 [registry/packs.yaml](../../registry/packs.yaml)，方法内容来自各 Pack 的 `pack.yaml`。

| 菜单号 | Pack | 入口 | 默认产物根（相对底座） |
| --- | --- | --- | --- |
| 0 | chat | `bh-chat` Agent | `../design-docs/chat`；闲聊不自动建题 |
| 3 | superpowers | `using-superpowers`，Agent `bh-superpowers` | `../design-docs/superpowers` |
| 4 | mattpocock | `ask-matt`，Agent `bh-mattpocock` | `../design-docs/mattpocock` |

## 操作

- 新任务：新开会话 → `/bh-start-topic` → 选 Pack → 填任务名。
- 继续任务：`/bh-resume-topic` → 选已有题；按契约的 `pack_id` 恢复方法与进度。
- 换方法：另开题和会话，将交接信息写清楚，不直接改已建立题目的 `pack_id`。

`control/pack-load.yaml` 管理本机 `disabled_packs` 等装载开关；全局 `active_pack` 已取消。装载交接文件由运行时维护，不作为手工切换入口。禁用列表用于开题选择，不能当作停止已有任务的开关。

## 怎么选

- 直接问答或小改：chat。
- 需要先讨论设计、写计划再分步执行：Superpowers，见 [Pack 说明](../../packs/superpowers/README.md)。
- 需要按问题组合调研、规格、TDD、排错和审查技能：Matt Pocock，见 [Pack 说明](../../packs/mattpocock/README.md)。

可用入口以当前注册表为准；旧题或旧说明不代表对应 Pack 仍可使用。

新生成的规格、计划、报告都归本题目录，例如 `../design-docs/superpowers/题名/specs/`。按需技能不是独立 Pack，其文档产物也遵循当前题目录约定。
