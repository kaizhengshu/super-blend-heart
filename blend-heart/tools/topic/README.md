# tools/topic

题契约的冷路径 CLI。脚本只负责参数、调用 `bh-topic-contract-lib` 和退出码；各 Pack 的开发流程由当前 Pack 决定。

| 脚本 | 用途 |
|------|------|
| `bh-topic-init.mjs` | 建题目录与 `task-topic.md` |
| `bh-topic-check.mjs` | 检查单题或全部题契约 |
| `bh-topic-migrate.mjs` | 为存量题补契约，默认只预览 |

在 `blend-heart/` 下执行：

```bat
node tools/topic/bh-topic-init.mjs --pack superpowers --topic example
node tools/topic/bh-topic-check.mjs --topic example --pack superpowers
node tools/topic/bh-topic-check.mjs --all --json
node tools/topic/bh-topic-migrate.mjs
```

确认迁移预览后加 `--write`。初始化失败返回 1，契约检查未通过返回 2，成功返回 0。

操作入口见 [开题与续跑](../../docs/howto/开题与续跑.md)。
