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

const bh = resolvePlatformEffective(ROOT, "superpowers");
assert(!bh.errors.length, `superpowers errors: ${bh.errors.join("; ")}`);
assert(bh.effective.proximity_agents === true, "bh proximity");
assert(bh.effective.compaction_preserve === true, "bh compaction");
assert(bh.effective.weak_continuation === false, "bh weak_continuation off");
assert(
  bh.effective.intent_block_edits === undefined,
  "exclusive must not be in platform effective",
);

const mattpocock = resolvePlatformEffective(ROOT, "mattpocock");
assert(!mattpocock.errors.length, `mattpocock errors: ${mattpocock.errors.join("; ")}`);
assert(mattpocock.effective.proximity_agents === true, "mattpocock proximity");
assert(mattpocock.effective.compaction_preserve === true, "mattpocock compaction");
assert(mattpocock.effective.weak_continuation === false, "mattpocock weak_continuation off");

console.log(
  JSON.stringify({ ok: true, bh: bh.effective, mattpocock: mattpocock.effective }, null, 2),
);
console.log("test-platform-effective: OK");
