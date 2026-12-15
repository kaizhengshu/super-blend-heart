#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePlatformEffective } from "../../.opencode/lib/bh-platform-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
}

const bh = resolvePlatformEffective(ROOT, "bh-dev-assist");
assert(!bh.errors.length, `bh-dev-assist errors: ${bh.errors.join("; ")}`);
assert(bh.effective.proximity_agents === true, "bh proximity");
assert(bh.effective.compaction_preserve === true, "bh compaction");
assert(bh.effective.weak_continuation === false, "bh weak_continuation off");
assert(
  bh.effective.intent_block_edits === undefined,
  "exclusive must not be in platform effective",
);

const bmad = resolvePlatformEffective(ROOT, "bmad");
assert(!bmad.errors.length, `bmad errors: ${bmad.errors.join("; ")}`);
assert(bmad.effective.proximity_agents === true, "bmad proximity");
assert(bmad.effective.compaction_preserve === true, "bmad compaction");
assert(bmad.effective.weak_continuation === false, "bmad weak_continuation off");

console.log(
  JSON.stringify({ ok: true, bh: bh.effective, bmad: bmad.effective }, null, 2),
);
console.log("test-platform-effective: OK");
