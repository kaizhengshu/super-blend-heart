> 正式 Spec（干净底座硬切定稿）：[`2026-07-17-clean-base-hardcut-design.md`](./2026-07-17-clean-base-hardcut-design.md)  
> 冲突时以硬切 design 为准。

# Spec: blend-heart 公司 Pack 平台

> Status: Accepted for implementation (plan Implement 2026-07-17)  
> Supersedes draft notes in `2026-07-17-pack-skill-mount.md` where they conflict.

## 1. Problem

公司统一使用 OpenCode。各团队有独立开发流程与经验工具。若各自改配置、各自挂技能，则：

- 接入成本高、交流成本高
- 公司模板与通用能力无法沉淀
- 新 AI 能力无法在统一入口研究与集成
- 重复造轮子、上下文被无关 Pack 技能污染

## 2. Goals

1. **底座**：外层统一管理、通用工具与公司模板。
2. **Pack**：内层接入各团队/方法流程（正式 + 试验）。
3. **挂载权威**：仅配置声明的 paths 进入 OpenCode `skills.paths`；无「目录即挂载」。
4. **使用者 ≤2 文件**：`overrides.local.yaml` + `config/user.yaml`。
5. **统一宿主**：CLI / welcome 开题 / plugin `config` hook 共用 `resolveMount`；禁止每 Pack 各自硬编码挂载。

## 3. Non-goals

- 不做 oh-my-opencode 式单一超级编排统治所有方法论。
- 本阶段不实现远程 marketplace UI；试验 Pack 以本地路径 + `user.yaml` 声明为准。
- 不强制重命名磁盘上已有 skill 目录（同名运行时去重即可）。

## 4. Product positioning

blend-heart = 公司 OpenCode 上的 **方法与能力底座**（内部 Method Marketplace + Pack 路由器/隔离器）。

## 5. Architecture precedents

| Layer | Precedent | Use |
|-------|-----------|-----|
| Pack model | Claude Plugins / Marketplace, wshobson/agents | Pack = installable contribution unit; discover ≠ always-on |
| Config layers | OpenCode config priority + Backstage `*.local.yaml` | `local > user > base`; deep-merge objects; replace arrays |
| Mount technique | obra/superpowers `config` hook | One host applies paths; packs only declare |
| Avoid | Single mega-orchestrator | Router + isolator only |

## 6. Governance (hybrid C)

| Kind | How it enters | Visibility |
|------|---------------|------------|
| **official** | PR → Maintainer → `config/packs.yaml` + skills tree | Listed for all; enable via `enabled_packs` / route |
| **experimental** | Team declares under `user.yaml` `experimental_packs` or local path | Only that user/team; not company-default |
| **graduate** | Experimental → PR to official registry; obey common/shared + naming | After review |

## 7. Config sources of truth

```
config/overrides.local.yaml   # gitignored — machine paths
config/user.yaml              # active_pack, enabled_packs, skills_extra, experimental_packs
config/packs.yaml             # Pack SSOT (official + registered experimental templates)
```

Merge precedence for mount resolution inputs: **local overlay fields do not change pack skill lists**; pack mount reads **user ⊕ packs** (user wins for `active_pack` / extras). Path overrides for repos stay in `overrides.local.yaml` only.

### 7.1 `config/user.yaml`

```yaml
active_pack: dev-orch          # pack id (= workflow id)
enabled_packs: [dev-orch, bmad, superpowers]
skills_extra: []               # extra path strings relative to blend-heart root
experimental_packs: {}         # optional local pack defs (see schema)
```

### 7.2 `config/packs.yaml`

```yaml
packs_version: 1
common_skills_paths:
  - .opencode/skills/common
packs:
  <pack_id>:
    status: official | experimental
    profile: <legacy profile id for dual-read>
    entry_agent: <optional default_agent>
    help: <optional>
    output: <design-docs path>
    plugin: <optional opencode plugin path, e.g. ./plugins/superpowers.js>
    contributes:
      skills_paths: [<rel paths>]   # flow + optional shared refs
      skill_permission:             # OpenCode permission.skill map
        "*": deny
        "bmad-*": allow
```

No parallel `skill-mounts.yaml`.

### 7.3 Dual-read migration

