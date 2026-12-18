---
name: bh-flow
description: Inspect Blend Heart workflow templates, choose a company workflow for a requirement, propose a personal copy, or validate requested changes to steps, acceptance criteria, reviews and timing. Use for BH 工作流、节点编排、模板试跑、流程助手 or /bh-flow in the V4 design prototype.
---

# BH 工作流

在此技能目录执行 Node 命令。保留同级上层的 engine.js、model.js、assistant-edit.js。只读工具使用演练模板，无法访问浏览器的个人库。需要读取个人模板时，使用用户明确指定的本地模板 JSON。不要把运行业务的命令、工作区路径或凭证写入模板。

1. 用 `node scripts/flow.mjs list` 识别模板。需要节点定义时用 `catalog`。用 `inspect day` 查看标准研发步骤、锁定版本、输入和验收要求。同名或多解时请用户选择编号，别猜。
2. 原样使用公司模板时，只收集需求、系统 ID、起始时间。给出 `/bh-flow 标准研发流程 需求正文` 供原型「流程助手」预览。页面确认后运行演练。CLI 不能发起真实任务。
3. 修改任何步骤时生成个人副本。用 `node scripts/flow.mjs propose day "把验收循环上限改为5轮"` 得到 base、ops、差异、候选模板及隔离试跑状态。多项要求逐行给出，无法解析时拆成明确指令，禁止把未识别部分静默丢弃。
4. 在展示前把完整提案 JSON 交给 `node scripts/flow.mjs check day -` 的标准输入。要求 ok 和 verifiedBase 均为 true。基线 ID、版本或 SHA-256 变化时，重新读取并生成提案。禁止用裸数组规避基线复核。
5. 按节点说明前后差异、会解除的公共引用、影响分支和首个等待点。给用户核对并在设计器预览、撤销或保存。不要把隔离试跑当作业务验收、代签审批、直接覆盖运行快照或修改 BH 的定时作业。

操作对象用 `{op,id,value}` 表示。window 为北京时间 HH:mm-HH:mm，空串表示全天。manual 只能设为 true。rule 追加验收文本。split 对单独的开发节点拆出三路并行，不带 value。branch 和 limit 的 id 是并行组或循环步骤的编号，value 分别为新分支名和 1 到 9 的整数。matt 仅可设 gate，表示详细设计后须确认。peerReview 仅可设 true，表示交付前独立复核。其余操作交给可视设计器。Matt 的设计、实现、单测通常是同一个 Pack 的内部阶段，不能误用 split。
