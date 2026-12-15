#!/usr/bin/env node
/**
 * bh-bmad bridge tests.
 *   node tools/bh-bmad/test.mjs
 * Covers merge semantics, memlog round trip, glob exclusion, config merge,
 * customization merge, and the live workspace integration (config/custom/
 * context resolution against the real vendor/_bmad entity).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  configForCli,
  customForCli,
  deepMerge,
  ensureFreshProjectContext,
  expandGlob,
  findProjectRoot,
  generateProjectContext,
  memlogAppend,
  memlogInit,
  memlogSet,
  parseProjectMap,
  resolveConfig,
  resolvePersistentFacts,
  selfTest,
} from "./lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`  ok  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.error(`FAIL  ${name}: ${err.message}`);
  }
}

function tmpdir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// ---------------------------------------------------------------------------
console.log("== merge semantics ==");
check("scalar override", () => {
  if (deepMerge({ a: 1 }, { a: 2 }).a !== 2) throw new Error("scalar override failed");
});
check("table deep merge", () => {
  const out = deepMerge({ t: { x: 1, y: 1 } }, { t: { y: 2 } });
  if (out.t.x !== 1 || out.t.y !== 2) throw new Error("deep merge failed");
});
check("code-keyed array replace + append", () => {
  const base = { arr: [{ code: "A", v: 1 }, { code: "B", v: 1 }] };
  const over = { arr: [{ code: "B", v: 2 }, { code: "C", v: 3 }] };
  const out = deepMerge(base, over);
  if (out.arr.length !== 3) throw new Error(`length ${out.arr.length}`);
  if (out.arr[1].v !== 2 || out.arr[2].v !== 3) throw new Error("replace failed");
});
check("plain array appends", () => {
  if (deepMerge({ l: [1] }, { l: [2] }).l.join(",") !== "1,2") throw new Error("append failed");
});

// ---------------------------------------------------------------------------
console.log("== config / customization ==");
check("config four-layer merge", () => {
  const tmp = tmpdir("bh-bmad-cfg-");
  const dir = path.join(tmp, "vendor", "_bmad");
  fs.mkdirSync(path.join(dir, "custom"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.toml"), '[core]\nname = "base"\nlang = "en"\n');
  fs.writeFileSync(path.join(dir, "config.user.toml"), '[core]\nuser = "u"\n');
  fs.writeFileSync(path.join(dir, "custom", "config.toml"), '[core]\nlang = "zh"\n[modules.bmm]\nx = "y"\n');
  fs.writeFileSync(path.join(dir, "custom", "config.user.toml"), '[modules.bmm]\nx = "z"\n');
  const merged = resolveConfig(tmp);
  if (merged.core.name !== "base") throw new Error("base lost");
  if (merged.core.lang !== "zh") throw new Error("custom team should win");
  if (merged.core.user !== "u") throw new Error("user layer lost");
  if (merged.modules.bmm.x !== "z") throw new Error("custom user should win");
  fs.rmSync(tmp, { recursive: true, force: true });
});
check("custom three-layer merge", () => {
  const tmp = tmpdir("bh-bmad-cst-");
  const dir = path.join(tmp, "vendor", "_bmad");
  fs.mkdirSync(path.join(dir, "custom"), { recursive: true });
  const skill = path.join(tmp, "skills", "bmad-x");
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, "customize.toml"), '[workflow]\nfacts = ["a"]\n');
  fs.writeFileSync(path.join(dir, "custom", "bmad-x.toml"), '[workflow]\nfacts = ["b"]\n');
  const merged = customForCli(tmp, skill);
  if (merged.workflow.facts.join(",") !== "a,b") throw new Error(`got ${merged.workflow.facts}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
console.log("== memlog ==");
check("memlog init/append/set round trip", () => {
  const tmp = tmpdir("bh-bmad-ml-");
  memlogInit({ workspace: tmp, fields: ["topic=t", "goal=g"] });
  memlogAppend({ workspace: tmp, text: "hello", type: "event" });
  memlogAppend({ workspace: tmp, text: "by someone", type: "decision", by: "user" });
  memlogSet({ workspace: tmp, key: "status", value: "done" });
  const text = fs.readFileSync(path.join(tmp, ".memlog.md"), "utf8");
  if (!text.startsWith("---\n")) throw new Error("missing frontmatter");
  if (!text.includes("- (event) hello")) throw new Error("append failed");
  if (!text.includes("- (decision by user) by someone")) throw new Error("attribution failed");
  if (!/status: done/.test(text)) throw new Error("set failed");
  if (!/updated: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) throw new Error("updated stamp missing");
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
console.log("== glob / persistent_facts ==");
check("glob excludes vendor, prefers canonical", () => {
  const tmp = tmpdir("bh-bmad-glob-");
  const mk = (p) => {
    fs.mkdirSync(path.dirname(path.join(tmp, p)), { recursive: true });
    fs.writeFileSync(path.join(tmp, p), `content ${p}`);
  };
  mk("vendor/BMAD-METHOD/docs/project-context.md");
  mk("design-docs/bmad-output/project-context.md");
  mk("other/project-context.md");
  const matches = expandGlob("**/project-context.md", tmp);
  if (matches.some((m) => m.startsWith("vendor/"))) throw new Error("vendor not excluded");
  const resolved = resolvePersistentFacts(tmp, ["file:{project-root}/**/project-context.md"], {
    outputFolder: path.join(tmp, "design-docs", "bmad-output"),
  });
  if (resolved.facts[0].source !== "design-docs/bmad-output/project-context.md") {
    throw new Error(`canonical not first: ${resolved.facts[0].source}`);
  }
  if (!resolved.facts.some((f) => f.source === "other/project-context.md")) {
    throw new Error("other match missing");
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});
check("canonical outside project root is loaded first", () => {
  const tmp = tmpdir("bh-bmad-glob2-");
  const output = path.join(tmp, "out"); // sibling of the "root" area
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, "project-context.md"), "canonical content");
  const resolved = resolvePersistentFacts(tmp, ["file:{project-root}/**/project-context.md"], {
    outputFolder: output,
  });
  if (resolved.facts.length !== 1) throw new Error(`expected 1 fact, got ${resolved.facts.length}`);
  if (!resolved.facts[0].content.includes("canonical content")) throw new Error("canonical content missing");
  if (resolved.warnings.length) throw new Error(`unexpected warnings: ${resolved.warnings}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});
check("project_map parsing", () => {
  const text = `# header\n\n| 系统 | 路径 | 探索指南 |\n| --- | --- | --- |\n| mallstock | ../test-blend-heart/test-project/mallstock | - |\n| mallgoods | ../test-blend-heart/test-project/mallgoods | - |\n`;
  const rows = parseProjectMap(text);
  if (rows.length !== 2) throw new Error(`expected 2 rows, got ${rows.length}`);
  if (rows[0].system !== "mallstock") throw new Error("first system wrong");
  if (rows[1].relPath !== "../test-blend-heart/test-project/mallgoods") throw new Error("relPath wrong");
});

