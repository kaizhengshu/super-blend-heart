#!/usr/bin/env node
/**
 * bh-bmad — environment-agnostic BMad runtime bridge (CLI).
 *
 * Usage:
 *   node tools/bh-bmad/index.mjs config [--project-root P] [--key k]... [--topic T]
 *   node tools/bh-bmad/index.mjs custom --skill S [--key k]...
 *   node tools/bh-bmad/index.mjs memlog init --workspace DIR [--field k=v]...
 *   node tools/bh-bmad/index.mjs memlog append --workspace DIR|--path FILE --text T [--type X] [--by W]
 *   node tools/bh-bmad/index.mjs memlog set --workspace DIR|--path FILE --key K --value V
 *   node tools/bh-bmad/index.mjs context [--skill S] [--topic T] [--project-root P]
 *   node tools/bh-bmad/index.mjs project-context [--force] [--dry-run] [--output DIR]
 *   node tools/bh-bmad/index.mjs self-test
 *
 * All output is JSON on stdout; errors go to stderr and exit non-zero.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  configForCli,
  customForCli,
  ensureFreshProjectContext,
  expandGlob,
  findProjectRoot,
  memlogAppend,
  memlogInit,
  memlogSet,
  parseProjectMap,
  resolveConfig,
  resolveCustomization,
  resolveOutputFolder,
  resolvePersistentFacts,
  selfTest,
  generateProjectContext,
  toPosix,
} from "./lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function jsonOut(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}

function fail(msg, code = 1) {
  process.stderr.write(`error: ${msg}\n`);
  process.exit(code);
}

function usage() {
  process.stdout.write(
    `bh-bmad runtime bridge

  config [--project-root P] [--key k]... [--topic T]
  custom --skill S [--key k]...
  memlog init|append|set ...
  context [--skill S] [--topic T] [--project-root P]
  project-context [--force] [--dry-run] [--output DIR] [--no-scan]
  self-test
`
  );
}

/** Minimal flag parser: returns {flags: Map, positionals: []}. */
function parseArgs(argv) {
  const flags = new Map();
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      let value;
      if (eq !== -1) {
        value = arg.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        value = argv[i + 1];
        i += 1;
      } else {
        value = true;
      }
      if (flags.has(key)) {
        const prev = flags.get(key);
        flags.set(key, Array.isArray(prev) ? [...prev, value] : [prev, value]);
      } else {
        flags.set(key, value);
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, positionals };
}

function getRoot(flags) {
  const given = flags.get("project-root");
  if (given && typeof given === "string") {
    const resolved = path.resolve(given);
    if (!fs.existsSync(path.join(resolved, "vendor", "_bmad")) && !fs.existsSync(path.join(resolved, "_bmad"))) {
      fail(`--project-root ${resolved} has no _bmad entity`);
    }
    return resolved;
  }
  const found = findProjectRoot(path.resolve(__dirname, "../..")) || findProjectRoot(process.cwd());
  if (!found) fail("no _bmad entity found (looked for vendor/_bmad or _bmad under blend-heart)");
  return found;
}

function getKeys(flags) {
  const keys = flags.get("key");
  if (keys === undefined) return [];
  return (Array.isArray(keys) ? keys : [keys]).map(String);
}

function resolveSkill(root, skill) {
  const fromCwd = path.resolve(String(skill));
  if (fs.existsSync(path.join(fromCwd, "customize.toml"))) return fromCwd;
  const fromRoot = path.resolve(root, String(skill));
  if (fs.existsSync(path.join(fromRoot, "customize.toml"))) return fromRoot;
  fail(`--skill ${skill} has no customize.toml (checked cwd and project root)`);
  return null;
}

function cmdConfig(flags) {
  const root = getRoot(flags);
  const topic = flags.get("topic");
  jsonOut(configForCli(root, { keys: getKeys(flags), topic: topic ? String(topic) : undefined }));
}

function cmdCustom(flags) {
  const root = getRoot(flags);
  const skill = flags.get("skill");
  if (!skill) fail("custom requires --skill <dir>");
  const skillDir = resolveSkill(root, skill);
  jsonOut(customForCli(root, skillDir, getKeys(flags)));
}

