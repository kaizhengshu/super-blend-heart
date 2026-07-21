#!/usr/bin/env node
/**
 * 检查：bh-doctor（被测 = blend-heart）
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const doctor = path.join(root, "plugin/tools/bh-doctor/index.mjs");
const r = spawnSync(process.execPath, [doctor], { cwd: root, encoding: "utf8" });
process.stdout.write(r.stdout || "");
process.stderr.write(r.stderr || "");
process.exit(r.status === 0 ? 0 : 1);
