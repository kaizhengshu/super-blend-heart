# 新栈模板

复制为 `docs/stacks/<code>/` 后：

1. 写 `README.md`（栈 code · 用途 · 分文件索引表）
2. 在对应 Pack 的 `doc-index.yaml`（默认开发走 `packs/bh-dev-assist/doc-index.yaml`）加 `doc-<code>-…` 条目；仅当**所有 Pack**都要用时才进公共 `registry/doc-index.yaml`
3. `node tools/bh-doctor/index.mjs`

栈 code：全局唯一、2–8 字符小写（见 `standards/platform/naming.md`）。  
开题 Method Pack 在 [`packs/`](../../../packs/)，登记在 [`registry/packs.yaml`](../../../registry/packs.yaml)。
