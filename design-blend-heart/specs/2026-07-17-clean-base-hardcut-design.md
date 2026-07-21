# Design: 干净底座硬切（config / AGENTS / .opencode）

> Date: 2026-07-17  
> Status: **Accepted**（已实现 hardcut）  
> Approach: **A 硬切** + **方案 1 Pack 中心**  
> Supersedes conflicting bits in `2026-07-17-company-pack-platform-spec.md` where noted.

## 1. Problem

Pack 平台（`user.yaml` + `packs.yaml` + `resolveMount`）已落地，但仍叠在旧双轨上：`profiles/`、`workflows.yaml`、`env.active_profile`、`opencode.*.json` merge、硬编码 `ROUTES`、`bh-skill-test`、过胖的 pack 字段（`help`/`profile`/`plugin`/`contributes`）。底座不干净，新人与维护者仍会问「改哪个文件」。

## 2. Goals

1. 使用者日常只碰 **`config/user.yaml` + `overrides.local.yaml`**。
2. Pack 定义字段 **形状统一**；挂载只认 `packs.yaml` ⊕ `user.yaml`。
3. **开题 / 新 session** 选 Pack → **立即 reload**；中途禁止换 Pack。
4. 删除双轨与实验噪音，恢复可维护的干净底座。

## 3. Non-goals

- 不做远程 marketplace UI。
- 不把各 Pack 的 `.opencode/commands/**` 按 Pack 物理隔离（OpenCode 命令发现是全局的；靠 skill permission + 开题入口约束）。
- 不在本设计中重写 modules 内容或 BMAD/Superpowers 技能正文。

## 4. Decisions locked

| 决策 | 选择 |
|------|------|
| 清理力度 | **A 硬切**（无长期 dual-read） |
| 结构方案 | **1 Pack 中心**（保留瘦 env / modules / capabilities / registry / manifest） |
| Pack 上的 `plugin` | **B：删除**；宿主插件固定在 `opencode.json`，按 `active_pack` 空转 |
| 排除 common | 可选 `include_common: false`（默认 `true`） |
| Reload | 开题边界 **立即** reload；`session.idle` 非产品主路径 |
| skills path 粒度 | 支持多 skill **父目录**，也支持 **单个 skill 目录**（内含 `SKILL.md`） |

## 5. Architecture

```mermaid
flowchart TB
  User[user.yaml] --> Mount[resolveMount]
  Packs[packs.yaml] --> Mount
  Mount --> OC[opencode.json_runtime]
  Welcome[开题确认] -->|立即reload| OC
  HostPlugins[opencode.json_plugin固定列表] --> Runtime[OpenCode]
  OC --> Runtime
```

### 5.1 `config/` keep / delete

**Keep (trimmed):**

| File | Role |
|------|------|
| `user.yaml` (+ example) | `active_pack`, `enabled_packs`, `skills_extra`, `experimental_packs` |
| `packs.yaml` | Pack SSOT（见 §6） |
| `env.yaml` | version / locale / knowledge / `design_docs.root` only — **no** `active_profile`, **no** `defaults.workflow/entry_*` |
| `modules.yaml` | filesystem module enablement（not pack selection） |
| `capabilities.yaml` | base capability INDEX |
| `registry.yaml` | agent/hourly IDs only；drop duplicated `external_packs` mirror fields |
| `manifest.yaml` | entrypoint index aligned to new SoT |
| `project_map.md`, `systems-graph.md` | session required |
| `overrides.local.yaml(.example)` | machine paths |
| `pack-indexes/` | optional browse, non-runtime |

**Delete:**

- `config/profiles/`（entire）
- `config/workflows.yaml`
- repo-root `opencode.bmad.json`, `opencode.superpowers.json`

### 5.2 `.opencode/` keep / delete

**Keep:** `bh-pack-mount-lib.js`, `bh-pack-skills.js`, `bh-route-lib.js`（ROUTES from packs）、`bh-session-welcome.js`（确认后立即 reload）、`superpowers.js`（bootstrap only；gated by `active_pack`）、`agents/`、`commands/`、`skills/{common,bmad,shared}/`。

**Remove from production / delete after merge:**

- `bh-skill-test` from `opencode.json` `plugin[]`
- `bh-skill-perms.js`（fold into mount-lib / pack-skills）
- `legacyResolveMount` and any `active_profile` dual-read
- Hardcoded absolute `skills.paths` in committed `opencode.json`（plugin injects at runtime）
- Debug JSON artifacts as needed

**Host plugins always registered**（example）:

```json
"plugin": [
  "./plugins/bh-session-welcome.js",
  "./plugins/bh-pack-skills.js",
  "./plugins/superpowers.js"
]
```

