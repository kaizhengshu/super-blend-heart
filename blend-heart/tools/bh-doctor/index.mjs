#!/usr/bin/env node
/**
 * bh-doctor � blend-heart ????
 * ??:
 *   cd blend-heart && node tools/bh-doctor/index.mjs
 *   node tools/bh-doctor/index.mjs --catalog
 *   node tools/bh-doctor/index.mjs --json
 *
 * Exit: 0 = ???1 = ? error?2 = ? warn?? error?
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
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

function parseDocIndex(text) {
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

function normPluginEntry(p) {
  return String(p || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/, "");
}

if (catalogOnly) {
  if (!exists("registry/doc-index.yaml")) {
    console.error("?? registry/doc-index.yaml");
    process.exit(1);
  }
  const items = parseDocIndex(read("registry/doc-index.yaml"));
  console.log(`bh-doctor --catalog � ${items.length} ? doc-index\n`);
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

if (!exists("registry/doc-index.yaml")) {
  fail("?? registry/doc-index.yaml");
} else {
  const caps = parseDocIndex(read("registry/doc-index.yaml"));
  if (!caps.length) fail("doc-index.yaml ??? entries");
  let missing = 0;
  for (const c of caps) {
    if (!c.path) {
      fail(`doc-index ${c.id} ? path`);
      missing++;
      continue;
    }
    if (!exists(c.path)) {
      fail(`doc-index ?????: ${c.id} ? ${c.path}`);
      missing++;
    }
    if (!c.summary) fail(`doc-index ${c.id} ? summary`);
    if (!c.when) fail(`doc-index ${c.id} ? when`);
  }
  if (!missing) ok(`doc-index INDEX ${caps.length} entries ok`);
  if (/^\s*presets\s*:/m.test(read("registry/doc-index.yaml"))) {
    warn("doc-index.yaml presets is deprecated/removed; entries only");
  }
}

// Pack doc-index overlays（存在则校验；合并进有效表）
try {
  const {
    resolveEffectiveDocIndex,
    resolvePackDocIndexRel,
    loadDocIndexFile,
    PUBLIC_DOC_INDEX_REL,
  } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-doc-index-lib.js")).href
  );
  const { loadPackConfig } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-pack-mount-lib.js")).href
  );
  const { packs } = loadPackConfig(ROOT);
  let overlayCount = 0;
  for (const [packId, packDef] of Object.entries(packs || {})) {
    const packRel = resolvePackDocIndexRel(packId, packDef);
    const loaded = packRel ? loadDocIndexFile(ROOT, packRel) : null;
    if (!loaded) continue;
    overlayCount++;
    const packDoc = loaded.doc;
    const pubItems = parseDocIndex(read(PUBLIC_DOC_INDEX_REL));
    const pubIds = new Set(pubItems.map((x) => x.id));
    const packItems = parseDocIndex(read(loaded.rel));
    const packIds = new Set(packItems.map((x) => x.id));
    for (const c of packItems) {
      if (!c.path) {
        fail(`pack doc-index ${packId}/${c.id} missing path`);
        continue;
      }
      if (!exists(c.path)) {
        fail(`pack doc-index path missing: ${packId}/${c.id} → ${c.path}`);
      }
      if (!c.summary) fail(`pack doc-index ${packId}/${c.id} missing summary`);
      if (!c.when) fail(`pack doc-index ${packId}/${c.id} missing when`);
    }
    const excl = Array.isArray(packDoc.exclude_ids)
      ? packDoc.exclude_ids.map(String)
      : [];
    for (const id of excl) {
      if (!pubIds.has(id) && !packIds.has(id)) {
        fail(`pack doc-index ${packId} exclude_ids unknown: ${id}`);
      }
    }
    const effective = resolveEffectiveDocIndex(ROOT, {
      mode: "pack",
      packId,
      packDef,
    });
    ok(
      `pack doc-index overlay ${packId} → ${loaded.rel} (${Object.keys(effective.entries).length} effective)`,
    );
  }
  if (!overlayCount) ok("pack doc-index overlays: none (public only)");
  else ok(`pack doc-index overlays checked: ${overlayCount}`);
} catch (e) {
  fail(`pack doc-index overlay check: ${e.message || e}`);
}

if (!exists("control/pack-load.yaml") && !exists("control/pack-load.yaml.example")) {
  fail("missing control/pack-load.yaml (or pack-load.yaml.example)");
} else ok("pack-load.yaml present");

if (exists("control/pack-load.yaml")) {
  const userText = read("control/pack-load.yaml");
  if (/^\s*enabled_packs\s*:/m.test(userText)) {
    warn(
      "pack-load.yaml enabled_packs is deprecated; use disabled_packs (empty = all packs open)",
    );
  }
}
if (!exists("registry/packs.yaml")) fail("?? registry/packs.yaml");
else ok("registry/packs.yaml ??");

const packsText = exists("registry/packs.yaml") ? read("registry/packs.yaml") : "";
for (const pack of ["chat", "bh-dev-assist", "bmad", "superpowers", "mattpocock"]) {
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
  ["mattpocock", "bh-mattpocock"],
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

if (!exists(".opencode/lib/bh-agents-proximity.js")) {
  warn("?? agents-proximity.js??? AGENTS ???");
} else ok("agents-proximity ??");

if (!agentExists("bh-plan")) fail("?? Agent: bh-plan.md");
else ok("bh-plan agent ??");

if (!agentExists("bh-build")) fail("?? Agent: bh-build.md");
else ok("bh-build agent ??");

if (!exists(".opencode/lib/bh-pack-mount-lib.js")) fail("?? bh-pack-mount-lib");
else ok("bh-pack-mount-lib ??");

if (!exists(".opencode/lib/bh-load-result-lib.js")) fail("?? bh-load-result-lib");
else ok("bh-load-result-lib ??");

if (!exists(".opencode/lib/bh-registry-lib.js")) fail("?? bh-registry-lib");
else ok("bh-registry-lib ??");

if (!exists(".opencode/lib/bh-context-threat-lib.js")) fail("?? bh-context-threat-lib");
else ok("bh-context-threat-lib ??");

if (!exists("registry/system-capabilities.yaml") && !exists("registry/platform-capabilities.yaml")) {
  fail("missing registry/system-capabilities.yaml");
} else ok("registry/system-capabilities.yaml");

if (!exists(".opencode/lib/bh-platform-lib.js")) fail("?? bh-platform-lib");
else ok("bh-platform-lib ??");

if (!exists(".opencode/lib/bh-route-lib.js")) fail("?? bh-route-lib");
else ok("bh-route-lib ??");

if (!exists("packs/bh-dev-assist/workflow-outline.md")) {
  fail("?? packs/bh-dev-assist/workflow-outline.md");
} else ok("bh-dev-assist ??????");

if (!exists(".opencode/commands/bh-dev-assist-start-work.md")) {
  fail("?? /bh-dev-assist-start-work?.opencode/commands/?");
} else ok("?? bh-dev-assist-start-work / bh-update-topic-progress ??");

for (const cmd of ["bh-update-topic-progress.md"]) {
  if (!exists(`.opencode/commands/${cmd}`)) fail(`???? ${cmd}`);
}

if (!exists("AGENTS.md")) warn("???? AGENTS.md");
else ok("?? AGENTS.md ??");

if (!exists("skills/pack/bmad")) {
  fail("?? BMAD ???: skills/pack/bmad/");
} else ok("BMAD ?????");

if (!exists("skills/pack/superpowers/using-superpowers/SKILL.md")) {
  fail("?? Superpowers ????");
} else ok("Superpowers Pack ????");

if (!exists("skills/pack/mattpocock/ask-matt/SKILL.md")) {
  fail("?? mattpocock ????: skills/pack/mattpocock/ask-matt/SKILL.md");
} else ok("mattpocock Pack ?????");

if (!exists("config/project_map.md")) {
  fail("missing config/project_map.md (copy from config/project_map.example.md)");
} else {
  const mapRel = "config/project_map.md";
  const mapText = read(mapRel);
  const rowN = [...mapText.matchAll(/^\|\s*`?[a-z][a-z0-9-]*`?\s*\|/gm)].length;
  ok(`project_map.md ready (~${rowN} system rows via ${mapRel})`);
}

for (const d of [
  "../design-docs/chat",
  "../design-docs/bh-dev-assist",
  "../design-docs/bmad-output",
  "../design-docs/superpowers",
  "../design-docs/mattpocock",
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
  const { validateRegistryPaths } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-registry-lib.js")).href
  );
  const idx = validateRegistryPaths(ROOT);
  for (const e of idx.errors) fail(`registry: ${e}`);
  if (!idx.errors.length) ok("registry packs + doc-index paths");
  for (const w of idx.warns) warn(`registry: ${w}`);

  const { validatePlatformConfig } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-platform-lib.js")).href
  );
  const plat = validatePlatformConfig(ROOT);
  for (const e of plat.errors) fail(`platform: ${e}`);
  if (!plat.errors.length) ok("system-capabilities + packs/*/system-capabilities.yaml");
  for (const w of plat.warns) warn(`platform: ${w}`);

  const { HOST_PLUGINS } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-route-lib.js")).href
  );
  const { resolveMount } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-pack-mount-lib.js")).href
  );
  const { resolveLoadResult, toLoadResultPublic } = await import(
    pathToFileURL(path.join(ROOT, ".opencode/lib/bh-load-result-lib.js")).href
  );

  const loadResultProbe = resolveLoadResult(ROOT);
  if (loadResultProbe.contextPack?.threatScan?.ok === false) {
    warn(
      `contextPack threatScan findings: ${loadResultProbe.contextPack.threatScan.findings?.length ?? 0}`,
    );
  } else {
    ok("contextPack threatScan stable tier clean");
  }
  ok(`LoadResult.tools.base=${loadResultProbe.tools?.base || "?"}`);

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

      const loadResult = resolveLoadResult(ROOT);
      const pub = toLoadResultPublic(loadResult);
      for (const field of [
        "selection",
        "tools",
        "skills",
        "contextPack",
        "coreSlot",
      ]) {
        if (pub[field] == null) fail(`LoadResult missing ${field}`);
      }
      if (pub.loadResultVersion !== 1) fail("LoadResult version != 1");
      else {
        ok(
          `LoadResult v1 pack=${pub.selection?.packId ?? "(guide)"} mode=${pub.selection?.mountMode}`,
        );
      }
      const lrSkills = loadResult.skills?.names || [];
      const mountSkills = mount.skills || [];
      if (
        !loadResult.errors.length &&
        JSON.stringify([...lrSkills].sort()) !==
          JSON.stringify([...mountSkills].sort())
      ) {
        fail("LoadResult.skills.names !== resolveMount.skills");
      } else if (!loadResult.errors.length) {
        ok("LoadResult.skills aligns with resolveMount");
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
          // Expected: pack switch only writes pack-load.yaml; skills injected at runtime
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
    `??: ? doc-index ? node tools/bh-doctor/index.mjs --catalog`,
  );
  console.log(`JSON: node tools/bh-doctor/index.mjs --json`);
}
process.exit(exitCode);
