#!/usr/bin/env node
/**
 * Combination matrix: compaction + continuation (main × pack)
 * Run: node verification/scripts/test-config-combo-matrix.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveCompactionPreserve,
  CONTROL_COMPACTION_PRESERVE_REL,
} from "../../.opencode/lib/bh-compaction-preserve-lib.js";
import {
  loadContinuationPolicy,
  NUDGE_MARKER,
} from "../../.opencode/lib/bh-continuation-lib.js";
import { resolvePlatformEffective } from "../../.opencode/lib/bh-platform-lib.js";
import { createRuntime } from "../../.opencode/lib/bh-dev-runtime/create-runtime.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/** @type {{ suite: string, caseId: string, expect: string, actual: string, pass: boolean, detail: string }[]} */
const rows = [];

function row(suite, caseId, expect, actual, pass, detail = "") {
  rows.push({
    suite,
    caseId,
    expect,
    actual: String(actual),
    pass: Boolean(pass),
    detail,
  });
}

function mkTmp() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-combo-"));
  fs.mkdirSync(path.join(tmp, "control", "compaction-preserve"), {
    recursive: true,
  });
  fs.mkdirSync(path.join(tmp, "control", "continuation"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "packs", "demo"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "registry", "packs.yaml"),
    "packs:\n  demo:\n    label: Demo\n",
  );
  fs.writeFileSync(path.join(tmp, "control", "pack-load.yaml"), "active_pack: demo\n");
  return tmp;
}

function write(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

// ========== COMPACTION ==========
{
  const tmp = mkTmp();
  fs.writeFileSync(path.join(tmp, "a.md"), "a");
  fs.writeFileSync(path.join(tmp, "b.md"), "b");

  write(
    path.join(tmp, "control/compaction-preserve/compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - a.md",
      "resume_hint: control-hint",
      "",
    ].join("\n"),
  );
  let r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C1 control-only",
    "source=control, list=[a.md], hint=control-hint",
    `${r.source}|${r.read_in_order.join(",")}|${r.resume_hint}`,
    r.source === "control" &&
      r.read_in_order[0] === "a.md" &&
      r.resume_hint === "control-hint",
  );

  fs.unlinkSync(
    path.join(tmp, "control/compaction-preserve/compaction-preserve.yaml"),
  );
  write(
    path.join(tmp, "packs/demo/compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - b.md",
      "resume_hint: pack-hint",
      "",
    ].join("\n"),
  );
  r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C2 pack-only",
    "source=pack, list=[b.md], hint=pack-hint",
    `${r.source}|${r.read_in_order.join(",")}|${r.resume_hint}`,
    r.source === "pack" &&
      r.read_in_order[0] === "b.md" &&
      r.resume_hint === "pack-hint",
  );

  write(
    path.join(tmp, "control/compaction-preserve/compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - a.md",
      "resume_hint: control-hint",
      "",
    ].join("\n"),
  );
  r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C3 both pack-wins",
    "source=merged, list=[b.md], hint=pack-hint",
    `${r.source}|${r.read_in_order.join(",")}|${r.resume_hint}`,
    r.source === "merged" &&
      r.read_in_order[0] === "b.md" &&
      !r.read_in_order.includes("a.md") &&
      r.resume_hint === "pack-hint",
  );

  write(
    path.join(tmp, "packs/demo/compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - b.md",
      'resume_hint: ""',
      "",
    ].join("\n"),
  );
  r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C4 empty pack hint → control",
    "hint=control-hint, list=[b.md]",
    `${r.resume_hint}|${r.read_in_order.join(",")}`,
    r.resume_hint === "control-hint" && r.read_in_order[0] === "b.md",
  );

  write(
    path.join(tmp, "packs/demo/compaction-preserve.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order: []",
      "resume_hint: pack-only-hint",
      "",
    ].join("\n"),
  );
  r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C5 pack empty list (no inherit)",
    "list=[], hint=pack-only-hint",
    `${r.read_in_order.length}|${r.resume_hint}`,
    r.read_in_order.length === 0 && r.resume_hint === "pack-only-hint",
  );

  write(
    path.join(tmp, "control/compaction-preserve/demo.yaml"),
    [
      "compaction_preserve_version: 1",
      "read_in_order:",
      "  - a.md",
      "resume_hint: legacy-hint",
      "",
    ].join("\n"),
  );
  r = resolveCompactionPreserve(tmp, "demo");
  row(
    "compaction",
    "C6 legacy flat wins",
    "source=legacy-control, hint=legacy-hint",
    `${r.source}|${r.resume_hint}`,
    r.source === "legacy-control" && r.resume_hint === "legacy-hint",
  );

  fs.rmSync(tmp, { recursive: true, force: true });
}

