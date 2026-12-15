import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-skill-mount-root-"));
const userHome = fs.mkdtempSync(path.join(os.tmpdir(), "bh-skill-mount-user-"));
const external = fs.mkdtempSync(path.join(os.tmpdir(), "bh-skill-mount-external-"));
process.env.BH_CONFIG_HOME = userHome;

const mkdirSkill = (dir, name) => {
  const skillDir = path.join(dir, name);
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), `---\nname: ${name}\ndescription: test\n---\n`, "utf8");
};

fs.mkdirSync(path.join(root, "registry"), { recursive: true });
fs.writeFileSync(
  path.join(root, "registry", "skill-mounts.yaml"),
  "version: 1\ncommon_skills:\n  - skills/global\npack_common_skills:\n  - skills/hourly\n",
  "utf8",
);
mkdirSkill(path.join(root, "skills"), "global");
mkdirSkill(path.join(root, "skills"), "hourly");
mkdirSkill(external, "external-skill");

const mounts = await import("../../.opencode/lib/bh-skill-mount-config-lib.js");
const initial = mounts.loadSkillMountConfig(root);
assert.deepEqual(initial.defaults.common_skills, ["skills/global"]);
assert.deepEqual(initial.user.common_skills, []);
assert.equal(initial.entries.find((item) => item.path === "skills/global")?.valid, true);

const saved = mounts.saveUserSkillMountConfig(root, {
  common_skills: [external],
  pack_common_skills: ["skills/hourly"],
});
assert.equal(saved.ok, true);
assert.deepEqual(saved.view.user.common_skills, [external]);
assert.deepEqual(saved.view.effective.common_skills, ["skills/global", external]);
assert.equal(saved.view.entries.find((item) => item.path === external)?.valid, true);
assert.match(fs.readFileSync(path.join(userHome, "skill-mounts.yaml"), "utf8"), /pack_common_skills:/);

const rejected = mounts.saveUserSkillMountConfig(root, { common_skills: [path.join(root, "missing")] });
assert.equal(rejected.ok, false);
assert.equal(rejected.errors[0].error, "missing");

fs.writeFileSync(path.join(root, 'registry/packs.yaml'), 'packs:\n  superpowers:\n    skills: []\n  mattpocock:\n    skills: []\n');
const scoped = mounts.saveUserSkillMountConfig(root, { packs: { superpowers: [external] } });
assert.equal(scoped.ok, true);
assert.deepEqual(scoped.view.packs.superpowers, [external]);
assert.deepEqual(scoped.view.user.common_skills, [external], 'partial patch preserves common paths');
assert.deepEqual(scoped.view.user.pack_common_skills, ['skills/hourly']);
const packMount = await import('../../.opencode/lib/bh-pack-mount-lib.js');
assert.deepEqual(packMount.loadPackConfig(root).packs.superpowers.skills, [external]);
assert.deepEqual(packMount.loadPackConfig(root).packs.mattpocock.skills, []);
const changed = mounts.saveUserSkillMountConfig(root, { common_skills: [] });
assert.equal(changed.ok, true);
assert.deepEqual(changed.view.packs.superpowers, [external], 'UI common-only patch preserves pack paths');
assert.equal(mounts.saveUserSkillMountConfig(root, { packs: { unknown: [external] } }).ok, false);
const configFile = path.join(userHome, 'skill-mounts.yaml');
const before = fs.readFileSync(configFile, 'utf8');
for (const invalid of [{ packs: [] }, { packs: { superpowers: external } }, { common_skills: [42] }, { common_skills: null }]) {
  assert.equal(mounts.saveUserSkillMountConfig(root, invalid).ok, false);
  assert.equal(fs.readFileSync(configFile, 'utf8'), before);
}
assert.equal(mounts.saveUserSkillMountConfig(root, { packs: { superpowers: [] } }).ok, true);
assert.deepEqual(packMount.loadPackConfig(root).packs.superpowers.skills, [], 'removal invalidates cached mounts');
fs.writeFileSync(path.join(root, 'registry/packs.yaml'), 'packs:\n  superpowers:\n    manifest: registry/test-pack.yaml\n');
fs.writeFileSync(path.join(root, 'registry/test-pack.yaml'), 'skills: [skills/global]\n');
assert.deepEqual(packMount.loadPackConfig(root).packs.superpowers.skills, ['skills/global']);
fs.writeFileSync(path.join(root, 'registry/test-pack.yaml'), 'skills: [skills/hourly, skills/global]\n');
assert.deepEqual(packMount.loadPackConfig(root).packs.superpowers.skills, ['skills/hourly', 'skills/global'], 'manifest edit invalidates cache');
fs.writeFileSync(configFile, 'packs: [invalid');
assert.ok(mounts.loadSkillMountConfig(root).error);
assert.equal(mounts.saveUserSkillMountConfig(root, {}).ok, false, 'must not overwrite malformed user YAML');
assert.equal(fs.readFileSync(configFile, 'utf8'), 'packs: [invalid');

console.log("PASS skill mount config defaults, user append, absolute paths, validation");
