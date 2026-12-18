# 合并包分支（bh-releases / MANIFEST / 合并说明）

先检查清单。含 sync.format=bh-sync-v1 时返回 SKILL.md 的“先选方向”，不走以下旧包流程。新同步包出包见 [export.md](export.md)。

当交付物是 `bh-releases/<name>/` 形式、带 `MANIFEST.json` 与 `合并说明.md` 的合并包时走本分支。整份目录或零散文件拷贝的同步合并不适用本分支，回到主流程（`--mode full|partial`）。

## 包的结构

```text
<包>/
  MANIFEST.json
  合并说明.md
  blend-heart/...                     A/B 组原文（保留相对路径）
  design-blend-heart/specs/...        与能力直接相关的设计文档（如有）
  patches/本次改动-相对HEAD.diff        修改文件的 unified diff
```

- **A 组**：可整文件覆盖（新增文件，或整文件只含主线基线+本次功能，且覆盖不会伤到目标机）。
- **B 组**：不要整文件覆盖，按 `合并说明.md` 第 6 节的改动点合并；包内整文件只供对照。
- 删除/重命名只写进说明，默认不自动执行；要人工确认。
- 运行态、本机配置、`node_modules`、环境适配（`AGENTS.md`、`docs/agent-guidance/`、`.cursor/rules/` 等）都不进包。

模板在技能目录：`templates/MANIFEST.example.json`、`templates/合并说明.example.md`。

## 出包（外网/主线侧）

1. 用设计文档/题目录、提交范围或用户给出的文件锁定本次功能；工作区里与本次无关的本地改动要排除，无法判断的进 B 组或列为待确认。
2. 按上面的规则分 A/B 组；B 组的说明要写到不看主线仓也能照做：哪个函数/小节、改前改后、哪些 hunk 属于本次。
3. 生成 `bh-releases/<kebab>-<YYYYMMDD>/`：保存 A/B 文件、可选 diff、`MANIFEST.json`（`sha256`/`bytes` 按包内实际内容计算，A/B 计数与说明一致）、`合并说明.md`。
4. 自检：

```bat
cd blend-heart
node skills/global/bh-feature-merge/scripts/verify-package.mjs <包目录>
```

退出码 0 才交付；再跑改动的 `.js/.mjs` 的 `node --check` 和相关验收脚本。

## 合入（目标/公司侧）

合入前先把包内 A/B 组、B 组改动点和删除项整理成简要说明给用户确认；只有确认后的改动才应用，删除项单独确认。

1. 读 `合并说明.md` 与 `MANIFEST.json`，确认前置状态、硬约束、依赖顺序。
2. 校验合并包完整性：

```bat
cd blend-heart
node skills/global/bh-feature-merge/scripts/verify-package.mjs <包目录>
```

校验不过不要开始合。
3. 在隔离副本做影响评估和合并前测试。A 组目标不存在才直接新增，字节相同跳过，同名不同内容降为 B 组。B 组以公司文件为底逐点移植，缺少改动依据则暂停该项。先生成公司现状到候选稿的差异与提案，列明公司优化、删除/重命名、接口及依赖变化，逐项获得用户确认后才落地。
4. 写入前复核目标与提案时的哈希，在仓库外保存原文件、原哈希、新增清单和写后哈希。验证按 acceptance-standard.md 执行。失败先比对全批写后哈希和备份，有漂移则停止人工处理，否则恢复备份、移除本批新增并复测。包模式不更新同步基线。
5. 目标机出现说明之外的本地改动或冲突无法消解时停下，报告冲突位置，不硬合并。
6. 改了 `bh-web` 的项目重建前端并重启控制台；按说明中的验证命令执行，失败不掩盖。
7. 回复：改了哪些文件、跳过/未决项、实际验证命令与结果。

`verify-package.mjs` 检查 MANIFEST 中每个文件的字节数、SHA-256、A/B/总计数，以及包目录里是否有未登记文件；不检查内容正确性。

Node 不可用时按 `MANIFEST.json` 手工核对 SHA-256；其余步骤不变。