function cmdMemlog(flags, positional) {
  const action = positional[0];
  const value = (k) => (flags.has(k) ? String(flags.get(k)) : undefined);
  const workspace = value("workspace");
  const file = value("path");
  if (!workspace && !file) fail("memlog requires --workspace DIR or --path FILE");
  if (workspace && file) fail("memlog accepts --workspace OR --path, not both");
  try {
    if (action === "init") {
      const fields = flags.get("field");
      const fieldList = fields === undefined ? [] : (Array.isArray(fields) ? fields : [fields]).map(String);
      jsonOut(memlogInit({ workspace, file, fields: fieldList }));
    } else if (action === "append") {
      const text = value("text");
      if (!text) fail("memlog append requires --text");
      jsonOut(memlogAppend({ workspace, file, text, type: value("type") || "", by: value("by") || "" }));
    } else if (action === "set") {
      const key = value("key");
      const val = value("value");
      if (!key || val === undefined) fail("memlog set requires --key and --value");
      jsonOut(memlogSet({ workspace, file, key, value: val }));
    } else {
      fail(`unknown memlog action: ${action} (init|append|set)`);
    }
  } catch (err) {
    fail(err.message, 2);
  }
}

function cmdContext(flags) {
  const root = getRoot(flags);
  const refresh = ensureFreshProjectContext(root);
  const topic = flags.get("topic") ? String(flags.get("topic")) : undefined;
  const skill = flags.get("skill");
  let facts = [];
  let warnings = [];
  if (skill) {
    const skillDir = resolveSkill(root, skill);
    const merged = resolveCustomization(root, skillDir);
    const block = merged.workflow || merged.agent || {};
    facts = block.persistent_facts || [];
  }
  const outputFolder = resolveOutputFolder(resolveConfig(root), root);
  const resolved = resolvePersistentFacts(root, facts, { outputFolder });
  const canonical = path.join(outputFolder, "project-context.md");
  if (!facts.length) {
    if (fs.existsSync(canonical)) {
      const rel = toPosix(path.relative(root, canonical));
      const loaded = resolvePersistentFacts(root, [`file:{project-root}/${rel}`], { outputFolder });
      jsonOut({
        project_root: toPosix(root),
        topic: topic || null,
        canonical: rel,
        context_refresh: refresh,
        facts: loaded.facts,
        warnings: loaded.warnings,
      });
      return;
    }
    jsonOut({
      project_root: toPosix(root),
      topic: topic || null,
      canonical: toPosix(path.relative(root, canonical)),
      context_refresh: refresh,
      facts: [],
      warnings: ["canonical project-context.md missing — run `node tools/bh-bmad/index.mjs project-context`"],
    });
    return;
  }
  jsonOut({
    project_root: toPosix(root),
    topic: topic || null,
    skill: skill ? toPosix(resolveSkill(root, skill)) : null,
    context_refresh: refresh,
    facts: resolved.facts,
    warnings: resolved.warnings,
  });
}

function cmdProjectContext(flags) {
  const root = getRoot(flags);
  const result = generateProjectContext({
    root,
    force: Boolean(flags.get("force")),
    dryRun: Boolean(flags.get("dry-run")),
    noScan: Boolean(flags.get("no-scan")),
    output: flags.get("output") ? path.resolve(String(flags.get("output"))) : undefined,
  });
  jsonOut(result);
}

function main() {
  const { flags, positionals } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    usage();
    return;
  }
  if (cmd === "config") return cmdConfig(flags);
  if (cmd === "custom") return cmdCustom(flags);
  if (cmd === "memlog") return cmdMemlog(flags, positionals.slice(1));
  if (cmd === "context") return cmdContext(flags);
  if (cmd === "project-context") return cmdProjectContext(flags);
  if (cmd === "self-test") {
    const root = (() => {
      try {
        return getRoot(flags);
      } catch {
        return null;
      }
    })();
    const result = selfTest(root);
    jsonOut(result);
    process.exitCode = result.ok ? 0 : 1;
    return;
  }
  fail(`unknown command: ${cmd}`);
}

main();
