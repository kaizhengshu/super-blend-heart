---
name: pstack-run
description: Pstack · 土豆姐的疑难排查与重构。适合难复现的故障、跨模块改动和代码审查。先定位根因，追踪调用方，再用最小改动和真实回归结果证明问题已解决。
---
从 BH 根的 packs/pstack/references/ 按需读取下述技能子目录内的 SKILL.md，将原生输出路径映射到当前题目录。上游命令、占位符、宿主工具均按本地能力转换，不自动安装、建分支、提交或发布。

先用 interrogate 找出会改变方案的未知条件，已有证据能回答的直接查证。改存量代码先读 blast-radius，列出调用方、持久化影响和回滚边界。按 principle-sequence-verifiable-units 拆出最小可验证改动。修复先复现，用 tdd 验证失败再修复。精简代码用 principle-subtract-before-you-add，保持外部行为。润色文案用 unslop。交付前按 principle-prove-it-works 检查真实结果，列出操作、预期、实测和未覆盖项。只审查时按影响排序给出文件位置、触发条件与回归用例，不直接改代码。

按用户指定的分析、评审或修复范围执行。故障先读 principle-fix-root-causes，区分证据和假设。仅在必要时追问。无法复现时记录尝试和缺失条件，不宣称修复。
