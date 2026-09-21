# Pack 隔离

Pack 的入口与技能目录以 registry/packs.yaml 及其 manifest 为准。当前内置入口为 chat、superpowers、mattpocock。

会话按题契约 pack_id 绑定流程；技能挂载与权限由 bh-pack-skills、bh-pack-mount-lib 解析。公共技能经 common_skills / pack_common_skills 挂载。config Hook 的装载交接不等于会话隔离，带 sessionID 的运行入口必须按当前会话解析。

## 开题与续跑

通过 @bh-welcome 选择已注册 Pack，或继续已有题目。既有 topic 的 pack_id 保持锁定；切换方法时新开题。无需手工修改 active_pack。

## 文档与代码

本题交付文档写入当前 Pack output 下的题目录，保留 Pack 子目录结构。业务代码、测试和已有项目文档在对应项目原位修改。系统提示词提供题目录上下文，不是文件系统写入沙箱。

## 跨 Pack 请求

当前题继续遵循其绑定的流程；需要另一套方法时，先结束当前题，再从开题入口选择对应 Pack。技能可见性以运行时 skills.paths 与 permission.skill 配置为准。

操作说明见 ../../docs/howto/切换-Pack.md；目录协议见 ../../../design-blend-heart/specs/2026-09-17-pack-topic-output.md。
