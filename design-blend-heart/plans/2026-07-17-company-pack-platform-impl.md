# Implementation plan: Company Pack Platform

Derived from `2026-07-17-company-pack-platform-spec.md`.

## Steps

1. Add `config/packs.yaml` (dev-orch, bmad, superpowers) + `config/user.yaml` / `.example`
2. Add `.opencode/skills/common/` and `.opencode/skills/shared/` placeholders
3. Implement `.opencode/plugins/bh-pack-mount-lib.js` (`resolveMount`, YAML helpers, dual-read)
4. Refactor `bh-skill-perms.js` / `bh-pack-skills.js` to use mount lib
5. Gate `superpowers.js` path + bootstrap on active pack
6. Update `applyPackRoute` to write `user.yaml` + use resolveMount
7. Add `scripts/bh-mount-skills.mjs`
8. Retire production keyword mount from `bh-skill-test.js` (disable or document debug-only)
9. Update `docs/howto/切换-Method-Pack.md` + `新人Day1.md` briefly for user.yaml
10. Smoke: resolveMount for three packs via node one-liner

## Files

| Action | Path |
|--------|------|
| create | `config/packs.yaml`, `config/user.yaml`, `config/user.yaml.example` |
| create | `.opencode/plugins/bh-pack-mount-lib.js` |
| create | `scripts/bh-mount-skills.mjs` |
| create | `.opencode/skills/common/README.md`, `shared/README.md` |
| edit | `bh-skill-perms.js`, `bh-pack-skills.js`, `superpowers.js`, `bh-route-lib.js` |
| edit | `bh-skill-test.js` (disable chat keyword mount) |
| edit | howto docs |
