// link-bmad-root.mjs — idempotent BMAD root junction (design spec 2026-07-19).
//   blend-heart/_bmad -> blend-heart/vendor/_bmad
//
// Node 实现（不依赖 PowerShell；junction 不需要管理员权限）。
// 用法： node scripts/link-bmad-root.mjs [projectRoot]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(process.argv[2] || path.join(here, ".."));
const link = path.join(projectRoot, "_bmad");
const target = path.resolve(projectRoot, "vendor", "_bmad");

function samePath(a, b) {
  const na = path.resolve(a).toLowerCase();
  const nb = path.resolve(b).toLowerCase();
  return na === nb;
}

if (!fs.existsSync(target)) {
  console.error(`BMAD entity not found: ${target}`);
  process.exit(1);
}

function replaceEntry() {
  console.log(`Replacing existing entry at ${link}`);
  fs.rmSync(link, { recursive: false, force: true });
}

try {
  const stat = fs.lstatSync(link);
  if (stat.isSymbolicLink()) {
    const real = fs.readlinkSync(link);
    const resolved = path.isAbsolute(real) ? real : path.resolve(projectRoot, real);
    if (samePath(resolved, target)) {
      console.log(`OK: ${link} already points to ${target}`);
      process.exit(0);
    }
    replaceEntry();
  } else if (stat.isDirectory() && fs.readdirSync(link).length > 0) {
    console.error(`Refusing to replace non-empty directory: ${link}（请人工确认后移除）`);
    process.exit(1);
  } else {
    replaceEntry();
  }
} catch (err) {
  if (err.code !== "ENOENT") {
    console.error(`Failed to inspect ${link}: ${err.message}`);
    process.exit(1);
  }
}

fs.symlinkSync(target, link, "junction");
const check = fs.lstatSync(link);
if (!check.isSymbolicLink()) {
  console.error(`Junction verification failed for ${link}`);
  process.exit(1);
}
console.log(`OK: created junction ${link} -> ${target}`);