// ---------------------------------------------------------------------------
console.log("== live workspace integration ==");
check("findProjectRoot resolves blend-heart", () => {
  const root = findProjectRoot(__dirname);
  if (root !== ROOT) throw new Error(`expected ${ROOT}, got ${root}`);
});
check("config resolves real entity (Chinese, output folder)", () => {
  const cfg = configForCli(ROOT, { keys: ["core.communication_language", "core.document_output_language", "core.output_folder"] });
  if (cfg["core.communication_language"] !== "Chinese") throw new Error(`lang=${cfg["core.communication_language"]}`);
  if (cfg["core.output_folder"] !== "D:/super-blend-heart/design-docs/bmad-output") {
    throw new Error(`output_folder=${cfg["core.output_folder"]}`);
  }
});
check("config topic derivation points at pack output topic dir", () => {
  const cfg = configForCli(ROOT, { topic: "测评接口2324-t20260823-99fe" });
  const impl = cfg.modules.bmm.implementation_artifacts;
  if (impl !== "D:/super-blend-heart/design-docs/bmad-output/测评接口2324-t20260823-99fe/implementation-artifacts") {
    throw new Error(`impl=${impl}`);
  }
  if (cfg.modules.bmm.planning_artifacts !== "D:/super-blend-heart/design-docs/bmad-output/测评接口2324-t20260823-99fe") {
    throw new Error(`planning=${cfg.modules.bmm.planning_artifacts}`);
  }
});
check("custom resolves real bmad-generate-project-context workflow", () => {
  const skill = path.join(ROOT, "skills", "pack", "bmad", "bmad-generate-project-context");
  const merged = customForCli(ROOT, skill, ["workflow.persistent_facts", "workflow.on_complete"]);
  if (!Array.isArray(merged["workflow.persistent_facts"])) throw new Error("persistent_facts missing");
  if (merged["workflow.on_complete"] !== "") throw new Error("on_complete should be empty");
});
check("context warns when canonical missing (pre-generation state)", () => {
  const canonical = path.join(ROOT, "design-docs", "bmad-output", "project-context.md");
  const existed = fs.existsSync(canonical);
  const skill = path.join(ROOT, "skills", "pack", "bmad", "bmad-generate-project-context");
  const merged = customForCli(ROOT, skill);
  const facts = merged.workflow.persistent_facts || [];
  const resolved = resolvePersistentFacts(ROOT, facts, {
    outputFolder: path.join(ROOT, "design-docs", "bmad-output"),
  });
  const vendorHits = resolved.facts.filter((f) => f.source.startsWith("vendor/"));
  if (vendorHits.length) throw new Error(`vendor leaked: ${vendorHits.map((f) => f.source)}`);
  if (!existed && !resolved.warnings.length) {
    // Canonical missing must produce a warning, not silence.
    throw new Error("expected warning for missing canonical project-context");
  }
});

