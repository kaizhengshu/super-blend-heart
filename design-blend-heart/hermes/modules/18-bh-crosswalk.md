# Hermes → blend-heart 对标矩阵

> 速览：[`../QUICKSTART-3MIN.md`](../QUICKSTART-3MIN.md)  
> BH 六层真源：[`../../specs/2026-07-23-底座架构-需求讨论.md`](../../specs/2026-07-23-底座架构-需求讨论.md)

## 1. 产品层

| 维度 | Hermes | blend-heart | 结论 |
|------|--------|-------------|------|
| 定位 | 个人 AI Agent OS（CLI + 网关 + IDE） | 公司方法 Pack 底座（OpenCode） | **不同产品**；学架构不搬 runtime |
| 北极星 | 自进化、少配置、随处跑 | 跨系统高质量交付 + 人闸 | BH 保留评审/确认 |
| 扩展单位 | toolset / skill / plugin | Pack + hourly-skills + vendor | 登记模型可对齐 |
| 配置 | `config.yaml` + `hermes tools/skills` | `registry/` + `control/` + `registry/doc-index` | 形态不同，**装载语义**已对齐 |

## 2. 架构层（结构对照 · Hermes Architecture 导图）

> 结构真源（含现仓挂载）：[`../../specs/2026-07-23-底座架构-需求讨论.md`](../../specs/2026-07-23-底座架构-需求讨论.md) §5.4.1  
> Canvas：`blend-heart-structure-hermes.canvas.tsx`

```text
Hermes 源码架构块              BH 结构层
─────────────────────────────────────────────────────────
Entry Points                   L1 入口面（选择 · 运维台 · 定时）
AIAgent · Prompt / Registry    L2 控制面核心（登记册 · 装载器 · 核心槽位 · 横切）
  （主循环在 Hermes 内）         （主循环不在此；在 L4 宿主）
SOUL / 稳定材料 / 项目文件      L3 支撑内容（规范 · 系统信息 · 协议 · AGENTS 透镜）
Gateway / ACP 平台差           L4 适配层（宿主适配器 · Runner）
业务 cwd / 产物                L5 任务现场（业务仓 · topic · Wiki 生成物）
```

| 启发 | Hermes 做法 | BH 动作 |
|------|-------------|---------|
| 多入口一核心 | 6 种入口共用 `AIAgent` | 入口汇入核心槽；核心模块可替换 |
| 差异留入口 | Gateway 适配 20 平台 | OpenCode 宿主差异停 ① |
| 能力是登记数据 | registry + toolset 过滤 | packs/capabilities 登记 + 按选加载 |
| 窄核心 | 新能力走 skill/plugin 优先 | 新能力默认 Pack skill/modules |
| 别进协议内核 | SQLite/Provider 是运行时 | ⑤ 只锁团队协议 |

## 3. 运行时表面对照

| 表面 | Hermes | BH 现状 | 可借 |
|------|--------|---------|------|
| 主循环 | `conversation_loop.run_conversation` | OpenCode 宿主 loop | **装载顺序**：选能力 → 注入 → 执行 |
| 工具 | registry + 70+ tools | 宿主工具 + 少量自定义 | **登记册**语义，非工具清单 |
| Skills | bundled + optional + hub | Pack + vendor + hourly | 按场景启用 / 平台过滤 |
| 会话 | SQLite + FTS5 | OpenCode session | 跨会话检索思路（非 SQLite 本身） |
| 网关 | 20 平台长驻 | 无 | **不抄**；Telegram 等不是 BH 范围 |
| 插件 | 4 源 discovery + hooks | `.opencode/plugins` | discovery 优先级 + override 规则 |
| 体检 | `hermes doctor` | `bh-doctor` | 配置/挂载一致性检查 |

## 4. 优先级（给 BH）

### 高 ROI

1. **入口 + 装载 + 核心** 三层分离（已在 §5.4 定稿方向）  
2. **能力登记册** — 名称、启用条件、注入内容，而非散落文档  
3. **按选择加载** — 用户/Pack 选功能 → 过滤 tools/skills/context  
4. **窄核心** — 协议层少动；新能力走 Pack/modules  

### 观察 / 慎入

5. Prompt 前缀缓存优化（BH 宿主不同，机制可参考）  
6. Gateway 多平台（非当前 BH 范围）  
7. 70+ core tools（体量与 OpenCode 模型不同）  
8. Hermes 默认强 autonomous loop（与公司人闸冲突）  

## 5. 明确不抄

- 整仓 Python agent runtime 嵌入 blend-heart  
- SQLite 会话库替代 OpenCode session  
- Gateway / 20 消息平台适配  
- 把 Hermes tool schema 原样搬进底座协议内核  

## 6. 一句话

> **向 Hermes 借「多入口一核心 + 登记式装载 + 窄腰扩展」；向 BH 保留「Pack 方法、人闸、OpenCode 宿主」。**

## 7. Hermes 对标 · 实现缺口（2026-07-27）

协议 §5.11 · 开放专题 §3。架构图已补 **上下文组装**（nest②）。

| 序 | 借什么 | 不搬什么 |
|----|--------|----------|
| 1 | LoadResult 唯一出口 | 整仓 AIAgent | ✅ 已落地 |
| 2 | toolset 过滤 schema | 70+ core tools | ✅ registry/toolsets.yaml |
| 3 | prompt 三档 + skill→user | SQLite 会话 | ✅ contextPack 三档 |
| 4 | registry/doctor 一致性 | Gateway 20 平台 | ✅ capabilities-index + doctor |
| 5 | P8 v1 瘦身 | Cron jobs.json | ❌ 2026-07-30 整段退役 · 待重设计 |
| 6 | context threat scan | prompt_builder | ✅ threatScan |
| 7 | runtime check_fn | registry.check_fn | ✅ bh-gate-lib |
| 8 | idle continuation | continuation hooks | ✅ runtime + howto |

**K 知识默认：** 有中台 → K-Hub 为主；K-Doc 补洞（P9.7）。
