# 0.9.37 与当前 Pack 加载链路对照

## 范围与结论

对照用户提供的 `super-blend-heart-0.9.37-clean.zip`，SHA-256：`1580162d2de3642dde62e90dec145a6b5a85e01b1d62d9986993fe0cd141026f`。只提取指定源码作比较，未运行旧包服务、未覆盖当前安装。

旧包与当前的 Pack 目录解析均可正确区分 Superpowers/Matt；没有证据表明是技能目录合并直接导致串包。最具体的异常是开题重载仍优先访问失效的服务地址，且 SDK 错误返回可能被误判为成功。这个缺陷在旧包中也存在，尚不能断定它就是用户首次遇到回归时的唯一原因。

## 三个阶段

| 环节 | 0.9.37 | 本次修复前的近期实现 | 本次修复后 |
|---|---|---|---|
| 人工 Pack 选择 | 写 `control/pack-load.yaml` 的 `active_pack`，设置 armed | 写单份 `.opencode/bh-session-load.json`，armed 变为 no-op | 保留兼容交接，技能实际读取会话映射 |
| 配置装载 | `runtime-load` 优先，否则 auto 按 active_pack/armed 解析 | `runtime-load` 优先，其次 handoff，否则 guide | config 仅保留 guide 基线，工具按 session 校验 |
| 系统提示 | 与技能配置共用 `resolveEffectiveLoadResult` | 按 session Pack，技能配置仍从全局交接加载 | 提示与 skill 工具使用同一会话范围 |
| 注册方式 | packs.yaml 内联 skills | manifest 合并；公共技能另读默认/用户挂载 | 保留 |
| 工具权限 | 盘上 deny，config 钩子生成名称白名单 | 同左 | 启动允许暴露工具，正文经会话白名单校验 |

0.9.37 并非通过逐会话持久化 `skills.paths` 实现装载；它同样依赖“更新全局选择 → reload → 宿主重新装载”。这不否定宿主存在会话或 Agent 缓存，只说明底座必须确保缓存初始化和刷新取到正确来源。

9 月 11 日设计记录对应 active_pack → handoff 的迁移。两者仍都是单份全局交接，改名并不自动提供隔离；但写读对照测试通过，不能仅凭这个改动就认定回归根因。9 月 18 日挂载配置迁移及后续 manifest 拆分也没有在本次挂载测试中产生跨 Pack 技能。

## 已执行的检查

1. 导入旧包与当前 `bh-pack-mount-lib`，在独立临时根依次写入 Matt → Superpowers → Matt。两版均读回正确 Pack，技能分别只有 ask-matt / using-superpowers / ask-matt，权限为 deny 默认加各自名称 allow。
2. 当前真实工作区及用户挂载配置：Superpowers 包含 using-superpowers、不包含 ask-matt；Matt 相反。handoff 写读单独通过。
3. 对两版 `reloadOpencodeInstance` 函数归一化换行后比较，内容相同。用隔离目录及模拟 HTTP/SDK 响应复现：磁盘保存旧地址时，所有 HTTP 重载请求都发往旧地址；SDK 返回 `{error: ...}` 时函数仍返回 `{ok:true, method:"client.instance.dispose"}`。
4. 当前切换日志实际显示：`clientBase` 与 `explicitBase` 均为默认端口 4096，最终采用磁盘旧端口 57582。检查时托管健康接口指向 59312；旧端口健康探测连接失败（curl exit 7）。这证明当前确有地址失效，但日志来自本轮诊断，不能据此倒推出用户首次发生问题的时刻。
5. 两版 `.opencode/package.json` 中 plugin 依赖同为 1.3.9；旧包没有提供当时运行中的宿主缓存快照，不能从依赖版本断言 OpenCode 实际运行行为完全相同。

## 对此前解释的修正

- “会话有缓存”与“底座刷新链路失效”不矛盾；不能把串包直接归因于 OpenCode 没有会话隔离。
- 当前会话级 skill 实现是主动切断全局交接对技能调用的影响，已经过真实运行验证；它不是简单恢复 0.9.37 的原生装载实现。
- 启动 deny 在 0.9.37 就有。此次改 allow 是适配新会话级工具并修复补测发现的 Agent 权限缓存不一致，不能解释成最近几天新增 deny 导致原始串包。
- 本轮仅作对照与诊断，没有修改运行时代码。重载旧地址优先级及 SDK 错误误判仍需要单独修复并用实际开题向导验证；未对旧包做完整宿主 A/B，因此原始回归的唯一触发点仍未最终确认。

## 后续修复

上述“本轮”指旧包对比阶段。后续运行时修复已为托管子进程传入当前服务地址，刷新/切换优先使用它，并检查 SDK dispose 的错误返回；相关回归测试通过。原生用户技能扫描及自定义配置的后续实测见 [宿主技能发现](2026-09-21-managed-skill-discovery.md)。仍不将单个缺陷推断为原始回归的唯一触发点。

完整开题补测另修复了向导第二屏使用旧消息路径的问题；两种 Pack 的菜单新建与菜单续跑均已实际通过 SDK 验证，详情和会话证据见上述文档。
