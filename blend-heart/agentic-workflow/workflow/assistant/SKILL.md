---
name: bh-workflow-designer
description: 维护 BH 流程助手的提示词、资源目录和提案协议
---

先读 prompts/system.md 和 prompts/review.md，再按新建或修改选择 create.md、modify.md。repair.md 只在可修复的生成错误后使用一次。
schemas/workflow.json 是给模型的字段说明，运行约束由上级目录 definition.mjs 和领域校验器执行。修改协议时同步示例与回归用例。
从 blend-heart 执行 node --test agentic-workflow/tests/workflow-assistant.test.mjs。此模块由控制台加载，无需安装技能。
