# tools/topic

题契约相关的**冷路径 CLI**（人 / CI / Agent 按需 `node` 跑）。  
不进 OpenCode 会话热路径；会话里的题舞台走插件 → `topic-stage-manager`。

逻辑在 `.opencode/lib`，本目录只做：argv → 调 lib → stdout / exit code。

## 与 lib / 会话的关系

```text
人 / CI / howto
    → tools/topic/*.mjs          （本目录 · 壳）
        → bh-topic-contract-lib  （契约 init/check/migrate）
        → topic-stage-manager    （仅 gate 用 · 产物/stage 只读断言）

OpenCode 会话
    → plugins → create-runtime → topic-stage-manager（热路径）
```

| 放这里 | 不放这里 |
|--------|----------|
| 开题、校验、批准前自检、存量补契约 | 邻近 AGENTS / 压缩 / 弱催办 / runtime tools |

## 脚本一览

| 文件 | 做什么 | 何时用 |
|------|--------|--------|
| [`bh-topic-init.mjs`](./bh-topic-init.mjs) | 建题目录 + `task-topic.md` | 开题（howto / Pack README） |
| [`bh-topic-check.mjs`](./bh-topic-check.mjs) | 校验契约（单题或 `--all`） | 改契约后 / CI |
| [`bh-topic-gate.mjs`](./bh-topic-gate.mjs) | 产物 + 开工门禁（只读） | 批准前 / `/bh-dev-assist-start-work` 前 |
| [`bh-topic-migrate.mjs`](./bh-topic-migrate.mjs) | 存量目录补契约（默认 dry-run） | 运维一次性；**不是**换宿主 |

## 常用命令

在 `blend-heart/` 下：

```bash
# 开题
node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic <题> --system-ids a,b

# 契约校验
node tools/topic/bh-topic-check.mjs --topic <题> [--pack bh-dev-assist]
node tools/topic/bh-topic-check.mjs --all --json

# 门禁（assist）
node tools/topic/bh-topic-gate.mjs --topic <题> --stage artifacts
node tools/topic/bh-topic-gate.mjs --topic <题> --stage approve
node tools/topic/bh-topic-gate.mjs --topic <题> --stage start --json

# 存量补契约（先看再写）
node tools/topic/bh-topic-migrate.mjs
node tools/topic/bh-topic-migrate.mjs --write
```

## 退出码约定

| 码 | 含义 |
|----|------|
| `0` | 通过 / 成功 |
| `1` | 参数错误或 init 抛错 |
| `2` | 检查/门禁未过（check · gate） |

`migrate` 当前固定 `0`，看 JSON 里的 `actions` / `tip`。

## 真源

- 契约：`.opencode/lib/bh-topic-contract-lib.js`
- 产物/stage：`.opencode/lib/bh-dev-runtime/topic-stage-manager.js`
- 用法 howto：`docs/howto/工作流-bh-dev-assist.md` · `docs/howto/上手.md`
