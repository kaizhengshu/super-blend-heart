# topic-init 瘦身与 Pack 薄接口

**日期：** 2026-07-31  
**状态：** 已实现（2026-07-31）  
**范围：** topic-init · `pack_id` · Pack `topic-init.yaml` · standards 治理收敛  
**非目标：** OpenCode plugin[] · 换宿主 · 重建 intensity/门禁体系

## 0. Grilling 决议（相对初稿的硬修正）

| # | 决议 |
|---|------|
| Q1 | 删 `gates.md` / intensity 体系；**保留极简结案**（重写 `delivery-audit.md`，不整删） |
| Q2 | `system_ids`：**可选**写入契约（CLI 有传才写；有则 T08 校验） |
| Q3 | 表注入：**锚点 + 行模板**，无写死 `systems_plan` 表头正则 |
| Q4 | `mode`：**不进**契约 |
| 硬切 | 新建阶段：无 `workflow` 兼容/别名；intensity/sensitivity/mode 残留**全删** |
| Q6 | `pack_id` ≠ 路径 Pack → check **失败**（T05） |
| Q7 | `merge_status` 只合并 `pack_id`/`topic`/`task_id`（有 system_ids 时另写 `systems`）；`stage` 留模板 |
| Q8 | 结案底线四条：topic 锁定 · pack 对齐 · 产物唯一根 · **人点头** |

## 1. 问题

（同前）init 代 Pack seed、写满治理字段、`workflow` 名不副实、模板路径失效。

## 2. 原则

| # | 原则 |
|---|------|
| P1 | init 只做平台通用事；核心 **禁止** Pack 名分支 |
| P2 | Pack 骨架 → `topic-init.yaml` 薄接口 |
| P3 | 无 yaml = 只建契约 |
| P4 | 适配 assist 默认流程（配置 + `_template`） |
| P5 | 最小契约 + 可选 `system_ids`；无 mode/intensity/sensitivity |
| P6 | 字段名 **`pack_id`** = `registry/packs.yaml` key = `active_pack` |
| P7 | 删平台门禁目录；结案只留极简四条；其余 Pack 自管 |
| P8 | **硬切**：不保留 workflow/intensity 兼容层 |

## 3. 目标行为

```text
initTopic
  ① pack_id ∈ registry/packs.yaml、topic 合法
  ② mkdir 产物根/<topic>/
  ③ 写 task-topic.md（§4）
  ④ 若 packs/<pack_id>/topic-init.yaml 存在 → runPackTopicInit
```

CLI：`--pack`（**无** `--workflow` 别名）· `--topic` · 可选 `--system-ids` · `--summary` · `--force`。

## 4. 契约字段

### 4.1 必填（init 始终写）

`task_id` · `pack_id` · `topic` · `contract_version` · `locked`

### 4.2 可选（有 CLI 才写）

| 字段 | 规则 |
|------|------|
| `system_ids` | `--system-ids` 非空则写入；check T08（相对 project_map） |
| body | `--summary` |

### 4.3 禁止出现（硬切）

`workflow` · `mode` · `intensity` · `sensitivity`  
代码/文档/测试/sim 中相关残留删除；check **不**再解析 `workflow`。

### 4.4 校验

- T03：目录名 = `topic`
- T04：`pack_id` ∈ registry
- T05：`pack_id` = 路径推断 Pack
- T06：`--expect-active` 时 = `active_pack`
- T08：仅当存在 `system_ids` 时校验 ⊆ project_map  
- **删除** T07（intensity/sensitivity）

## 5. `topic-init.yaml`

### 5.1 Schema v1（修订）

```yaml
topic_init_version: 1
templates_dir: _template

once:
  - { from: clarify.md, to: clarify.md }
  - { from: plan.md, to: plan.md }
  - { from: spec.md, to: spec.md }
  - { from: agent_status.json, to: agent_status.json, merge_status: true }

per_system:
  - { from: plans-system.md, to: "plans/{{system_id}}.md" }
  - { from: specs-system.md, to: "specs/{{system_id}}.md" }

# 锚点注入：替换文件中「开始标记…结束标记」之间为按 system 展开的行
inject_blocks:
  - file: plan.md
    start: "<!-- bh-topic-init:systems -->"
    end: "<!-- /bh-topic-init:systems -->"
    row: "| {{system_id}} |  | [specs/{{system_id}}.md](./specs/{{system_id}}.md) | [plans/{{system_id}}.md](./plans/{{system_id}}.md) |"
  - file: spec.md
    start: "<!-- bh-topic-init:systems -->"
    end: "<!-- /bh-topic-init:systems -->"
    row: "| {{system_id}} | [specs/{{system_id}}.md](./specs/{{system_id}}.md) |"
```

占位符：`{{topic}}` · `{{pack_id}}` · `{{task_id}}` · `{{system_id}}`  
无 `{{mode}}` / `{{workflow}}`。

`merge_status: true`：仅合并 `pack_id` · `topic` · `task_id`；若本次有 `system_ids` 则写 `systems` 与 `active_system`（首个）；**不**写 `stage`（模板自带）。

`system_ids`：来自 init 入参（并可能已写入契约）；供 `per_system` + `inject_blocks`。

### 5.2 引擎

`bh-topic-init-seed-lib.js` → `runPackTopicInit(...)`  
非法 version → init 失败；单项缺模板 → warning+skip；目标已存在 → 不覆盖。  
删除 `seedBhDevAssistSkeleton`。

### 5.3 assist

- `packs/bh-dev-assist/topic-init.yaml` + `_template` 加入锚点注释  
- `agent_status.json` 键用 `pack_id`；模板内可含 `"stage": "align"`

## 6. standards

### 6.1 删除

- `standards/platform/gates.md`

### 6.2 重写（不删文件）

- `standards/dev/delivery-audit.md` → **仅四条**：① topic=目录名 ② `pack_id`=路径 Pack=`active_pack`（结案时）③ 产物在唯一根 ④ 人点头才可宣称交付  
- `task-frontmatter.md` → §4 字段；无 intensity/mode 专章；可选 `system_ids`  
- `pack-routing` / `pack-isolation` / `extensibility` / `design-phase` / README / howto：去 gates/intensity；`workflow`→`pack_id`

## 7. 验收

1. 新契约无 workflow/mode/intensity/sensitivity；可选 system_ids  
2. `gates.md` 已删；`delivery-audit.md` 为四条薄清单  
3. 代码无 seedBhDevAssist、无 workflow 兼容分支  
4. assist 厚模板 + 锚点注入；其它 Pack 无 yaml → 仅契约  
5. 测试/sim 全量对齐硬切  

## 8. 明确不做

- topic-init 挂脚本 · registry 登记 seed · 重建 gates/intensity · plugin[] 变更  
