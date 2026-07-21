# Clean Base Hardcut Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hard-cut blend-heart to a clean Pack-centric base: unified `packs.yaml` schema, `user.yaml`-only selection, no profiles/workflows/merge JSON dual-track, host plugins fixed in `opencode.json`, open-topic immediate reload.

**Architecture:** `resolveMount` reads only `user.yaml` ⊕ `packs.yaml` (new schema). Routes are generated from packs. `applyPackRoute` writes `user.active_pack` only (no `env.active_profile`). Superpowers bootstrap plugin stays always registered and no-ops unless `active_pack=superpowers`.

**Tech Stack:** Node.js ESM plugins under `.opencode/plugins/`, YAML config under `config/`, OpenCode `skills.paths` + `permission.skill`.

**Spec:** [`../specs/2026-07-17-clean-base-hardcut-design.md`](../specs/2026-07-17-clean-base-hardcut-design.md)

## Global Constraints

- Hard cut: no long-term dual-read of `active_profile` / `legacyResolveMount`.
- Pack fields only: `label`, `entry`, `entry_type`, `output`, `skills`, optional `allow`, `include_common` (default true), `route_id`, `status`.
- No `plugin` / `help` / `profile` / `contributes` on packs.
- Pack switch = new session only; open-topic reload is immediate.
- `skills` path entries may be multi-skill parents or single-skill dirs containing `SKILL.md`.
- Prefer project docs under `_kai_bh_design/` and existing howto paths; do not invent parallel skill-mounts.yaml.
- Git may be unavailable in this workspace; skip commit steps if `git status` fails, still complete code/docs.

## File map

| File | Responsibility |
|------|----------------|
| `config/packs.yaml` | New schema SSOT |
| `config/user.yaml` | Selection only |
| `.opencode/plugins/bh-pack-mount-lib.js` | parse + `resolveMount` + apply + writeUser |
| `.opencode/plugins/bh-pack-skills.js` | OpenCode config hook |
| `.opencode/plugins/bh-route-lib.js` | routes from packs; applyPackRoute |
| `.opencode/plugins/bh-session-welcome.js` | open-topic + immediate reload |
| `.opencode/plugins/superpowers.js` | bootstrap gated by active_pack |
| `.opencode/opencode.json` | fixed plugin list; no absolute skills.paths |
| `scripts/apply-pack-route.mjs` / `bh-mount-skills.mjs` | CLI |
| `AGENTS.md`, howto, doctor | user-facing + health |
| DELETE | `config/profiles/`, `workflows.yaml`, `opencode.bmad.json`, `opencode.superpowers.json`, `bh-skill-perms.js` (after fold) |

---

### Task 1: Rewrite `config/packs.yaml` to unified schema

**Files:**
- Modify: `config/packs.yaml`
- Modify: `config/user.yaml` (ensure keys match; no profile refs)

**Interfaces:**
- Produces: packs document shape consumed by `parsePackYaml` / `resolveMount` in Task 2

- [ ] **Step 1: Replace `config/packs.yaml` with:**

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
    skills:
      - .opencode/skills/bmad
    allow:
      - "bmad-*"
    route_id: "2"

  superpowers:
    label: "superpowers（探索 / 计划驱动）"
    entry: using-superpowers
    entry_type: skill
    output: ../design-docs/superpowers
    skills:
      - vendor/superpowers/skills
    route_id: "3"
```

- [ ] **Step 2: Ensure `config/user.yaml` looks like:**

```yaml
active_pack: dev-orch
enabled_packs:
  - dev-orch
  - bmad
  - superpowers
