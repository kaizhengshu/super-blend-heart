# 会话级 Skill 隔离修复

## 复现与根因

真实托管 OpenCode 中，交接文件为 mattpocock 时，绑定 superpowers 的会话和 bh-superpowers Agent 仍能成功调用 ask-matt。config 钩子没有 sessionID；skills.paths 和 permission.skill 属于实例配置。这个结果证明当前加载链路没有保证会话隔离，不能据此推断 OpenCode 没有会话缓存。会话缓存何时建立、实例重载时是否重建，是需要单独验证的边界。

## 修复契约

- 保留 `skill(name)`，由 Pack 插件提供按会话解析的实现；省略 name 可查询本会话技能目录。
- 目录经会话 Pack → resolveLoadResult 获取；系统提示仅携带该会话技能名称与描述，工具描述不列全局技能。
- 调用时重新解析同一目录，按精确技能名取得文件，不接受任意路径；跨 Pack/未知技能在读取正文前拒绝。
- 无绑定会话走 guide；子会话沿 parentID 继承，限制深度并检测环；不从当前 Agent 或全局交接猜 Pack。
- 公共、本机追加和 Pack 同名优先级遵循 mount；同名技能必须从本会话对应目录读取。
- 跑批显式 skillPaths 持久绑定本次 session，后续全局 runtime-load 覆盖或清除不改变旧会话的技能。
- 原生全局技能目录不再作为送模目录；配置钩子只保留 guide 基线。skill 的执行边界由会话实现与 before 钩子共同校验，而非全局名称白名单。
- 启动配置也必须允许宿主暴露 `skill` 工具；仅在插件 config 钩子改成 allow 不足以保证 Agent 权限缓存同步。技能正文仍由当前会话目录精确校验，Agent 自身显式 deny 保持生效。
- 不修改 vendor，不借此调整旧端口路由。

## 终端 Skills 搜索补充修复

用户实机截图暴露出此前验收遗漏：原生 `/skills` 弹窗调用实例级 `app.skills()`，不携带会话 ID；服务器 `skill` 工具隔离通过并不代表该弹窗正确。终端旧进程也不会因为控制台重启而更新插件。

新增 `.opencode/tui-plugins/bh-session-skills.js`，在 `.opencode/tui.json` 注册。通过终端 keymap 的 `prompt.skills` 命令覆盖原生 Skills 与 `/skills` 入口；每次打开读取当前 route 的 sessionID，复用服务器的会话目录解析，包含子会话和批跑追加技能。选中后仅在草稿追加按名称调用 `skill` 的指令，不提交、不走实例级技能 slash-command。异步解析或选中期间切换会话则丢弃旧结果。

实测 OpenCode 1.18.19 的两个真实终端同时打开用户的 Superpowers 和 Matt 题目：Superpowers 搜索 `super` 显示 `using-superpowers`，搜索 `ask-matt` 无结果；Matt 可找到 `ask-matt`、找不到 `using-superpowers`。再回到 Superpowers 重开搜索仍正确，选中技能成功填入草稿。`test-tui-session-skills.mjs` 覆盖入口注册、Pack 切换、子会话、批跑选择技能及过期弹窗保护。

部署需要退出重开使用该目录的 OpenCode 终端；保留题目和历史会话。新增终端插件不靠托管服务重启加载。

## 验收

先确认旧插件缺少会话执行门禁的回归失败；验证两个 Pack 互斥、公共技能、未知会话、父子继承、并发、交接覆盖、同名文件与跑批额外挂载。再用托管 OpenCode 的两个真实会话验证目录与实际工具调用，刷新后复验既有会话。完成相关回归、体检及无 PowerShell 的构建与重启。

## 验证结果（2026-09-21）

- `test-session-skill-isolation.mjs`：修复前失败；修复后通过。覆盖同名优先级、损坏 YAML、父子继承与环、重新加载插件、batch 追加路径及显式无 Pack 重绑。
- `live-session-skill-isolation.mjs`：托管 OpenCode 1.18.19 双会话并发查询、各自入口调用、双向跨 Pack 拒绝、刷新后原会话复验、真实子会话继承全部通过。
- `live-start-topic-skills.mjs`：实际 `/bh-start-topic` 问答接受任务 ID 续跑两个既有题；后选 Matt 后返回 Superpowers 查询仍保持隔离。普通“继续已有任务”菜单的下一屏桥接曾超时，不作为已通过项目；本次未修改旧地址桥接逻辑。
- `test-batch-connect-fixes.mjs`：会话补建在首次消息前绑定、正常发送与兼容路由通过；`test-batch-session-title.mjs` 通过。
- `test-topic-output.mjs`：15 项通过；`test-skill-mount-config.mjs` 通过；`bh-doctor`：49 项通过。
- 前端 Vite 构建通过；使用 Node 重启助手完成控制台重启，实连健康状态 ready / modelVerified。
- 既有夹具限制：`test-batch-load-result.mjs` 仍引用已下线 bh-dev-assist，2 项失败；`node run.mjs --case sc-map-wire` 仍读取旧仓内 project_map.md 路径，map-wire 失败、其中 doctor 通过。未修改这些无关旧夹具，不能宣称全套验收通过。

## 控制台任务路径补测

通过真实控制台创建 API 建立独立诊断任务，再由正式调度器执行，无 stub、无手动会话权限放行。

- 新建 workflow（未传 topicId）自动创建 Superpowers 题目，首次执行 `run-20260921-144952-1e0be4` 成功；列表及 using-superpowers 加载正确，ask-matt 实际调用被拒绝。
- 普通 prompt 的首次执行暴露遗漏：路径已到达 runner，但宿主返回 unavailable tool skill；`/config` 的 allow 与 `/agent` 缓存的 deny 不一致。停止该诊断执行；将启动配置与会话工具契约同步后重启，`/agent` 的 build/Pack 主 Agent 权限变为 allow。
- 修复后的普通任务 `run-20260921-145351-b112fd` 实际调用所选独立夹具 probe-selected，得到 SELECTED_SKILL_OK；目录不含两个 Pack 的入口，ask-matt 调用被拒绝。
- 原会话续跑：Pack 执行 `run-20260921-145432-a5e5c1`（复用重启前 session）和普通任务执行 `run-20260921-145440-cbebfc` 均 success；核对实际 sessionId 相同，第二轮目录、所选技能加载及跨 Pack 拒绝再次通过。诊断 job、自动新建题与临时技能已清理，执行日志保留供核对。
- 为防止测试会话显式权限掩盖此问题，`live-session-skill-isolation.mjs` 在实例重载后额外检查真实主 Agent 的工具权限。
- 最近几天工作区存在大量未提交变更；Git 文件历史不足以准确定位此次串用首次出现在哪一天，不能把推测写成已经确认的回归提交。
