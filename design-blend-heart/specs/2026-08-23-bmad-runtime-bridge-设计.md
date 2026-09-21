# Design: BMAD 运行时桥（环境无关）+ 项目上下文自动生成

**Status:** Accepted · 已落地
**Date:** 2026-08-23
**前置：** `2026-07-19-bmad-vendor-junction-design.md`（junction 方案）

## Problem

定时任务续跑 bmad 题时长期处于退化模式：`_bmad` 根入口丢失、用户机器无
Python/uv，`resolve_config.py` / `resolve_customization.py` / `memlog.py` 全部
不可执行，Agent 只能按 SKILL.md 回退规则手工解析 TOML；`persistent_facts` 的
`{project-root}/**/project-context.md` 只命中 vendor 上游方法文档，没有真实
项目上下文。08-21 目录重构后 `{project-root}` 锚点漂移，
`_bmad-output/` 产物目录已不存在。

## Decisions

1. **Node 桥为 canonical 运行时**：`tools/bh-bmad/index.mjs` + `lib.mjs`，
   复用 `.opencode/node_modules/toml`，实现四层 config 合并、三层 custom 合并
   （结构与上游一致）、memlog（上游格式）、persistent_facts 解析、项目上下文
   生成。上游 Python 脚本保留，仅作有 uv/python 用户的兼容路径。
2. **项目根锚定**：`{project-root}` = `blend-heart`（runner 会话 cwd），
   bmad 实体 = `vendor/_bmad`；桥不依赖 junction，但按
   `2026-07-19` 方案恢复 `blend-heart/_bmad` junction + 幂等 link 脚本。
3. **产物统一**：team override（`_bmad/custom/config.toml`）把
   planning/implementation artifacts 指到 pack output；
   桥在收到 topic 时进一步解析为
   `design-docs/bmad-output/<topic>` 与 `<topic>/implementation-artifacts`。
4. **项目上下文自动生成（无感）**：按本机 `config/project_map.md` + 业务仓
   AGENTS.md/栈/代码约定生成 `design-docs/bmad-output/project-context.md`；
   指纹不变不重写。内容只含系统 ID 与相对路径，禁止本机绝对路径。
5. **context 解析策略**：`file:` glob 跳过 `vendor/**`、`super_back/**` 等；
   canonical `project-context.md` 位于项目根之外（pack output），显式优先加载。
6. **memlog 对齐**：既有手工 `.memlog.md` 一次性迁移为上游格式
   （frontmatter + `- (type)`），此后经桥 append-only 维护。

## Acceptance

- `node tools/bh-bmad/test.mjs` 全绿；`index.mjs self-test` 全绿。
- `bh-doctor` 新增检查：entity / junction / 桥自测 / project-context 存在。
- `config --topic` 返回 topic 级 planning/implementation 路径。
- `context --skill` 加载 canonical project-context，无 vendor 命中，无警告。
- `project-context` 重复执行幂等（written → unchanged）。
