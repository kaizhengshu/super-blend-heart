# stacks/ — 技术栈规范

按栈分子目录；Agent **经** [`registry/doc-index.yaml`](../../registry/doc-index.yaml) 按需 `read`，不扫本目录。

| 子目录 | 栈 | INDEX（若有） |
|--------|-----|----------------|
| [java/](./java/) | Java / 后台 | `doc-java-backend` |
| （预留）`frontend/` | Vue/React 等 | 待登记 |
| [_template/](./_template/) | 新栈拷贝模板 | — |

## 新增栈

1. 复制 `_template/` → `docs/stacks/<code>/`，写正文与索引表  
2. Pack `doc-index.yaml`（或确属跨 Pack 再进公共 `registry/doc-index.yaml`）加 `entries`  
3. [`standards/platform/doc-index.md`](../../standards/platform/doc-index.md) · `node tools/bh-doctor/index.mjs`

跨栈通用约定在 [`standards/`](../../standards/)，不在 stacks 重复。
