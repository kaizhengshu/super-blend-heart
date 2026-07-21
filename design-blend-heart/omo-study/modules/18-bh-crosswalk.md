# 18 — blend-heart 全维对标矩阵

## 1. 这块解决什么问题

把 OmO（00–17）压成一张 **BH 对标表**：同源能力、差距、优先迁移、明确不抄。服务下一模块聚合与落地计划。

## 2. 产品层对标

| 维度 | OmO | blend-heart (CURRENT) | 结论 |
|------|-----|------------------------|------|
| 定位 | 通用 coding harness / agent OS | 公司方法与能力底座（Pack） | **不同产品**；学机制不搬产品 |
| 北极星 | 少人介入完整交付 | 跨系统高质量交付 + 少沟通 | 部分重叠；BH 必须保留人闸 |
| 宿主 | OpenCode Ultimate + Codex Light + … | OpenCode 深耕 | BH **勿追多 harness** |
| 扩展单位 | agents / hooks / categories | Method Pack | Pack ≈「公司版 category+skills+流程」 |
| 配置 | 大 JSONC + 演进 omo.json | YAML 分文件 SSOT（已 hardcut） | BH 配置形态更优；学合并/容错 |
| 产物 | `.omo/plans`、boulder、goal | Pack `output` / design-docs | 状态进 Pack output，勿另起 `.omo` 宇宙 |

## 3. 架构层对标

| 层 | OmO | BH | 差距 / 动作 |
|----|-----|-----|-------------|
| 表达优先级 | Skill→MCP→Tool→Hook | Pack 正文 + 少量 plugins | **对齐**：新能力默认 skill/modules |
| Core/Adapter | 19 core + adapters | `lib` + `.opencode/plugins` | **加强 lib 纯度**；plugins 只投影 |
| 插件装配 | config→managers→tools→hooks | 两插件独立 | 可选薄「runtime 编排」；勿合成巨石 |
| 编排 | Sisyphus/Atlas/Prometheus… | Pack agents + welcome | **dev-orch** 可拆规划/执行入口 |
| 续跑 | goal + todo enforcer + atlas | 弱 | **P0 候选**：弱续跑 + 易停 |
| 并行 | BackgroundManager / Team | 基本无 | **P1**：调研并行协议；Team 暂缓 |
| 规则 | 邻近 AGENTS 注入 | 根短红线 | **保持短红线**；可加子树注入 |
| 体检 | doctor 广 | bh-doctor 窄而准 | **扩展** mount/重复插件/json exit |

## 4. 运行时表面对照

| 表面 | OmO | BH 现状 | 建议 |
|------|-----|---------|------|
| Agents | 运行时生成 + 模型族 prompt | 静态 `.opencode/agents/*.md` | Intent Gate 段 + metadata；按需模型变体 |
| Commands | `/start-work` 绑 Atlas | Pack/脚本为主 | 「从开题产物开工」command→conductor |
| Skills | 多源 merge，host 优先 | resolveMount → paths | **文档化冲突规则**；restricted skill |
| Tools | task 委托 / task_* 账本 | 宿主默认 + 少自定义 | 命名拆清；慎引完整 delegate |
| Hooks | 56 可禁 | welcome + pack-skills | continuation 分桶；handler 有序链 |
| MCP | 5 builtin + 三层合并 | 自备 | capabilities 白/黑名单 |
| Config | oh-my-openagent 多层 | user⊕packs | 保持 YAML；学 disabled 并集语义 |

## 5. 差距优先级（给 BH 的迁移队列）

### P0 — 高 ROI / 贴合北极星

1. **规划→执行两阶段**（开题产物落盘 + start-work 类入口）  
2. **Intent Gate** 写入 coordinator / Pack 入口 agent  
3. **Skill→Hook 优先级** 写进设计纪律（已部分实践，需固化）  
4. **模式文案 ≠ 自动续跑**；若做续跑必须 opt-in + stop  
5. **bh-doctor**：重复 plugin、skills.paths vs mount 一致性、分级 exit  

### P1 — 中期增强

6. Category/意图类 → 推荐 skills（capabilities 层）  
7. Coordinator prompt 动态烘焙可用 skills/routes  
8. 工人禁递归委托（若引入 task 子代理）  
9. 邻近子树 AGENTS 注入（系统目录局部约定）  
10. lib/plugin 更清晰的 Core 边界 + 插件 dispose  

### P2 — 观察 / 慎入

11. BackgroundManager 全量 / Team Mode  
12. 多 harness / omo.json 双轨  
13. 56 hooks 丛林、远程 builtin MCP 默认全开  

## 6. 明确不抄清单

- 整仓依赖 OmO npm / 巨型 server 插件  
- 默认 ultrawork + 强 continuation（与公司评审/多系统确认冲突）  
- Codex Light 并行产品线  
- 用单一上帝 JSONC 取代 packs.yaml  
- Team Mode / tmux 可视化（除非有明确编制与预算）  

## 7. 优质提取（交叉索引）

详见 [`EXTRACTS.md`](../EXTRACTS.md) E-001–E-039。对 BH 最关键的一句话：

> **把「公司 Pack 方法」留在 SSOT；向 OmO 借「编排纪律、装配顺序、续跑闸门、按需规则注入、doctor 体检」——不借「agent OS 体量」。**

## 8. 下一模块带着的问题

聚合 LEARNING + EXTRACTS + 本矩阵 → `FINAL-AGGREGATE.md` 与可执行 30/60/90 日建议。