No per-pack add/remove of `superpowers.js`.

## 6. Pack schema（统一形状）

```yaml
packs_version: 1

common_skills:
  - .opencode/skills/common

packs:
  <id>:
    label: string                 # required — 开题展示
    entry: string                 # required — 入口名
    entry_type: agent | skill     # required
    output: string                # required — 产物根（相对 blend-heart）
    skills: [path, ...]           # required — 可为 []
    allow: [pattern, ...]         # optional — 省略则对挂载目录扫描到的 skill 名全部 allow；其余 *
    include_common: true|false    # optional — default true
    route_id: string              # optional — 开题序号 "1"|"2"|...
    status: official|experimental # optional — default official
```

**Removed from pack:** `help`, `profile`, `entry_agent`, `plugin`, `contributes`.

### 6.1 Mount formula

```
paths = (include_common != false ? common_skills : []) + pack.skills + user.skills_extra
```

Each path is either:

- a **parent** of many `*/SKILL.md`, or
- a **single skill directory** containing `SKILL.md`.

OpenCode scans `**/SKILL.md` under each `skills.paths` entry.

### 6.2 Permissions

- Start from `"*": deny`
- If `allow` present: apply those patterns as `allow`
- Else: `allow` every skill name discovered under resolved paths
- Name collision across paths: flow/pack paths win over common；record `dropped` in debug

### 6.3 Example

```yaml
packs_version: 1
common_skills:
  - .opencode/skills/common
packs:
  dev-orch:
    label: "dev-orch（日常默认）"
    entry: dev-coordinator
    entry_type: agent
    output: ../design-docs/dev-orch
    skills: []
    route_id: "1"
  bmad:
    label: "bmad（长文档 / 审计向）"
    entry: bmad-help
    entry_type: skill
    output: ../design-docs/bmad-output
    skills: [.opencode/skills/bmad]
    allow: ["bmad-*"]
    route_id: "2"
  superpowers:
    label: "superpowers（探索 / 计划驱动）"
    entry: using-superpowers
    entry_type: skill
    output: ../design-docs/superpowers
    skills: [vendor/superpowers/skills]
    route_id: "3"
```

## 7. Runtime flow

1. New empty session → welcome lists packs from `packs.yaml`（`route_id` / label）。
2. User confirms → `applyPackRoute(packId)` writes **only** `user.active_pack`（and syncs `opencode.json` default_agent when `entry_type: agent`）。
3. `resolveMount` → write skills/permission into config。
4. **Immediate** `reloadOpencodeInstance`。
5. Session locked to that pack for the topic； mid-session switch forbidden — must close and open new session。

CLI: `node scripts/apply-pack-route.mjs <packId>`（ids: `dev-orch|bmad|superpowers`；旧 profile 别名可在实现期短暂兼容后删除文档）。

## 8. AGENTS.md

Short session contract:

- Workspace one-liner
- Hard rules including: pack lock, `user.yaml` as selection SoT, Chinese for user
- Pack entry table
- On-demand links only

Remove migration/`active_profile` dual-write language.

## 9. Error handling

| Case | Behavior |
|------|----------|
| Missing `packs.yaml` | Fail loud（no legacy fallback） |
| Unknown `active_pack` / not in `enabled_packs` | No pack skills mounted； welcome prompts re-pick |
| Missing skill path | Skip； debug `missing_paths` |
| Experimental id collides official | Official wins； debug warning |

## 10. Testing / verification

1. Open-topic 1/2/3 → correct `active_pack` → immediate reload → debug paths match pack。
2. bmad mounts bmad tree； superpowers mounts vendor； dev-orch only common（unless `include_common: false` test pack）。
3. Single-skill path config discovers exactly one name。
4. No `profiles/`、no merge json； doctor does not require them。
5. Day1: only `overrides.local` + `user.yaml`。

## 11. Success criteria

- ≤2 user-facing config files for daily use。
- Every pack shares the same field shape。
- No silent mid-session pack switch。
- Maintainers extend packs via `packs.yaml` + skill dirs only。

## 12. Spec self-review

- [x] No TBD placeholders for locked decisions
- [x] `plugin` on pack removed consistently with host-plugin decision
- [x] `include_common` covers exclude-common extreme case
- [x] Hard-cut contradicts older dual-read wording — this doc wins
- [x] Scope limited to config / AGENTS / .opencode cleanup, not skill content rewrite

## 13. Implementation follow-up

After user approves this file → invoke **writing-plans** for a step-by-step implementation plan（no coding until that plan is approved/executed per user）。