// ---------------------------------------------------------------------------
console.log("== project-context generator (dry-run) ==");
check("dry-run against real project_map produces systems", () => {
  const result = generateProjectContext({ root: ROOT, dryRun: true });
  if (!result.systems.length) throw new Error("no systems parsed from project_map.md");
  const present = result.systems.filter((s) => s.present);
  if (!present.some((s) => s.system === "mallstock") || !present.some((s) => s.system === "mallgoods")) {
    throw new Error(`expected mallstock/mallgoods, got ${present.map((s) => s.system)}`);
  }
  if (!/^[0-9a-f]{16}$/.test(result.fingerprint)) throw new Error("bad fingerprint");
});
check("idempotency: same inputs -> unchanged", () => {
  const tmp = tmpdir("bh-bmad-pc-");
  const fakeRoot = tmp;
  const mapDir = path.join(fakeRoot, "config");
  fs.mkdirSync(mapDir, { recursive: true });
  fs.writeFileSync(path.join(mapDir, "project_map.md"), "| 系统 | 路径 |\n| --- | --- |\n");
  const output = path.join(fakeRoot, "out");
  const first = generateProjectContext({ root: fakeRoot, output });
  if (first.status !== "written") throw new Error(`expected written, got ${first.status}`);
  const second = generateProjectContext({ root: fakeRoot, output });
  if (second.status !== "unchanged") throw new Error(`expected unchanged, got ${second.status}`);
  const forced = generateProjectContext({ root: fakeRoot, output, force: true });
  if (forced.status !== "written") throw new Error(`expected written on force, got ${forced.status}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});
check("degraded when project_map missing", () => {
  const tmp = tmpdir("bh-bmad-pc2-");
  const result = generateProjectContext({ root: tmp, dryRun: true });
  if (result.context_status !== "degraded") throw new Error(`expected degraded, got ${result.context_status}`);
  if (result.blocked_reason !== "no project_map.md") throw new Error("blocked_reason wrong");
  fs.rmSync(tmp, { recursive: true, force: true });
});
check("ensureFresh: missing writes, stale rewrites, unchanged skips", () => {
  const tmp = tmpdir("bh-bmad-fresh-");
  const mapFile = path.join(tmp, "config", "project_map.md");
  fs.mkdirSync(path.dirname(mapFile), { recursive: true });
  fs.writeFileSync(mapFile, "| 系统 | 路径 |\n| --- | --- |\n| sys-a | ./sys-a |\n");
  const first = ensureFreshProjectContext(tmp);
  if (first.status !== "written") throw new Error(`expected written, got ${first.status}`);
  const second = ensureFreshProjectContext(tmp);
  if (second.status !== "unchanged") throw new Error(`expected unchanged, got ${second.status}`);
  fs.writeFileSync(mapFile, "| 系统 | 路径 |\n| --- | --- |\n| sys-b | ./sys-b |\n");
  const third = ensureFreshProjectContext(tmp);
  if (third.status !== "written") throw new Error(`expected written after input change, got ${third.status}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error("FAILED:");
  for (const f of failed) console.error(`  - ${f.name}: ${f.error}`);
  process.exit(1);
}
