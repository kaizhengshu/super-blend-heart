/**
 * skills/local mount + permission smoke
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOCAL_SKILLS_REL,
  resolveMount,
  writeUserActivePack,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const skillDir = path.join(root, LOCAL_SKILLS_REL, "user", "bh-local-smoke");
const skillFile = path.join(skillDir, "SKILL.md");
const userPath = path.join(root, "control/pack-load.yaml");
const userBackup = fs.readFileSync(userPath, "utf8");

function cleanup() {
  try {
    fs.rmSync(skillDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  fs.writeFileSync(userPath, userBackup, "utf8");
}

try {
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(
    skillFile,
    `---
name: bh-local-smoke
description: local bucket smoke test
---
# local smoke
`,
    "utf8",
  );

  writeUserActivePack(root, "bh-dev-assist");
  let text = fs.readFileSync(userPath, "utf8");
  if (!/^\s*local_skills:/m.test(text)) {
    text = `${text.trimEnd()}\nlocal_skills: true\n`;
    fs.writeFileSync(userPath, text, "utf8");
  } else {
    text = text.replace(/^\s*local_skills:\s*.*$/m, "local_skills: true");
    fs.writeFileSync(userPath, text, "utf8");
  }

  const on = resolveMount(root);
  if (on.error) throw new Error(`mount error: ${on.error}`);
  if (!on.local_skills) throw new Error("expected local_skills true");
  if (!on.paths.includes(LOCAL_SKILLS_REL)) {
    throw new Error(`paths missing ${LOCAL_SKILLS_REL}: ${JSON.stringify(on.paths)}`);
  }
  if (!on.skills.includes("bh-local-smoke")) {
    throw new Error(`skills missing bh-local-smoke: ${on.skills.join(",")}`);
  }
  if (on.skill_permission["bh-local-smoke"] !== "allow") {
    throw new Error("bh-local-smoke not allowed under bh-dev-assist");
  }

  writeUserActivePack(root, "mattpocock");
  text = fs.readFileSync(userPath, "utf8");
  text = text.replace(/^\s*local_skills:\s*.*$/m, "local_skills: true");
  fs.writeFileSync(userPath, text, "utf8");
  const mattpocock = resolveMount(root);
  if (mattpocock.skill_permission["bh-local-smoke"] !== "allow") {
    throw new Error("local skill must remain allow when mattpocock has no allow whitelist");
  }

  text = fs.readFileSync(userPath, "utf8");
  text = text.replace(/^\s*local_skills:\s*.*$/m, "local_skills: false");
  fs.writeFileSync(userPath, text, "utf8");
  const off = resolveMount(root);
  if (off.local_skills) throw new Error("expected local_skills false");
  if (off.paths.includes(LOCAL_SKILLS_REL)) {
    throw new Error("local path should not mount when disabled");
  }
  if (off.skills.includes("bh-local-smoke")) {
    throw new Error("local skill should not appear when disabled");
  }

  console.log("ok local skills mount + allow + disable");
} finally {
  cleanup();
  writeUserActivePack(root, "bh-dev-assist");
}
