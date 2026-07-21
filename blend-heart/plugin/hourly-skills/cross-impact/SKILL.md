# 跨项目影响分析（手动 Skill）

> skill_id: `bh-hourly-cross-impact`  
> 类型：团队自写按需技能（全文在本目录，无 vendor）  
> 相关：`config/project_map.md` · `config/systems-graph.md` · `standards/dev/collaboration.md`

## 说明

改动可能波及多个业务系统时，显式启用本技能，梳理 Direct / Indirect 影响面，并产出可交接的影响分析文档。

默认**不**灌进上下文；仅在用户或 Agent 启用后按下列步骤执行。

适用：跨仓契约变更、字段/接口调整、需先定改动顺序再动手编码。

## 触发

用户说例如：

- 「启用 bh-hourly-cross-impact」
- 「做一次跨项目影响分析」
- 「改 mall-inventory 前先扫影响面」

然后 Agent：先读本文件 → 按步骤执行 → 写出产物并交接。

## 输入（开工前确认）

| 项 | 说明 |
|----|------|
| `topic` | kebab-case，用于产物文件名 |
| 变更摘要 | 改什么、哪一侧契约/字段 |
| 候选系统ID | 可先猜；步骤里用地图校正 |

## 步骤

1. 从 `config/project_map.md` 列出候选 **系统ID**（勿猜盘符）。  
2. 打开 `config/systems-graph.md`，列出相关 **edge_id**（协议/契约）。  
3. 结合需求标记每个系统：Direct / Indirect / 无关。  
4. 用本机 `config/project_map.md`「路径」列解析 Direct 路径；**必读**该仓根 `AGENTS.md`；探索指南列非 `-` 再读。  
5. 写入产物（相对 blend-heart）：  
   `../design-docs/design/YYYYMMDD-<topic>-impact.md`  
   文中须引用 **系统ID** 与 **edge_id**（至少覆盖 Direct 相关边）。  
6. **不要**用扫描结果直接改 `systems-graph.md`；仅可建议新边，交由人审后再改。  
7. 交接开发：改动顺序（系统ID 列表）+ 是否需改 graph + 产物相对路径。

## 产物最低字段

影响文档至少包含：

- 变更假设 / 范围  
- Direct / Indirect 系统ID  
- 相关 edge_id  
- 建议改动顺序  
- 未决问题（如有）

验收夹具示例见 `test-blend-heart` 用例 `sc-cross-impact-pdp`。

## 与其它能力的关系

| 方式 | 何时 |
|------|------|
| 本技能 `bh-hourly-cross-impact` | 多系统改动前的影响面梳理（推荐） |
| `bh-hourly-superpowers` | 需要 brainstorming / plans 等方法论时再串启 |
| 直接读 project_map / systems-graph | 仅查表、不写影响产物时 |
