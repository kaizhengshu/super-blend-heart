#!/usr/bin/env node
/**
 * bh-doctor � blend-heart ????
 * ??:
 *   cd blend-heart && node plugin/tools/bh-doctor/index.mjs
 *   node plugin/tools/bh-doctor/index.mjs --catalog
 *   node plugin/tools/bh-doctor/index.mjs --json
 *
 * Exit: 0 = ???1 = ? error?2 = ? warn?? error?
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const catalogOnly = process.argv.includes("--catalog");
const asJson = process.argv.includes("--json");

/** @type {string[]} */
const errors = [];
/** @type {string[]} */
const warns = [];
/** @type {string[]} */
const oks = [];

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function fail(msg) {
  errors.push(msg);
}
function warn(msg) {
  warns.push(msg);
}
function ok(msg) {
  oks.push(msg);
}

function parseBaseIndex(text) {
  const items = [];
  let cur = null;
  let inEntries = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^entries:\s*$/.test(line)) {
      inEntries = true;
      continue;
    }
    if (!inEntries) continue;
    if (/^[a-zA-Z_]/.test(line) && !/^\s/.test(line)) break;
    const idM = line.match(/^\s{2}([a-z0-9][a-z0-9-]*)\s*:\s*$/);
    if (idM) {
      cur = { id: idM[1], summary: "", path: "", when: "" };
      items.push(cur);
      continue;
    }
    if (!cur) continue;
    const sm = line.match(/^\s+summary:\s*(.+)\s*$/);
    if (sm) cur.summary = sm[1].replace(/^["']|["']$/g, "");
    const pm = line.match(/^\s+path:\s*(.+)\s*$/);
    if (pm) cur.path = pm[1].replace(/^["']|["']$/g, "");
    const wm = line.match(/^\s+when:\s*(.+)\s*$/);
    if (wm) cur.when = wm[1].replace(/^["']|["']$/g, "");
  }
  return items;
}

function parsePresetsBase(text) {
  const ids = [];
  let inBase = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s+base:\s*$/.test(line)) {
      inBase = true;
      continue;
    }
    if (inBase) {
      if (/^\s+[a-zA-Z_]/.test(line) && !/^\s+-/.test(line)) break;
      if (/^[a-zA-Z_]/.test(line) && !/^\s/.test(line)) break;
      const m = line.match(/^\s+-\s+([a-z0-9][a-z0-9-]*)\s*$/);
      if (m) ids.push(m[1]);
      else if (
        line.trim() &&
        !line.trim().startsWith("#") &&
        !/^\s+-/.test(line)
      ) {
        if (!/^\s/.test(line)) break;
      }
    }
  }
  return ids;
}

function normPluginEntry(p) {
  return String(p || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "");
}

if (catalogOnly) {
  if (!exists("config/base-index.yaml")) {
    console.error("?? config/base-index.yaml");
    process.exit(1);
  }
  const items = parseBaseIndex(read("config/base-index.yaml"));
  console.log(`bh-doctor --catalog � ${items.length} ? base-index\n`);
  for (const it of items) {
    console.log(`- ${it.id}`);
    console.log(`  summary: ${it.summary || "(?)"}`);
    console.log(`  path:    ${it.path || "(?)"}`);
    console.log(`  when:    ${it.when || "(?)"}`);
  }
  process.exit(0);
}

for (const gone of [
  "config/manifest.yaml",
  "config/modules.yaml",
  "config/registry.yaml",
  "config/workflows.yaml",
  "config/capabilities.yaml",
  "config/profiles",
]) {
  if (exists(gone)) fail(`??????: ${gone}`);
}
ok("??? manifest/modules/registry/workflows/capabilities/profiles");

if (!exists("config/base-index.yaml")) {
  fail("?? config/base-index.yaml");
} else {
  const caps = parseBaseIndex(read("config/base-index.yaml"));
  if (!caps.length) fail("base-index.yaml ??? entries");
  let missing = 0;
  for (const c of caps) {
    if (!c.path) {
      fail(`base-index ${c.id} ? path`);
      missing++;
      continue;
    }
    if (!exists(c.path)) {
      fail(`base-index ?????: ${c.id} ? ${c.path}`);
      missing++;
    }
    if (!c.summary) fail(`base-index ${c.id} ? summary`);
    if (!c.when) fail(`base-index ${c.id} ? when`);
  }
  if (!missing) ok(`base-index INDEX ${caps.length} ?????`);
  const presets = parsePresetsBase(read("config/base-index.yaml"));
  if (!presets.length) fail("base-index.yaml ? presets.base");
  else ok(`base-index presets.base = ${presets.length} ?`);
}

if (!exists("config/user.yaml") && !exists("config/user.yaml.example")) {
  fail("?? config/user.yaml ? user.yaml.example");
} else ok("user ????");

if (!exists("config/packs.yaml")) fail("?? config/packs.yaml");
else ok("config/packs.yaml ??");

const packsText = exists("config/packs.yaml") ? read("config/packs.yaml") : "";
for (const pack of ["chat", "bh-dev-assist", "bmad", "superpowers"]) {
  if (!new RegExp(`^\\s{2}${pack}:\\s*$`, "m").test(packsText)) {
    fail(`packs.yaml ?? Pack: ${pack}`);
  } else ok(`packs.yaml ? ${pack}`);
}

const agentExists = (name) =>
  exists(`.opencode/agents/${name}.md`) ||
  exists(`.opencode/agents/default-dev-agents/${name}.md`);

if (/agent:\s*bh-dev-assist|entry:\s*bh-dev-assist/.test(packsText)) {
  if (!agentExists("bh-dev-assist")) {
    fail("packs.bh-dev-assist ? Agent?bh-dev-assist.md");
  } else ok("bh-dev-assist agent ??");
}

if (!exists("config/bh-dev-assist.yaml")) {
  fail("???? SSOT: config/bh-dev-assist.yaml");
} else ok("bh-dev-assist.yaml ??");

if (
  exists("modules/dev-orch") ||
  exists(".opencode/agents/dev-coordinator.md")
) {
  fail("?????? modules/dev-orch ? dev-coordinator.md");
} else ok("? dev-orch / dev-coordinator ??");

for (const [pack, agent] of [
  ["chat", "bh-chat"],
  ["bmad", "bh-bmad"],
  ["superpowers", "bh-superpowers"],
]) {
  if (new RegExp(`^\\s{2}${pack}:\\s*$`, "m").test(packsText)) {
    if (!exists(`.opencode/agents/${agent}.md`)) {
      fail(`packs.${pack} ? Agent: .opencode/agents/${agent}.md`);
    } else ok(`Pack ${pack} ? Agent ${agent} ??`);
  }
}

if (!exists(".opencode/agents/bh-welcome.md")) {
  fail("???? Agent: .opencode/agents/bh-welcome.md");
} else ok("?? Agent bh-welcome ??");

if (!exists(".opencode/plugins/bh-session-welcome.js")) {
  fail("???? bh-session-welcome");
} else ok("Server ?? bh-session-welcome ??");

if (!exists(".opencode/plugins/bh-pack-skills.js")) {
  fail("?? Pack ????: .opencode/plugins/bh-pack-skills.js");
} else ok("Pack ???? bh-pack-skills ??");

if (!exists(".opencode/plugins/bh-dev-runtime.js")) {
  fail("?? bh-dev-runtime: .opencode/plugins/bh-dev-runtime.js");
} else ok("bh-dev-runtime ????");

if (!exists(".opencode/lib/bh-dev-runtime/topic-stage-manager.js")) {
  fail("?? topic-stage-manager");
} else ok("bh-dev-runtime TopicStageManager ??");

if (!exists(".opencode/lib/bh-dev-runtime/agents-proximity.js")) {
  warn("?? agents-proximity.js??? AGENTS ???");
} else ok("agents-proximity ??");

if (!agentExists("bh-plan")) fail("?? Agent: bh-plan.md");
else ok("bh-plan agent ??");

if (!agentExists("bh-build")) fail("?? Agent: bh-build.md");
else ok("bh-build agent ??");

if (!exists(".opencode/lib/bh-pack-mount-lib.js")) fail("?? bh-pack-mount-lib");
else ok("bh-pack-mount-lib ??");

if (!exists(".opencode/lib/bh-route-lib.js")) fail("?? bh-route-lib");
else ok("bh-route-lib ??");

if (!exists(".opencode/lib/bh-dev-assist-config.mjs")) {
  fail("?? bh-dev-assist-config.mjs??? loader?");
} else ok("bh-dev-assist-config loader ??");

if (!exists("modules/bh-dev-assist/workflow-outline.md")) {
  fail("?? modules/bh-dev-assist/workflow-outline.md");
} else ok("bh-dev-assist ??????");

if (!exists(".opencode/commands/bh-start-work.md")) {
  fail("?? /bh-start-work?.opencode/commands/?");
} else ok("?? bh-start-work / bh-stop / bh-handoff ??");

for (const cmd of ["bh-stop.md", "bh-handoff.md"]) {
  if (!exists(`.opencode/commands/${cmd}`)) fail(`???? ${cmd}`);
}

if (!exists("AGENTS.md")) warn("???? AGENTS.md");
else ok("?? AGENTS.md ??");

if (!exists("plugin/hourly-skills/bmad")) {
  fail("?? BMAD ???: plugin/hourly-skills/bmad/");
} else ok("BMAD ?????");

if (!exists("plugin/hourly-skills/superpowers/using-superpowers/SKILL.md")) {
  fail("?? Superpowers ????");
} else ok("Superpowers Pack ????");

if (!exists("config/project_map.md")) {
  fail("?? config/project_map.md??? project_map.example.md ???");
} else {
  const mapText = read("config/project_map.md");
  const rowN = [...mapText.matchAll(/^\|\s*`?[a-z][a-z0-9-]*`?\s*\|/gm)].length;
  ok(`project_map.md ready (~${rowN} system rows)`);
}

for (const d of [
  "../design-docs/chat",
  "../design-docs/bh-dev-assist",
  "../design-docs/bmad-output",
  "../design-docs/superpowers",
]) {
  if (!exists(d)) fail(`?????: ${d}`);
}
ok("Pack ?????");

for (const name of [
  "bh-worker-researcher",
  "bh-worker-analysis",
  "bh-worker-backend",
  "bh-worker-frontend",
  "bh-worker-gateway",
  "bh-worker-unittest",
  "bh-worker-validation",
]) {
  if (!exists(`.opencode/agents/default-dev-agents/${name}.md`)) {
    fail(`???? Agent: ${name}`);
  }
}
ok("default-dev-agents ????");

try {
  const { HOST_PLUGINS } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-route-lib.js")).href
  );
  const { resolveMount } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-pack-mount-lib.js")).href
  );

  if (!exists(".opencode/opencode.json")) {
    fail("?? .opencode/opencode.json");
  } else {
    let oc;
    try {
      oc = JSON.parse(read(".opencode/opencode.json"));
    } catch (e) {
      fail(`opencode.json ????: ${e.message || e}`);
      oc = null;
    }

    if (oc) {
      const plugins = Array.isArray(oc.plugin) ? oc.plugin.map(String) : [];
      const norms = plugins.map(normPluginEntry);
      const seen = new Set();
      const dups = [];
      for (const p of norms) {
        if (seen.has(p)) dups.push(p);
        seen.add(p);
      }
      if (dups.length) {
        fail(`opencode.json ?? plugin: ${[...new Set(dups)].join(", ")}`);
      } else ok("opencode.json ??? plugin");

      const miss = [];
      for (const exp of HOST_PLUGINS) {
        const base = path.posix.basename(normPluginEntry(exp));
        if (!norms.some((n) => path.posix.basename(n) === base)) {
          miss.push(exp);
        }
      }
      if (miss.length) {
        fail(`opencode.json ?? HOST_PLUGINS: ${miss.join(", ")}`);
      } else ok("opencode.json ??? HOST_PLUGINS");

      const forbidden = norms.filter(
        (n) => /(?:^|\/)superpowers\.js$/.test(n) && !n.includes("bh-"),
      );
      if (forbidden.length) {
        fail(`???????? superpowers.js: ${forbidden.join(", ")}`);
      }

      const mount = resolveMount(ROOT);
      if (mount.error) {
        warn(`resolveMount: ${mount.error} (active_pack=${mount.active_pack})`);
      } else {
        ok(`resolveMount active_pack=${mount.active_pack}`);
      }

      const cfgPaths = Array.isArray(oc.skills?.paths)
        ? oc.skills.paths.map((p) => path.resolve(String(p)))
        : [];
      const mountAbs = (mount.paths_abs || []).map((p) =>
        path.resolve(String(p)),
      );

      if (mountAbs.length && cfgPaths.length) {
        const missingInOc = mountAbs.filter(
          (m) =>
            !cfgPaths.some(
              (c) => c === m || c.toLowerCase() === m.toLowerCase(),
            ),
        );
        if (missingInOc.length) {
          // Expected: pack switch only writes user.yaml; skills injected at runtime
          ok(
            `skills runtime-injected (disk opencode.json may lag mount): ${missingInOc
              .map((p) => path.basename(p))
              .join(", ")}`,
          );
        } else {
          ok("opencode.json skills.paths matches resolveMount");
        }
        const extraInOc = cfgPaths.filter(
          (c) =>
            !mountAbs.some(
              (m) => m === c || m.toLowerCase() === c.toLowerCase(),
            ),
        );
        if (extraInOc.length > 3) {
          warn(`skills.paths has ${extraInOc.length} extras vs mount`);
        }
      } else if (mountAbs.length && !cfgPaths.length) {
        ok("skills runtime-injected (no skills.paths on disk)");
      } else {
        ok("skills.paths / mount check done");
      }
    }
  }
} catch (e) {
  fail(`??/??????: ${e.message || e}`);
}

const exitCode = errors.length ? 1 : warns.length ? 2 : 0;

if (asJson) {
  console.log(
    JSON.stringify(
      {
        ok: exitCode === 0,
        exit: exitCode,
        errors,
        warns,
        oks,
      },
      null,
      2,
    ),
  );
  process.exit(exitCode);
}

for (const m of oks) console.log(`OK    ${m}`);
for (const m of warns) console.log(`WARN  ${m}`);
for (const m of errors) console.log(`FAIL  ${m}`);
console.log(
  exitCode === 0
    ? `\n??: ${oks.length} ?`
    : exitCode === 2
      ? `\n??: ${warns.length} ? WARN?? FAIL?� OK ${oks.length}`
      : `\n??: ${errors.length} FAIL � ${warns.length} WARN � OK ${oks.length}`,
);
if (errors.length || warns.length) {
  console.log(
    `??: ? base-index ? node plugin/tools/bh-doctor/index.mjs --catalog`,
  );
  console.log(`JSON: node plugin/tools/bh-doctor/index.mjs --json`);
}
process.exit(exitCode);
