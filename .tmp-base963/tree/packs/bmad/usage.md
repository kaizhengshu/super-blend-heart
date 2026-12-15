# BMAD 使用说明

## 1. 软件依赖说明

- **Node.js**：必需，底座/桥自动使用（本机通常已随底座运行时提供）。
- **Python 3.11+ 与 uv**：可选，仅上游原生脚本（`uv run ...`）兼容路径需要；默认不需要。

### 底座已自动处理

- Node 桥（`node tools/bh-bmad/index.mjs`）自动解析 bmad 配置、定制块、
  memlog、项目上下文（`project-context.md`），全程不依赖 Python。
- 选本 Pack 后即可按 `bmad-help` 推进完整文档链，无需额外安装。

### 需你自行安装（可选）

- 若想直接跑上游原生 Python 脚本（技能正文里的 `uv run {project-root}/_bmad/scripts/...`），
  请自行安装 **Python 3.11+** 与 **uv**（`pip`/官方安装器均可）。
- 不装也不影响本 Pack 使用：Node 桥是 canonical 路径，Python 仅是兼容补充。

## 2. 简单使用教程

1. 开题选择「BMAD」后，按 `bmad-help` 定位当前进度与下一步。
2. 完整链路：分析 → 规划 → 方案 → 实现（PRD → 架构 → Epic/Story → 实现）。
3. 每轮只推进当前必要一步；产物统一落在 `design-docs/bmad-output/<topic>/`。
