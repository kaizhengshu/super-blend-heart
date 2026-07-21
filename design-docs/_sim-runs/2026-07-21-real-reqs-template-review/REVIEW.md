# 真需求文档 / 模板合理性评审

> 日期：2026-07-21  
> 样本：已实现题 `real-stock-low-banner` + 新开三题（仅文档、stage=`approved`）  
> 模板真源：`blend-heart/modules/bh-dev-assist/_template/`

## 1. 样本与结论一句话

| Topic | 系统 | 文档状态 | 结论 |
|-------|------|----------|------|
| `real-stock-low-banner` | admin+goods+stock | 规格较好；**计划几乎空壳却 stage=done** | 暴露门禁缺口 |
| `real-brand-filter` | admin+goods | 按模板写满 | 两仓筛选类：模板够用 |
| `real-inline-stock-edit` | 三仓 | 按模板写满 | 跨仓写路径：契约段必须加强 |
| `real-product-off-shelf` | admin+goods | 按模板写满 | 状态快捷操作：模板够用 |

**总评：** 澄清 + 总规格（尤其跨系统契约）方向正确、可落地；**薄计划模板易被跳过**，且 **stage 与计划完整度无硬校验**，会导致「代码做完了、计划还是空白」。分规格模板章节略重，真写时常被压成「行为 + 验收」。

## 2. 对照模板：各文件好不好用

### 2.1 `clarify.md` — 合理（推荐保留）

- 问题/非目标/现状/系统 ID/开放问题/人确认，覆盖真实讨论节奏。  
- 三道新题都能自然填满；`real-stock-low-banner` 的澄清也质量好。  
- **小建议：** 「现状」下加一行提示：`先读各仓 AGENTS.md「先看哪里」`，避免空想接口。

### 2.2 `spec.md` — 基本合理，缺「契约怎么写」范例

- 「范围与非目标 / 跨系统契约 / 分规格表 / 可测验收」结构对 FE↔BE 很合适。  
- 真题里最有价值的是**调用链 ASCII + 默认值/失败语义**（见 low-banner 与三道新题）。  
- 模板里契约只有一个 `-`，新人不知道要写到「路径、字段、错误码、降级」。  
- **建议改模板：** 在「跨系统契约」下加 3 行注释示例（调用链 / 字段 / 失败）。

### 2.3 `specs-system.md` — 略重，真写会裁剪

模板节：行为与边界 · 接口/数据 · 非目标 · 本系统验收。  

- `real-stock-low-banner` 实际写成「行为 + 本系统验收」，**跳过了接口/非目标**，仍能指导实现。  
- 三道新题按全节写更清晰，但两仓小改时「非目标」常重复总规格。  
- **建议：** 保留四节，但标注「小改可把非目标写『见总规格』」；或验收改成可勾选短句。

### 2.4 `plan.md` — 结构合理，**空壳风险高**

- 「目标 / 系统表 / 依赖 / 待办 / 验收波 / 指针」对编排正确。  
- 开题种子会填系统行，但**目标、待办、验收波仍是空占位**。  
- **铁证：** `real-stock-low-banner` 的 `plan.md` / `plans/*` 仍是模板空白，而 `agent_status.stage=done` 且代码已落地。  
- **建议（P0）：**  
  1. `/bh-start-work` 或 `checkTopic --audit`：若 `plan.md` 待办仍含「（按依赖拆」占位或 0 条 `- [ ]` 实质项 → warn/阻断。  
  2. 模板待办改成强制示例句，避免复制空行就以为写完。

### 2.5 `plans-system.md` — 合理但偏长

- 「改动面 / 必读 / 待办 / 依赖」对工人有用。  
- 真跑时若总计划已细，分计划易偷懒留空（low-banner 即是）。  
- **建议：** 必读区保留；「本系统目标」可一行；强调「无改动面路径则未开工」。

## 3. 三道新题写满后的「文档合理性」观察

| 维度 | brand-filter | inline-stock | off-shelf |
|------|--------------|--------------|-----------|
| 澄清能否定边界 | 能（后端过滤） | 能（复用 PUT + 负数拒绝） | 能（不下架清库存） |
| 契约是否可测 | curl + 浏览器 | curl + 停服失败 | curl + 浏览器 |
| 依赖顺序是否清楚 | BE→FE | 先核实 PUT 语义 | BE→FE |
| 模板是否挡事 | 否 | 否（风险段很关键） | 否 |

说明：**模板不阻止写好文档**；问题在于**缺少「写满才算批准」的机械约束**，以及契约/验收缺少填空范例。

## 4. 对已实现题 `real-stock-low-banner` 的专项结论

| 文件 | 评价 |
|------|------|
| clarify / spec / specs/* | 合格～良好；契约链清楚 |
| plan.md / plans/* | **不合格（空壳）** |
| agent_status done | 与计划完整度**不一致** |

这比「模板字段多一点少一点」更严重：交付叙事上「有规格无计划」，交接与复盘会断。

## 5. 建议落地的模板改动（按优先级）

| ID | 优先级 | 改什么 |
|----|--------|--------|
| T1 | P0 | `plan.md` 待办占位改成不可敷衍的示例；howto 写明批准前待办≥1 条真实项 |
| T2 | P0 | `checkTopic`/`start_work` 增加 plan 空壳检测（至少 warn） |
| T3 | P1 | `spec.md` 跨系统契约下增加调用链/字段/失败 三行注释范例 |
| T4 | P1 | `clarify.md` 现状节提示读 AGENTS「先看哪里」 |
| T5 | P2 | `specs-system.md` 注明小改可折叠非目标 |

## 6. 产物路径（便于打开核对）

```text
design-docs/bh-dev-assist/real-stock-low-banner/     # 反例：计划空、已 done
design-docs/bh-dev-assist/real-brand-filter/         # 正例：两仓筛选
design-docs/bh-dev-assist/real-inline-stock-edit/    # 正例：三仓写路径
design-docs/bh-dev-assist/real-product-off-shelf/    # 正例：状态快捷操作
```

本报告副本：`design-blend-heart/show_docs/REVIEW-templates-real-reqs-2026-07-21.md`
