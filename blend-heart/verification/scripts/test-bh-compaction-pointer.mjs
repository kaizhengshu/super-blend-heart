/**
 * Compaction preserve resolve tests.
 * Run: node verification/scripts/test-bh-compaction-pointer.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveCompactionPreserve,
  compactionPreservePackRel,
  CONTROL_COMPACTION_PRESERVE_REL,
} from "../../.opencode/lib/bh-compaction-preserve-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");

let failed = 0;
function assert(name, cond) {
  if (cond) console.log(`ok  ${name}`);
  else {
    console.error(`FAIL ${name}`);
    failed += 1;
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-cp-"));
try {
  fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "control", "compaction-preserve"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(tmp, "control", "compaction-pointer"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(tmp, "packs", "demo"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "registry", "packs.yaml"),
    "packs:\n  demo:\n    label: Demo\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(tmp, "control", "pack-load.yaml"),
    "active_pack: demo\ndisabled_packs: []\n",
    "utf8",
  );

  // 0) control main only
  fs.writeFileSync(
    path.join(tmp, "control", "compaction-preserve", "compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - notes.md",
      "resume_hint: control-hint",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(tmp, "notes.md"), "# notes\n", "utf8");
  const r0 = resolveCompactionPreserve(tmp, "demo");
  assert("control-only source", r0.source === "control");
  assert("control-only rel", r0.configRel === CONTROL_COMPACTION_PRESERVE_REL);
  assert("control-only list", r0.read_in_order.includes("notes.md"));
  assert("control-only hint", r0.resume_hint === "control-hint");

  // 1) pack overlays list; empty hint falls back to control
  fs.writeFileSync(
    path.join(tmp, "packs", "demo", "compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - other.md",
      'resume_hint: ""',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(tmp, "other.md"), "# other\n", "utf8");
  const r1 = resolveCompactionPreserve(tmp, "demo");
  assert("merged source", r1.source === "merged");
  assert("pack rel primary", r1.configRel === compactionPreservePackRel("demo"));
  assert("pack list wins", r1.read_in_order.includes("other.md"));
  assert("pack drops control list", !r1.read_in_order.includes("notes.md"));
  assert("hint falls back to control", r1.resume_hint === "control-hint");

  // 2) pack hint wins when set
  fs.writeFileSync(
    path.join(tmp, "packs", "demo", "compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - other.md",
      "resume_hint: pack-hint",
      "",
    ].join("\n"),
    "utf8",
  );
  const r2 = resolveCompactionPreserve(tmp, "demo");
  assert("pack hint wins", r2.resume_hint === "pack-hint");

  // 3) directory skipped
  fs.mkdirSync(path.join(tmp, "adir"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "packs", "demo", "compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - adir",
      "  - other.md",
      "resume_hint: \"\"",
      "",
    ].join("\n"),
    "utf8",
  );
  const r3 = resolveCompactionPreserve(tmp, "demo");
  assert("dir skipped", !r3.read_in_order.includes("adir"));
  assert("file kept", r3.read_in_order.includes("other.md"));
  assert(
    "dir error",
    r3.errors.some((e) => String(e).includes("dir skipped")),
  );

  // 4) missing file kept + error
  fs.writeFileSync(
    path.join(tmp, "packs", "demo", "compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - no-such.md",
      "resume_hint: \"\"",
      "",
    ].join("\n"),
    "utf8",
  );
  const r4 = resolveCompactionPreserve(tmp, "demo");
  assert("missing kept", r4.read_in_order.includes("no-such.md"));
  assert(
    "missing error",
    r4.errors.some((e) => String(e).includes("missing:")),
  );

  // 5) legacy flat control still full-replaces
  fs.writeFileSync(
    path.join(tmp, "control", "compaction-pointer", "demo.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - notes.md",
      "resume_hint: legacy-hint",
      "",
    ].join("\n"),
    "utf8",
  );
  const r5 = resolveCompactionPreserve(tmp, "demo");
  assert("legacy source", r5.source === "legacy-control");
  assert("legacy hint", r5.resume_hint === "legacy-hint");
  assert("legacy list", r5.read_in_order.includes("notes.md"));

  // 6) unknown pack: still gets control main
  fs.unlinkSync(path.join(tmp, "control", "compaction-pointer", "demo.yaml"));
  const r6 = resolveCompactionPreserve(tmp, "ghost");
  assert("ghost uses control", r6.source === "control");
  assert("ghost control list", r6.read_in_order.includes("notes.md"));

  const live = resolveCompactionPreserve(BH);
  assert("live resolves", typeof live.packId === "string" && live.packId);
  assert(
    "live has control main",
    live.sources?.control === CONTROL_COMPACTION_PRESERVE_REL ||
      live.source === "merged" ||
      live.source === "control" ||
      live.source === "pack",
  );
  assert("live no version errors", !live.errors.some((e) => /version/i.test(e)));
  assert("live hint no comment leak", !String(live.resume_hint).includes("#"));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