skills_extra: []
experimental_packs: {}
```

- [ ] **Step 3: Smoke-read with node**

Run from `blend-heart/`:

```bash
node -e "import { parsePackYaml } from './.opencode/plugins/bh-pack-mount-lib.js'; import fs from 'fs'; const d=parsePackYaml(fs.readFileSync('config/packs.yaml','utf8')); console.log(Object.keys(d.packs), d.common_skills, d.packs.bmad.skills);"
```

Expected: keys `dev-orch,bmad,superpowers`; `common_skills` array; `bmad.skills` includes `.opencode/skills/bmad`.  
(If parser still expects old `contributes` keys, Task 2 will fix — this step may fail until Task 2; then re-run.)

- [ ] **Step 4: Commit** (if git available)

```bash
git add config/packs.yaml config/user.yaml
git commit -m "config: unify packs.yaml schema for clean base hardcut"
```

---

### Task 2: Update `resolveMount` for new schema (hard cut)

**Files:**
- Modify: `.opencode/plugins/bh-pack-mount-lib.js`
- Create: `scripts/_test-resolve-mount.mjs` (temporary smoke; delete in Task 8 or keep under `verification/`)
- Delete later: legacy helpers that read `contributes` / `profile` / `legacyResolveMount`

**Interfaces:**
- Consumes: packs.yaml from Task 1
- Produces:
  - `resolveActivePackId(root) -> { packId, source }` — **only** `user.active_pack` (fallback: first enabled or `dev-orch` if missing file defaults)
  - `resolveMount(root) -> { active_pack, paths, paths_abs, skill_permission, skills, dropped, missing_paths, entry, entry_type, label, route_id, include_common, legacy_fallback: false }`
  - Mount paths = `(include_common !== false ? common_skills : []).concat(pack.skills).concat(user.skills_extra)`
  - Permissions: `{"*":"deny"}` then either `allow` patterns or auto-allow scanned names under paths

- [ ] **Step 1: Write failing smoke script `verification/scripts/test-resolve-mount.mjs`:**

```js
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveMount } from "../../.opencode/plugins/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const m = resolveMount(root);
if (!m.active_pack) throw new Error("no active_pack");
if (m.legacy_fallback) throw new Error("legacy_fallback must be false");
if (!("entry" in m) && m.entry !== undefined) {
  /* entry required on mount result for routing */
}
console.log(JSON.stringify({
  active_pack: m.active_pack,
  paths: m.paths,
  entry: m.entry,
  entry_type: m.entry_type,
  permKeys: Object.keys(m.skill_permission || {}),
}, null, 2));
```

- [ ] **Step 2: Run smoke (expect fail or wrong shape until implement)**

```bash
node verification/scripts/test-resolve-mount.mjs
```

- [ ] **Step 3: Implement mount-lib changes (minimal)**

In `bh-pack-mount-lib.js`:

1. Remove `legacyResolveMount` and any `profile` / `contributes.skills_paths` / `contributes.skill_permission` reads.
2. Read `common_skills` (fallback alias `common_skills_paths` only if you want one-release alias — **prefer not**; hard cut = `common_skills` only).
3. For pack `skills` array (not `contributes`).
4. `include_common`: if pack has `include_common: false`, skip `common_skills`.
5. `allow`: if array non-empty, build permission from patterns; else scan skill names under existing paths and allow each; always `"*": "deny"` first.
6. Expose `entry`, `entry_type`, `label`, `route_id` on mount result from pack def.
7. `resolveActivePackId`: if `user.active_pack` set and exists in packs → use it; else if missing user file, default `dev-orch`; **do not** read `env.active_profile`.
8. If `packs.yaml` missing → throw or return hard error object with empty paths and `error: "missing packs.yaml"` — no legacy.

- [ ] **Step 4: Re-run smoke for each pack**

```bash
# set active_pack via rewriting user.yaml or a tiny loop in the test script
node verification/scripts/test-resolve-mount.mjs
```

Expected for `bmad`: paths include `.opencode/skills/common` and `.opencode/skills/bmad`; permission has `bmad-*` allow.  
Expected for `superpowers`: vendor path present; many skill names allowed.  
Expected for `dev-orch`: only common (skills may be empty list).

- [ ] **Step 5: Commit**

```bash
git add .opencode/plugins/bh-pack-mount-lib.js verification/scripts/test-resolve-mount.mjs
git commit -m "feat: hard-cut resolveMount to unified packs schema"
```

---

### Task 3: Routes + `applyPackRoute` write only `user.yaml`

**Files:**
- Modify: `.opencode/plugins/bh-route-lib.js`
- Modify: `.opencode/plugins/bh-pack-skills.js` (drop re-exports from `bh-skill-perms` if any)
- Modify: `scripts/apply-pack-route.mjs`

**Interfaces:**
- Consumes: `loadPackConfig` / `resolveMount` / `writeUserActivePack` from mount-lib
- Produces: `listRoutes()`, `parseRouteChoice()`, `applyPackRoute(root, packIdOrAlias)` writing user + opencode.json

- [ ] **Step 1: Replace hardcoded `ROUTES` with builder**

```js
export function buildRoutesFromPacks(blendHeartRoot) {
  const { packs } = loadPackConfig(blendHeartRoot);
  /** @type {Record<string, { id: string, packId: string, label: string, entry: string, entry_type: string, agent?: string, aliases: string[] }>} */
  const routes = {};
  for (const [packId, def] of Object.entries(packs || {})) {
    if (!def || typeof def !== "object") continue;
    const id = String(def.route_id || packId);
    const aliases = [packId, id, String(def.entry || "")].filter(Boolean);
    routes[packId] = {
      id,
      packId,
      label: String(def.label || packId),
      entry: String(def.entry || ""),
      entry_type: String(def.entry_type || "skill"),
      agent: def.entry_type === "agent" ? String(def.entry) : undefined,
      aliases,
    };
  }
  return routes;
}
```

Keep `ROUTES` as a lazy getter or rebuild each call from disk (prefer rebuild each `applyPackRoute` / `listRoutes` so YAML edits apply without restart of Node CLI).

- [ ] **Step 2: Change `applyPackRoute`**

- Resolve input to `packId` via aliases / route_id / pack key.
- `writeUserActivePack(root, packId)` only — **remove** `env.yaml` `active_profile` writes.
- Fixed plugins always:

```js
oc.plugin = [
  "./plugins/bh-session-welcome.js",
  "./plugins/bh-pack-skills.js",
  "./plugins/superpowers.js",
];
```

- Do **not** add/remove superpowers by pack.
- `default_agent`: if mount/pack `entry_type === "agent"` → `entry`; else `"build"`.
- `applyMountToConfig(oc, resolveMount(root))`.

- [ ] **Step 3: Update CLI help**

`scripts/apply-pack-route.mjs` usage: `dev-orch|bmad|superpowers` (optional map old `default`→`dev-orch`, `bmad-try`→`bmad`, `superpowers-try`→`superpowers` for one release in parse only).

- [ ] **Step 4: Manual verify**

```bash
node scripts/apply-pack-route.mjs bmad
node scripts/bh-mount-skills.mjs
node scripts/apply-pack-route.mjs dev-orch
```

Expected: `config/user.yaml` `active_pack` changes; `env.yaml` **unchanged** regarding profile; `opencode.json` plugin list always includes superpowers.js; skills paths match pack.

- [ ] **Step 5: Commit**

```bash
git add .opencode/plugins/bh-route-lib.js scripts/apply-pack-route.mjs
git commit -m "feat: derive routes from packs.yaml; write user.active_pack only"
```

---

### Task 4: Welcome immediate reload + AGENTS slim

**Files:**
- Modify: `.opencode/plugins/bh-session-welcome.js` (confirm immediate reload after apply; update prompt text to pack ids / no active_profile)
- Modify: `AGENTS.md`
- Modify: `docs/howto/切换-Method-Pack.md`, `docs/howto/新人Day1.md`

- [ ] **Step 1: Welcome prompt** — use `listRoutes()` from packs; show `active_pack` from user.yaml (add `readActivePack` helper in mount-lib if needed).

- [ ] **Step 2: After confirm** — keep `await reloadOpencodeInstance(...)` immediately (do not defer to idle for this path).

- [ ] **Step 3: Rewrite AGENTS.md Pack section** to only mention `user.yaml` / packs.yaml / no migration dual-write.

- [ ] **Step 4: Commit**

```bash
git add .opencode/plugins/bh-session-welcome.js AGENTS.md docs/howto/切换-Method-Pack.md docs/howto/新人Day1.md
git commit -m "docs: pack selection via user.yaml; open-topic immediate reload"
```

---

### Task 5: Delete dual-track config + fold perms shim

**Files:**
- Delete: `config/profiles/default.yaml`, `config/profiles/bmad-try.yaml`, `config/profiles/superpowers-try.yaml` (and dir if empty)
- Delete: `config/workflows.yaml`
- Delete: `opencode.bmad.json`, `opencode.superpowers.json`
- Modify: `config/env.yaml` — remove `active_profile`, remove `defaults.workflow` / `entry_*` pack-selection fields; keep design_docs.root / knowledge / version
- Modify: `config/manifest.yaml` — drop profiles/workflows entrypoints; keep packs/user
- Modify: `config/registry.yaml` — remove fields that only duplicate packs output/skills if present
- Modify: `.opencode/plugins/bh-pack-skills.js` — stop importing `bh-skill-perms.js`
- Delete: `.opencode/plugins/bh-skill-perms.js`
- Grep and fix any remaining imports of `skillPermissionForProfile` / `syncBmadSkillsPaths` / `workflows.yaml` / `active_profile`

- [ ] **Step 1: Grep leftovers**

```bash
rg -n "active_profile|workflows\.yaml|opencode\.bmad|opencode\.superpowers|bh-skill-perms|profiles/" blend-heart --glob '!vendor/**'
```

Fix each hit (code first, docs in Task 6).

- [ ] **Step 2: Delete files listed above**

- [ ] **Step 3: Slim `env.yaml`** — no pack selection keys

- [ ] **Step 4: Run**

```bash
node scripts/apply-pack-route.mjs superpowers
node scripts/bh-mount-skills.mjs
node verification/scripts/test-resolve-mount.mjs
```

Expected: success; no references to deleted files in plugin load errors.

- [ ] **Step 5: Commit**

```bash
git add -A config .opencode/plugins scripts AGENTS.md
git commit -m "chore: delete profiles/workflows/merge JSON; fold skill-perms into mount-lib"
```

---

### Task 6: Production `.opencode.json` + drop skill-test + doctor/docs sweep

**Files:**
- Modify: `.opencode/opencode.json` — plugins fixed; remove `bh-skill-test`; clear baked absolute `skills.paths` (empty or omit; plugin fills)
- Modify: `.opencode/plugins/README.md`
- Modify: `plugin/tools/bh-doctor/` (any check for bmad merge json / profiles)
- Modify: stale howtos that still say `active_profile` only: `docs/howto/试用-切换到BMAD.md`, `docs/howto/试用-切换到Superpowers.md`, `standards/dev/pack-routing.md`, `standards/dev/pack-isolation.md`, `standards/platform/co-building.md` as needed（`docs/architecture/*`、`docs/介绍.md` 已删，勿再改）
- Optional: stop shipping `bh-skill-test.js` registration; file may remain for local debug but not in plugin array

- [ ] **Step 1: Set `.opencode/opencode.json` plugins to the three host plugins only**

- [ ] **Step 2: Update doctor** to validate `packs.yaml` + `user.yaml` + `resolveMount()` instead of merge JSON

- [ ] **Step 3: Doc sweep** — replace `active_profile` user instructions with `user.active_pack`

- [ ] **Step 4: Verify doctor**

```bash
node plugin/tools/bh-doctor/index.mjs
```

Expected: pass (or only pre-existing unrelated warnings).

- [ ] **Step 5: Commit**

```bash
git add .opencode docs standards plugin/tools/bh-doctor
git commit -m "chore: production plugins only; docs and doctor follow hardcut SoT"
```

---

### Task 7: End-to-end verification matrix

**Files:**
- Modify: `verification/scripts/test-resolve-mount.mjs` to cover three packs + `include_common: false` fixture if easy

- [ ] **Step 1: Matrix**

| Pack | Expect paths contain | Expect not contain | entry_type |
|------|----------------------|--------------------|------------|
| dev-orch | `skills/common` | `skills/bmad`, `vendor/superpowers` | agent |
| bmad | `common`, `skills/bmad` | `vendor/superpowers` | skill |
| superpowers | `common`, `vendor/superpowers/skills` | `skills/bmad` | skill |

Run apply-pack-route for each + `bh-mount-skills.mjs`; confirm debug JSON.

- [ ] **Step 2: Single-skill path (optional quick check)**  
Temporarily set bmad `skills: [.opencode/skills/bmad/bmad-help]`, resolveMount, expect skills list length 1 name `bmad-help`, then revert.

- [ ] **Step 3: include_common false**  
Temporarily set a pack `include_common: false` with only its skills; expect common absent; revert.

- [ ] **Step 4: Commit verification script updates**

---

### Task 8: Spec/docs cross-link cleanup

**Files:**
- Modify: `_kai_bh_design/2026-07-17-pack-skill-mount.md` — point to hardcut design; remove idle-reload as main path
- Modify: `_kai_bh_design/2026-07-17-company-pack-platform-spec.md` — note superseded fields (`plugin` on pack, dual-read)
- Mark hardcut design status Accepted

- [ ] **Step 1: Update cross-links**
- [ ] **Step 2: Final grep for `active_profile` in user-facing docs**
- [ ] **Step 3: Commit**

---

## Plan self-review

| Spec requirement | Task |
|------------------|------|
| Hard cut delete profiles/workflows/merge json | Task 5 |
| Unified pack schema + include_common | Tasks 1–2 |
| No pack.plugin; host plugins fixed | Tasks 3–4, 6 |
| user.yaml only selection | Task 3 |
| Immediate reload open-topic | Task 4 |
| Single + multi skill paths | Tasks 2, 7 |
| AGENTS + howto | Tasks 4, 6 |
| Doctor / production plugin list | Task 6 |

Placeholder scan: none intentional.  
Type consistency: mount result uses `entry` / `entry_type` / `paths` / `skill_permission` across Tasks 2–3.