1. **Read**: `user.active_pack` if set; else map `env.active_profile` → pack via `packs.*.profile`.
2. **Write on route confirm**: set both `user.active_pack` and `env.active_profile` (keep profiles working).
3. **Hard-cut later**: stop requiring profiles for mount; profiles may remain as UI labels only.

## 8. Skills layout

On disk under `.opencode/skills/`:

| Dir | Role |
|-----|------|
| `common/` | Company-wide skills (always eligible when pack mounts common) |
| `<flow>/` | Pack-owned (e.g. `bmad/`) |
| `shared/` | Cross-flow reusable trees; **must be listed on each consuming pack’s `skills_paths`** |

Vendor packs (e.g. superpowers) may live outside `.opencode/skills/` but must appear in `packs.yaml` `skills_paths`.

**Authority**: only paths listed for the resolved mount set are applied. Empty dirs are skipped.

## 9. Mount algorithm `resolveMount(root)`

Inputs: merged user + packs (+ optional experimental from user).

1. Resolve `active_pack` (dual-read §7.3).
2. If pack missing or not in `enabled_packs` (when list non-empty) → treat as deny-all pack skills; still apply `common` only if pack declares it.
3. Build ordered path list:
   - `common_skills_paths` (from packs.yaml) if pack includes them or pack is configured to use common
   - pack `contributes.skills_paths`
   - `user.skills_extra`
   - experimental pack paths if `active_pack` is experimental
4. Filter to existing absolute paths; dedupe by resolved absolute path.
5. **Name collision**: scan `SKILL.md` parents; if same skill name in multiple roots, **keep flow (later / pack-specific) over common**; record `dropped: [{ name, from, kept }]`.
6. Emit:
   - `skills.paths` (absolute preferred for OpenCode reliability)
   - `permission.skill` from pack `skill_permission` (+ allow names under skills_extra as explicit allows if prefixed, else paths only — default: extras inherit `*` deny unless patterns provided)
7. Debug JSON: `.opencode/bh-pack-skills-debug.json` with `active_pack`, `paths`, `skills`, `dropped`.

### 9.1 Reload

After route confirm / CLI mount write: prefer defer `instance.dispose` to `session.idle` (existing `reloadOpencodeInstance` pattern). Do not dispose inside `chat.message`.

### 9.2 Callers

| Caller | Role |
|--------|------|
| `bh-pack-skills` plugin `config` hook | Apply mount every load |
| `applyPackRoute` / welcome | Write user+env, apply mount to `opencode.json`, reload |
| `scripts/bh-mount-skills.mjs` | CLI same lib |
| `bh_debug_pack_skills` tool | Debug only |

### 9.3 Superpowers plugin

- **Must not** unconditionally push `skills.paths` when inactive.
- Bootstrap message transform: only when `active_pack === superpowers` (or legacy profile `superpowers-try`).
- Plugin file may still be listed in `opencode.json` only when that pack is active (existing route behavior), or always loaded but no-op when inactive — prefer **list when active** to match current UX.

## 10. Error handling

- Missing `packs.yaml`: fall back to legacy profile mount (dual-read) and log in debug `source: legacy-fallback`.
- Missing skill path: skip path; list under debug `missing_paths`.
- Unknown `active_pack`: deny pack skills; keep hourly commands unaffected.
- Experimental pack id colliding with official id: official wins; debug warning.

## 11. Testing / verification

1. Switch route to bmad → debug shows bmad paths + `bmad-*` allows; no superpowers paths.
2. Switch to superpowers → vendor skills path present; bootstrap only then.
3. Switch to default → no bmad/superpowers paths; permission deny pack skills.
4. Add `skills_extra` path with a test skill → appears when file exists.
5. Place same skill name under `common/` and flow → flow kept, `dropped` recorded.
6. CLI `node scripts/bh-mount-skills.mjs` matches plugin mount.

## 12. Success criteria

- New user touches ≤2 config files to onboard.
- Maintainers extend Pack via `packs.yaml` + skills dirs / vendor path — not a new mount plugin per pack.
- Official vs experimental governance is documented and enforceable by config shape.

## 13. Self-review

- [x] Precedents named and mapped
- [x] Governance C explicit
- [x] SSOT files listed; no parallel skill-mounts
- [x] Dual-read then hard-cut migration
- [x] Collision rule: flow > common
- [x] Reload / dispose constraint from prior lessons
- [x] Non-goals prevent mega-orchestrator scope creep
