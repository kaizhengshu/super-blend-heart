#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateRegistryPaths } from "../../.opencode/lib/bh-registry-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const idx = validateRegistryPaths(ROOT);
if (idx.errors.length) {
  for (const e of idx.errors) console.error("FAIL:", e);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      warnings: idx.warns.length,
    },
    null,
    2,
  ),
);
console.log("test-registry-index: OK");
