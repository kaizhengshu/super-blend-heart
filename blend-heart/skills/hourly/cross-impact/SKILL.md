# 跨项目影响分析（手动 Skill）

> skill_id: `bh-hourly-cross-impact`  
> 类型：团队自写按需技能（全文在本目录，无 vendor）  
> 相关：`config/project_map.md` · 仓根 `AGENTS.md` · `standards/dev/collaboration.md`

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
2. 对每个候选：读仓根 `AGENTS.md`（及探索指南若有），从中摘出依赖/被依赖关系（勿臆造底座内 graph 文件）。  
3. 结合需求标记每个系统：Direct / Indirect / 无关。  
4. 用本机 `config/project_map.md`「路径」列解析 Direct 路径；深读相关模块代码核对待办契约。  
5. 写入产物（相对 blend-heart）：  
   `../design-docs/design/YYYYMMDD-<topic>-impact.md`  
   文中须引用 **系统ID**，并写清依赖方向与建议改动顺序。  
6. 交接开发：改动顺序（系统ID 列表）+ 产物相对路径 + 未决问题。

## 产物最低字段

影响文档至少包含：

- 变更假设 / 范围  
- Direct / Indirect 系统ID  
- 依赖关系摘要（来自 AGENTS / 代码，非底座 graph 文件）  
- 建议改动顺序  
- 未决问题（如有）

验收夹具示例见 `test-blend-heart` 用例 `sc-cross-impact-pdp`。

## 与其它能力的关系

| 方式 | 何时 |
|------|------|
| 本技能 `bh-hourly-cross-impact` | 多系统改动前的影响面梳理（推荐） |
| Pack `superpowers` | 需要 brainstorming / plans 等方法论时另开 Pack（勿中途窜） |
| 直接读 `config/project_map.md` + 仓根 AGENTS | 仅查表、不写影响产物时 |
