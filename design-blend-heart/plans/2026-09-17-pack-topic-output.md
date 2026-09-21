# Pack 题目录输出实施清单

**Goal:** 所有已绑定题目的 Pack 获得按注册配置解析的文档产物目录，保持业务代码原位修改。

**Architecture:** 公共 resolver + 公共提示块；人工/续跑通过 system.transform（2026-09-20 修订），批跑通过官方 system 并去重。沿用既有注册、契约和 session 状态，不引入写入意图工具或全局路径变量。

**Tech Stack:** Node.js ESM、OpenCode 插件、Node assert；Windows cmd，无 PowerShell。

**Spec:** ../specs/2026-09-17-pack-topic-output.md

## 约束

- 不改 vendor 或已有真实产物，不自动迁移文件，不提交本机路径。
- 不把所有 Markdown 视为 Pack 产物，不限制业务仓改码。
- tests 使用临时夹具；逐项完成并回填结果。

## 任务

- [x] 新增 `bh-topic-output-lib.js`：统一解析、提示块、幂等注入及父会话继承。
- [x] 人工会话 system.transform、跑批官方 system 与 workflow prompt 接入。
- [x] 静态 nudge、CURRENT 和架构图同步。
- [x] 14 项隔离夹具测试通过。
- [x] 六类真实模型落盘及特殊 Pack 续跑通过；实际文件独立复核通过。bh-doctor 49 项、batch-topic 回归、Vite 构建通过；控制台与 OpenCode 重启并确认 ready。旧完整 smoke 的夹具缺失失败已记录在 spec。

## 执行命令

在 blend-heart 下使用 Node：`node verification/scripts/test-topic-output.mjs`；`node tools/bh-doctor/index.mjs`。
前端：`node bh-web/node_modules/vite/bin/vite.js build`，cwd 为 bh-web 时使用 `node node_modules/vite/bin/vite.js build`。
现有 bh-build-web.bat 尾部依赖 PowerShell，使用等价 Vite 命令，不调用其等待步骤。
