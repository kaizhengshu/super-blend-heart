#!/usr/bin/env node
/**
 * packs.yaml skills 绝对路径支持
 * cd blend-heart && node verification/scripts/test-pack-mount-absolute-paths.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../.opencode/lib");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-pack-abs-"));
let fail = 0;
function ok(name, cond, detail = "") {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name, detail);
    fail++;
  }
}

try {
  const root = path.join(tmp, "blend-heart");
  fs.mkdirSync(path.join(root, "registry"), { recursive: true });
  fs.mkdirSync(path.join(root, "control"), { recursive: true });
  fs.mkdirSync(path.join(root, "packs", "abs-pack"), { recursive: true });
  fs.mkdirSync(path.join(root, "skills", "local"), { recursive: true });

  // 底座之外的绝对路径技能目录
  const commonAbs = path.join(tmp, "ext-common");
  const packCommonAbs = path.join(tmp, "ext-pack-common");
  const packSkillsAbs = path.join(tmp, "ext-pack-skills");
  for (const dir of [commonAbs, packCommonAbs, packSkillsAbs]) {
    fs.mkdirSync(path.join(dir, "alpha"), { recursive: true });
    fs.writeFileSync(path.join(dir, "alpha", "SKILL.md"), "# alpha\n");
  }
  fs.mkdirSync(path.join(packCommonAbs, "beta"), { recursive: true });
  fs.writeFileSync(path.join(packCommonAbs, "beta", "SKILL.md"), "# beta\n");

  const yaml = [
    "packs_version: 1",
    "common_skills:",
    `  - ${commonAbs.replace(/\\/g, "/")}`,
    "pack_common_skills:",
    `  - ${packCommonAbs.replace(/\\/g, "/")}`,
    "packs:",
    "  abs-pack:",
    "    label: 绝对路径 Pack",
    "    entry: alpha",
    "    entry_type: skill",
    "    agent: bh-test",
    "    output: ../design-docs/abs-pack",
    "    skills:",
    `      - ${packSkillsAbs.replace(/\\/g, "/")}`,
    '    route_id: "9"',
  ].join("\n");
  fs.writeFileSync(path.join(root, "registry", "packs.yaml"), yaml + "\n");
  fs.writeFileSync(
    path.join(root, "control", "pack-load.yaml"),
    "disabled_packs: []\n",
  );

  const mountLib = await import(pathToFileURL(path.join(LIB, "bh-pack-mount-lib.js")).href);
  const registryLib = await import(pathToFileURL(path.join(LIB, "bh-registry-lib.js")).href);

  const norm = (p) => String(p).replace(/\\/g, "/");
  const commonN = norm(commonAbs);
  const packCommonN = norm(packCommonAbs);
  const packSkillsN = norm(packSkillsAbs);

  const guide = mountLib.resolveGuideMount(root);
  ok(
    "guide mounts absolute common_skills",
    guide.paths.some((p) => norm(p) === commonN),
  );

  const pack = mountLib.resolveMountForPack(root, "abs-pack", "test");
  ok("pack mounts absolute pack skills", pack.paths.some((p) => norm(p) === packSkillsN));
  ok("pack mounts absolute pack_common_skills", pack.paths.some((p) => norm(p) === packCommonN));
  ok("pack mounts absolute common_skills", pack.paths.some((p) => norm(p) === commonN));
  ok("pack skill names scanned", pack.skills.includes("alpha") && pack.skills.includes("beta"));
  ok("pack missing_paths empty", pack.missing_paths.length === 0, JSON.stringify(pack.missing_paths));

  const reg = registryLib.validateRegistryPaths(root);
  ok("registry validates absolute skill paths", reg.errors.length === 0, JSON.stringify(reg.errors));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);