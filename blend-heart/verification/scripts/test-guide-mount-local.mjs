#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOCAL_SKILLS_REL,
  resolveGuideMount,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

const m = resolveGuideMount(ROOT);
assert(m.source === "welcome-guide", "source");
assert(
  m.paths.some((p) => String(p).includes("skills/global") || p === "skills/global"),
  "has common/global",
);
assert(
  m.paths.some((p) => String(p).replace(/\\/g, "/") === LOCAL_SKILLS_REL),
  "has skills/local",
);
assert(m.include_local !== false, "include_local");
assert(m.include_pack_common === false, "no pack_common on guide");

if (failed) process.exit(1);
console.log("test-guide-mount-local: OK");
