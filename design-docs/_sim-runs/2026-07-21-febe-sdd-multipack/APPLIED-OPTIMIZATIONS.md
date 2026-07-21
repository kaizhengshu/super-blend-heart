# 本轮已落地优化 · 2026-07-21-febe-sdd-multipack

| ID | 动作 | 状态 |
|----|------|------|
| OPT-chat-upgrade | `bh-chat.md` 增加 ≥3 仓升级门禁；`bh-welcome` 标注 | done |
| OPT-assert-workers | assert 校验 `bh-worker-*` + `align` | done |
| OPT-retire-legacy-sim | 旧 10-topics / 5rounds 标 `@deprecated` | done |
| OPT-continue-workflow-label | `formatContinueOptionDescription` 强制 workflow + systems | done |
| OPT-prompt-dispatch-template | `bh-build` 派活填空模板 | done |
| OPT-howto-pack-matrix | howto 工作流增加 FE↔BE 选 Pack 表 | done |
| OPT-esm-type | `.opencode/package.json` 加 `"type":"module"` 消警告 | done |

## 仍 backlog

- 真机 OpenCode 会话未跑（本轮为契约+产物模拟）
- 旧 sim 脚本未删除，仅 deprecate
- doctor 三处 design-docs 缺目录（环境预存）