{
  const tmp = mkTmp();
  const r = resolveCompactionPreserve(tmp, "ghost");
  row(
    "compaction",
    "C7 no files",
    "source=none, empty",
    `${r.source}|len=${r.read_in_order.length}|hint=${r.resume_hint || "(empty)"}`,
    r.source === "none" && r.read_in_order.length === 0,
  );
  fs.rmSync(tmp, { recursive: true, force: true });
}

for (const p of ["bh-dev-assist", "chat", "bmad", "superpowers"]) {
  const r = resolveCompactionPreserve(ROOT, p);
  row(
    "compaction-live",
    `L-${p}`,
    "merged + both sources + clean hint + no errors",
    `${r.source}|ctrl=${Boolean(r.sources.control)}|pack=${Boolean(r.sources.pack)}|errs=${r.errors.length}`,
    r.source === "merged" &&
      r.sources.control === CONTROL_COMPACTION_PRESERVE_REL &&
      Boolean(r.sources.pack) &&
      !r.resume_hint.includes("#") &&
      r.errors.length === 0,
    r.resume_hint.slice(0, 36),
  );
}

// ========== CONTINUATION ==========
{
  const tmp = mkTmp();
  write(
    path.join(tmp, "control/continuation/continuation.yaml"),
    [
      "continuation_version: 1",
      "max_nudges_per_session: 3",
      "cooldown_ms: 1000",
      "idle_debounce_ms: 10",
      "incomplete:",
      "  kind: open_todos",
      "nudge:",
      "  message: |",
      `    ${NUDGE_MARKER} control-msg`,
      "  agent: null",
      "clear_on_user_message: true",
      "",
    ].join("\n"),
  );
  let pol = loadContinuationPolicy(tmp, "demo");
  row(
    "continuation",
    "W1 control-only",
    "msg=control, agent=null",
    `msg=${pol.nudge.message.includes("control-msg")}|agent=${pol.nudge.agent}`,
    pol.nudge.message.includes("control-msg") && pol.nudge.agent == null,
  );

  write(
    path.join(tmp, "packs/demo/continuation.yaml"),
    [
      "continuation_version: 1",
      "enabled: false",
      "incomplete:",
      "  kind: none",
      "max_nudges_per_session: 99",
      "nudge:",
      "  message: |",
      `    ${NUDGE_MARKER} pack-msg`,
      "  agent: bh-build",
      "",
    ].join("\n"),
  );
  pol = loadContinuationPolicy(tmp, "demo");
  row(
    "continuation",
    "W2 pack whitelist only",
    "incomplete stays open_todos; max stays 3; msg/agent from pack",
    `inc=${pol.incomplete.kind}|max=${pol.max_nudges_per_session}|packMsg=${pol.nudge.message.includes("pack-msg")}|agent=${pol.nudge.agent}|warns=${pol.warnings.length}`,
    pol.incomplete.kind === "open_todos" &&
      pol.max_nudges_per_session === 3 &&
      pol.nudge.message.includes("pack-msg") &&
      pol.nudge.agent === "bh-build" &&
      pol.warnings.length >= 2,
  );

  fs.unlinkSync(path.join(tmp, "control/continuation/continuation.yaml"));
  pol = loadContinuationPolicy(tmp, "demo");
  row(
    "continuation",
    "W3 no control (code defaults)",
    "controlMissing=true, pack msg still applies",
    `miss=${pol.controlMissing}|packMsg=${pol.nudge.message.includes("pack-msg")}`,
    pol.controlMissing === true && pol.nudge.message.includes("pack-msg"),
  );

  write(
    path.join(tmp, "control/continuation/continuation.yaml"),
    [
      "continuation_version: 1",
      "incomplete:",
      "  kind: none",
      "nudge:",
      `  message: "${NUDGE_MARKER} x"`,
      "",
    ].join("\n"),
  );
  fs.unlinkSync(path.join(tmp, "packs/demo/continuation.yaml"));
  pol = loadContinuationPolicy(tmp, "demo");
  row(
    "continuation",
    "W4 incomplete=none",
    "kind=none",
    `${pol.incomplete.kind}`,
    pol.incomplete.kind === "none",
  );

  fs.rmSync(tmp, { recursive: true, force: true });
}

