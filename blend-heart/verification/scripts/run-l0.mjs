#!/usr/bin/env node
/** 底座接线冒烟（base 子集）。跨系统交付请：cd test-blend-heart && node run.mjs --track delivery */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH_ROOT = path.resolve(__dirname, "../..");
const TBH_ROOT = path.resolve(BH_ROOT, "../test-blend-heart");

const r = spawnSync(process.execPath, [path.join(TBH_ROOT, "run.mjs"), ...process.argv.slice(2)], {
  cwd: TBH_ROOT,
  stdio: "inherit",
  env: { ...process.env, BH_ROOT, TBH_ROOT },
});
process.exit(r.status ?? 1);
