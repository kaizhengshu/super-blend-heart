# 托管 OpenCode 技能发现与会话加载

## 当前实现与缺口

Pack manifest 的 skills、公共/本机路径和用户 skill-mounts.yaml 经 resolveLoadResult 合并；已开题从 session 映射取 Pack，跑批在发送提示词前绑定 Pack、topic 和额外 skillPaths。skill 工具与 TUI 会话目录使用同一会话解析器。

但 OpenCode 1.18.19 的 skills.paths 是追加项；原生发现器仍扫描全局 OpenCode 配置目录以及 .agents/.claude。SDK app.skills() 真实返回了原生用户技能，证明仅替换会话工具没有剔除发现来源。此接口无 sessionID，不能把它当会话权限列表。

## 实施约定

- 托管进程与交互启动器共用环境准备：单独的 XDG_CONFIG_HOME 与 OPENCODE_DISABLE_EXTERNAL_SKILLS，原生配置扫描根不再指向用户 OpenCode 目录。
- 保留模型/Provider、JSONC 配置合并顺序与原有登录数据；仅投影配置文件，不复制用户 skills；路径型插件、instructions、file 引用保持原来源。生成目录本机私有，Git 与发布包均剔除。
- 用户挂载配置支持 common_skills、pack_common_skills，以及 packs 下按 Pack ID 追加 skills 目录。相对路径以底座为根，绝对路径可用；未提交的字段在 PATCH 时保留。
- 配置路径之外的用户技能默认不可见；显式挂载的目录是用户授权来源。Pack 会话只加载本 Pack、公共路径及该任务显式追加的技能。
- SDK app.skills() 验证宿主发现来源；SDK session.messages() 验证真实工具列表/技能正文位置与跨 Pack 拒绝，不用模型口头自述代替证据。
- 验证开题/续跑、定时 Pack 任务、提示词任务、重启恢复、自定义路径增加/移除。原生 app.skills() 为实例目录，报告时必须与会话可用目录区分。

## 上游依据

- [1.18.19 Skill discovery](https://github.com/anomalyco/opencode/blob/v1.18.19/packages/opencode/src/skill/index.ts)：扫描外部目录、config.directories、skills.paths；缓存是 InstanceState。
- [1.18.19 config paths](https://github.com/anomalyco/opencode/blob/v1.18.19/packages/opencode/src/config/paths.ts)：OPENCODE_CONFIG_DIR 是追加项，不能单独替代 Global.Path.config。

## 2026-09-21 真实 SDK 验收

`live-sdk-skill-mounts.mjs` 经控制台 API 追加实际用户配置（公共路径为绝对路径、Pack 与提示词路径为相对路径），等待后台 cron 调度启动，未用手动触发替代定时首跑。读取 SDK `session.messages()` 中工具记录，确认列表、正文 Base directory、跨 Pack 拒绝。

| 场景 | cron 首跑 | 同 session 续跑 | 结果 |
| --- | --- | --- | --- |
| Superpowers + 独立追加目录 | run-20260921-153209-95d765 | run-20260921-153241-8877b3 | 入口和自定义正文成功；ask-matt 拒绝 |
| Matt + 独立追加目录 | run-20260921-153409-ea543d | run-20260921-153441-467f75 | 入口和自定义正文成功；using-superpowers 拒绝 |
| 提示词 + skillPaths | run-20260921-153509-943952 | run-20260921-153538-a3a192 | 仅公共与显式追加；两个 Pack 及 pack_common 均未出现 |

用户配置原先不存在，验收后保留空配置骨架，测试目录与追加路径已撤下。SDK `app.skills()` 证实原生用户目录已剔除；该接口缓存可能在插件 config 钩子之前建立，刷新后曾仅返回内置 customize-opencode，因此不能据它断言会话技能缺失。上述逐会话加载结果来自真实工具记录。

相关单测通过：用户配置局部保存、非法输入拒绝、Pack 追加/移除、manifest 变更缓存失效、JSONC 配置投影与发布排除、过期刷新地址及 SDK 错误返回；doctor 通过，前端构建通过。

`live-session-skill-isolation.mjs` 使用 SDK 同时跑 Superpowers/Matt，随后真实重启托管进程（服务端口改变），复用原 session 再调用技能；两个方向的交叉调用均拒绝，子会话继承 Superpowers 也通过。测试会话：`ses_f3d1b1bcaffegGUatdAZgn3O3p`、`ses_f3d1b1bc0ffexORWfNq1KXUmDR`。恢复后未依赖旧进程内缓存。

完整向导补测发现第二屏桥接仍使用默认地址和旧 `/prompt` 路径。`bh-session-welcome` 统一接收托管实际地址，并优先调用 `/session/:id/prompt_async`（noReply 用 `/message`），避免旧兼容路由的假成功。

- 完整续跑菜单：Superpowers `ses_f3d1666f9ffeeJljqSS3fcT2F7`、Matt `ses_f3d1635d3ffeX5Kc0NrEqPnVCl`，均完成第一屏 → 选已有任务 → 会话技能目录校验。
- 完整新建菜单：Superpowers `ses_f3d15b0e3ffeC23C7O10sPFRPW`、Matt `ses_f3d1583deffegVz9GcvrzwnaFw`，均完成选 Pack → 系统/题名 → 自动创建契约 → 技能目录校验。自身测试题目录已清理。
- `test-host-boot-lib.mjs` 通过。旧 `test-welcome-wizard.mjs` 有一条已过时的 `chat skips wizard` 断言失败；HEAD 早已规定所有 Pack 建题，本次未修改该行为或掩盖该失败。其他该脚本断言通过。
