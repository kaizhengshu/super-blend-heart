# Hermes Agent 学习区

> 对标参考：[Nous Research · Hermes Agent](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture)  
> 与 BH 关系：[`../specs/2026-07-23-底座架构-需求讨论.md`](../specs/2026-07-23-底座架构-需求讨论.md) §5.6–5.7

## 一句话

Hermes = **多入口、一核心** 的个人 AI Agent：CLI / 网关 / ACP / 批跑共用 `AIAgent` 主循环；能力靠 **工具注册表 + toolset 过滤 + skills/plugins** 扩展，而不是改核心。

## 3 分钟速览

**先读这个 →** [`QUICKSTART-3MIN.md`](./QUICKSTART-3MIN.md)

## 目录

```text
design-blend-heart/hermes/
  README.md              ← 本索引
  QUICKSTART-3MIN.md     ← 3 分钟懂原理（主文档）
  SOURCE.md              ← 源码怎么下、放哪、怎么更新
  modules/
    18-bh-crosswalk.md   ← 与 blend-heart 六层对照
  source/                ← 上游镜像（gitignore，本机 clone）
```

## 官方资料

| 资料 | 链接 |
|------|------|
| 架构总览 | [Architecture](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture) |
| Agent 主循环 | [Agent Loop Internals](https://hermes-agent.nousresearch.com/docs/developer-guide/architecture/agent-loop-internals) |
| 工具运行时 | [Tools Runtime](https://hermes-agent.nousresearch.com/docs/developer-guide/extending/tools-runtime) |
| 源码 | [NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) |

## 读完后去哪

- 继续 BH 架构讨论 → [`../specs/2026-07-23-底座架构-需求讨论.md`](../specs/2026-07-23-底座架构-需求讨论.md)
- 与 OmO 对照 → [`../omo-study/FINAL-AGGREGATE.md`](../omo-study/FINAL-AGGREGATE.md)
