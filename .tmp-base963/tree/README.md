# blend-heart

团队共用的 AI 跨项目开发底座（OpenCode）。**设计阶段 · v0.9.63** · 默认 Pack：**bh-dev-assist**

**本目录即底座**（控制面）。关联路径：产物 `../design-docs/`、设计记忆 `../design-blend-heart/`、验收夹具 `../test-blend-heart/`、业务仓经本机 `project_map`。

**北极星：** 高质量跨系统、少沟通、百人共建少造轮子；朝最小干预完整交付演进。  
**改造底座前：** 先读 [`../design-blend-heart/CURRENT.md`](../design-blend-heart/CURRENT.md)。

## 会话里看哪里

| 你要 | 看 |
|------|-----|
| **开题**（选 Pack、挂载、切入口） | `@bh-welcome` + [`registry/packs.yaml`](./registry/packs.yaml) |
| **怎么做**（阶段 / 门禁 / FP） | [`packs/bh-dev-assist/`](./packs/bh-dev-assist/)（默认 Pack） |
| **文档发现 INDEX** | [`registry/doc-index.yaml`](./registry/doc-index.yaml)（声明 id+summary，按需读 path） |

## Day-1（先做这个）

→ **[`docs/howto/上手.md`](./docs/howto/上手.md)**

```bat
.\start-bh-web.bat
```

会启动控制台网页并打开 http://127.0.0.1:8787 （实连模式，自动托管并连接 OpenCode；需要模拟演示时设 BH_BATCH_STUB=1）。

本机地图仍需一次：

```bash
cp config/project_map.example.md config/project_map.md
# 编辑表中「路径」列后：
node tools/bh-doctor/index.mjs
```

在 OpenCode 里 `/bh-start-topic` 选 1 开一题。成功标准：出现 `../design-docs/bh-dev-assist/<topic>/`。

## 常用入口

| 用途 | 文件 |
|------|------|
| 会话规则（短） | [`AGENTS.md`](./AGENTS.md) |
| Pack 挂载真源 | [`registry/packs.yaml`](./registry/packs.yaml) |
| 流程阶段 | [`packs/bh-dev-assist/workflow-outline.md`](./packs/bh-dev-assist/workflow-outline.md) |
| 底座 INDEX | [`registry/doc-index.yaml`](./registry/doc-index.yaml) |
| **底座维护者** | [`docs/maintainers/底座维护.md`](./docs/maintainers/底座维护.md) |

## 进阶（按需）

| 材料 | 何时 |
|------|------|
| [`docs/howto/切换-Pack.md`](./docs/howto/切换-Pack.md) | 试用 BMAD / Superpowers |
| [`standards/platform/co-building.md`](./standards/platform/co-building.md) | 要贡献能力 |
| [`../design-blend-heart/CURRENT.md`](../design-blend-heart/CURRENT.md) | 对齐当前架构再改造 |

## 产物根（相对 blend-heart）

| Pack | 路径 |
|------|------|
| **bh-dev-assist**（默认） | `../design-docs/bh-dev-assist/<topic>/` |
| bmad / superpowers | `../design-docs/bmad-output/` · `../design-docs/superpowers/` |