for (const p of ["bh-dev-assist", "chat", "bmad", "superpowers"]) {
  const pol = loadContinuationPolicy(ROOT, p);
  const hasPack = p === "bh-dev-assist";
  row(
    "continuation-live",
    `L-${p}`,
    hasPack ? "control+pack msg" : "control-only default msg",
    `pack=${Boolean(pol.source.pack)}|packMsg=${pol.nudge.message.includes("plan/todo")}|warns=${pol.warnings.length}`,
    Boolean(pol.source.control) &&
      (hasPack
        ? Boolean(pol.source.pack) && pol.nudge.message.includes("plan/todo")
        : !pol.source.pack && pol.nudge.message.includes("请继续推进")) &&
      pol.warnings.length === 0,
  );
}

// ========== RUNTIME ==========
{
  const plat = resolvePlatformEffective(ROOT, "bh-dev-assist");
  const rt = createRuntime({ root: ROOT, client: null });
  row(
    "runtime",
    "R1 assist wiring defaults",
    "weak=false, cont=false, compaction=true, no stop tool, has compacting hook",
    `weak=${plat.effective.weak_continuation}|cont=${rt.continuationEnabled}|comp=${rt.compactionPreserveEnabled}|stop=${Boolean(rt.tools.bh_continuation_stop)}|hook=${Boolean(rt.hooks["experimental.session.compacting"])}`,
    plat.effective.weak_continuation === false &&
      rt.continuationEnabled === false &&
      rt.compactionPreserveEnabled === true &&
      !rt.tools.bh_continuation_stop &&
      Boolean(rt.hooks["experimental.session.compacting"]),
  );
  row(
    "runtime",
    "R2 policy from active_pack",
    "createRuntime uses pack-load.yaml active_pack → assist pack overlay msg",
    `pack=${rt.continuationPolicy?.source?.pack || "(none)"}|packMsg=${Boolean(rt.continuationPolicy?.nudge?.message?.includes("plan/todo"))}`,
    rt.continuationPolicy?.source?.pack ===
      "packs/bh-dev-assist/continuation.yaml" &&
      Boolean(rt.continuationPolicy?.nudge?.message?.includes("plan/todo")),
  );
  rt.dispose();
}

function printSuite(name) {
  const subset = rows.filter((r) => r.suite === name);
  const ok = subset.filter((x) => x.pass).length;
  console.log(`\n## ${name} (${ok}/${subset.length} pass)\n`);
  console.log("| Case | Expect | Actual | Pass | Note |");
  console.log("|------|--------|--------|------|------|");
  for (const r of subset) {
    const esc = (s) => String(s).replace(/\|/g, "\\|");
    console.log(
      `| ${esc(r.caseId)} | ${esc(r.expect)} | \`${esc(r.actual)}\` | ${r.pass ? "OK" : "FAIL"} | ${esc(r.detail || "")} |`,
    );
  }
}

for (const s of [
  "compaction",
  "compaction-live",
  "continuation",
  "continuation-live",
  "runtime",
]) {
  printSuite(s);
}

const failed = rows.filter((r) => !r.pass);
console.log(
  `\nTOTAL ${rows.filter((r) => r.pass).length}/${rows.length} pass` +
    (failed.length ? `\nFAILED: ${failed.map((f) => f.caseId).join(", ")}` : ""),
);
process.exit(failed.length ? 1 : 0);
