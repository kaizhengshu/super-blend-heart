# Oh My OpenAgent → blend-heart 学习终稿

> 完成时间：2026-07-20  
> 源码：`design-blend-heart/omo`（[code-yeongyu/oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent)）  
> 分块笔记：`modules/00`–`18` · 提取台账：`EXTRACTS.md`（E-001–E-040）· 对标：`modules/18-bh-crosswalk.md`

## 一句话结论

OmO 是 **OpenCode 上的多智能体编排 OS**；blend-heart 是 **公司方法 Pack 底座**。对 BH 价值在「编排纪律 / 装配与续跑闸门 / 按需规则 / doctor」，不在整仓依赖或默认无人介入。

## 高纬架构（读完可讲清）

```
用户 → Intent Gate（Sisyphus）或 Prometheus 计划 → Atlas/执行
         ↓ category 路由（非硬编码模型）
    Junior / Oracle / Explore… + BackgroundManager（parent-wake）
         ↓
Skill / MCP / Tool / Hook（侵入性递增）
配置：oh-my-openagent.jsonc 多层；演进中 omo.json（Senpi-first）
包：Core（~19）← Adapters（omo-opencode / omo-codex / omo-senpi）
```

与 OpenCode 融合：**不 fork**；`PluginModule.server` 返回 Hooks；`config` 钩子写入 agents/mcp；工具注册进会话；事件 idle 驱动续跑。

## 模块地图

| # | 主题 | 笔记 |
|---|------|------|
| 00–02 | 定位、插件入口、managers/tools/hooks | [00](modules/00-overview.md) [01](modules/01-plugin-entry.md) [02](modules/02-managers-hooks-tools.md) |
| 03–04 | 宿主 Hook 面、54+ hooks 分类 | [03](modules/03-plugin-hooks-surface.md) [04](modules/04-hooks-catalog.md) |
| 05–07 | Sisyphus / 专家 / category | [05](modules/05-agent-sisyphus.md) [06](modules/06-agents-specialists.md) [07](modules/07-model-categories.md) |
| 08–11 | skill / task·slash / background / team | [08](modules/08-tools-skill.md) … [11](modules/11-team-mode.md) |
| 12–15 | config / MCP / ultrawork·goal / AGENTS | [12](modules/12-config-ssot.md) … [15](modules/15-agents-md-rules.md) |
| 16–18 | CLI·doctor / multi-harness / BH 对标 | [16](modules/16-cli-install-doctor.md) [17](modules/17-multi-harness.md) [18](modules/18-bh-crosswalk.md) |

## 对 BH 最该带走的 10 条

1. **Skill→MCP→Tool→Hook** — 少侵入优先  
2. **config→managers→tools→hooks** 装配序 + handler 有序链  
3. **规划产物落盘 → start-work** 两阶段  
4. **Intent Gate** — 未明示实现勿开工  
5. **委托选 category/意图类**，不绑死模型名  
6. **Ultrawork ≠ 自动循环**；续跑单独 opt-in + 易停 + 多重闸门  
7. **Parent-wake 协议**（若做并行）：reminder + 取结果，禁 sleep  
8. **邻近 AGENTS 按需注入**；根红线保持短  
9. **Doctor 分级 exit / 查重复插件与 mount**  
10. **Core/Adapter + 反过早多宿主抽象** — 深耕 OpenCode Pack  

完整索引见 [`EXTRACTS.md`](EXTRACTS.md)。

## 明确不抄

- 巨型单插件 / 整仓 npm 依赖  
- 默认强 continuation / Team Mode / 多 harness 产品线  
- 用上帝 JSONC 取代 `packs.yaml`  
- 把 `.omo/*` 状态宇宙叠在 Pack `output` 之外（除非刻意迁移）  

## 建议落地节奏

### 30 日

- 固化设计纪律：新能力默认 Pack skill/modules  
- `bh-doctor`：重复 plugin、`skills.paths`↔`resolveMount`、exit 0/1/2  
- dev-orch：开题产物路径 +「开工」命令草案（绑 conductor）  
- coordinator / 入口 agent：Intent Gate 段落  

### 60 日

- capabilities：意图类 → 推荐 skills（轻量 category）  
- welcome/编排 prompt：动态列出当前 Pack 可用 skills/routes  
- 可选：弱 todo/阶段续跑（默认关、`/stop`、cooldown）  
- 子树/系统目录局部 AGENTS + 触达注入（若宿主缺口）  

### 90 日

- 评估并行调研（parent-wake 级协议），非 Team Mode  
- lib 纯逻辑再抽一层（mount/topic/doctor 规则）  
- 复盘：是否引入任何 OmO 运行时包（默认否）  

## 阅读路径（后人）

1. 本文件 → [`18-bh-crosswalk`](modules/18-bh-crosswalk.md) → [`EXTRACTS.md`](EXTRACTS.md)  
2. 需要深度时按模块号下钻 `modules/NN-*.md`  
3. 源码从 `omo/packages/omo-opencode/src/index.ts` 与 `ROADMAP.md` 进  

## 循环运行记录

- 计划：20 模块 · 8 分钟 tick · 3 小时窗口  
- 结果：00–18 全部完成并聚合；状态见 `STATE.json` `status=done`  
