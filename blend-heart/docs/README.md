# BH 文档入口

本目录面向使用者和维护者。操作说明按 2026-09-20 工作区代码核对；发布记录单独标注历史范围，不代表当前版本已发布。

| 需求 | 入口 |
| --- | --- |
| 首次使用、控制台入口 | [上手](howto/上手.md) |
| 新建题目、续跑、契约检查 | [开题与续跑](howto/开题与续跑.md) |
| 选择工作方法 | [切换 Pack](howto/切换-Pack.md) |
| 登记业务仓 | [登记业务系统](howto/登记-业务系统.md) |
| 升级、打包、处理冲突 | [底座更新与分发](howto/底座更新与分发.md) |
| 公司通知服务接入 / 本地消息写入 | [服务接口](howto/消息推送接口-同事开发版.md) / [本地接口](howto/消息推送接口开发模板.md) |
| 维护底座、扩展能力 | [维护地图](maintainers/底座维护.md) |
| 技术栈核对 | [技术栈索引](stacks/README.md) |
| 历史变更 | [发布说明](releases/README.md) |

## 当前事实与目录边界

- 当前注册 Pack：`chat`、`superpowers`、`mattpocock`。入口和菜单号看 [注册表](../registry/packs.yaml)，入口技能、Agent、产物根看各 Pack 的 `pack.yaml`。
- Pack 按题目和会话绑定；不再通过全局 `active_pack` 切换。
- 业务路径来自用户目录 `%USERPROFILE%\.config\blend-heart\project_map.md`。仓库 [示例](../config/project_map.example.md) 不是本机业务路径真源。
- 新任务交付文档写到注册 `output` 下的本题目录；业务代码与项目已有文档原位维护。本目录只放底座可复用说明。
- 设计记忆在 [CURRENT](../../design-blend-heart/CURRENT.md) 和相关 specs；历史快照有冲突时须对照当前实现。

新增内容先查本索引，避免重复说明；命令示例默认在 `blend-heart/` 下用 cmd 执行。
