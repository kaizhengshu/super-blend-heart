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

console.log("PASS skill mount config defaults, user append, absolute paths, validation");
