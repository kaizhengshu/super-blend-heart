/**
 * Pack → input.system：doc-index + global system_nudge + pack_system_nudge
 * Run: node verification/scripts/test-pack-system.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DOC_INDEX_MARKER } from "../../.opencode/lib/bh-doc-index-lib.js";
import {
  GLOBAL_SYSTEM_NUDGE_MARKER,
  PACK_SYSTEM_NUDGE_MARKER,
  mergePackSystemPrompt,
  applyPackSystemToChatParams,
  resolveGlobalSystemNudgePath,
  resolvePackSystemNudgePath,
  readGlobalSystemNudgeBlock,
  readPackSystemNudgeBlock,
} from "../../.opencode/lib/bh-pack-system-lib.js";
import { resolveLoadResult } from "../../.opencode/lib/bh-load-result-lib.js";
import { writeUserActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// --- guide：不灌 ---
{
  const guide = resolveLoadResult(root, { mode: "guide" });
  const out = mergePackSystemPrompt(root, "keep", guide);
  assert(out === "keep", "guide must leave system unchanged");
}

// --- 实仓：doc-index + 全局 nudge ---
writeUserActivePack(root, "bmad");
{
  assert(
    resolveGlobalSystemNudgePath(root)?.endsWith("system-nudge.md"),
    "global nudge path",
  );
  const lr = resolveLoadResult(root, { mode: "pack" });
  const once = mergePackSystemPrompt(root, "", lr);
  assert(once.includes(DOC_INDEX_MARKER), "missing doc-index");
  assert(once.includes(GLOBAL_SYSTEM_NUDGE_MARKER), "missing global nudge");
  assert(once.includes("bmad-workflow-map"), "pack catalog entry");
  assert(once.includes("bh-update-topic-progress"), "global body");
  assert(
    once.includes("skills/hourly/bh-update-topic-progress/SKILL.md"),
    "global body has skill path",
  );

  const twice = mergePackSystemPrompt(root, once, lr);
  assert(twice === once, "merge must be idempotent");

  const input = { system: "agent-base" };
  applyPackSystemToChatParams(root, input);
  assert(
    input.system.includes("agent-base") &&
      input.system.includes(DOC_INDEX_MARKER) &&
      input.system.includes(GLOBAL_SYSTEM_NUDGE_MARKER),
    "applyPackSystemToChatParams",
  );
}

// --- tmp：全局 + Pack 叠加；Pack 可关 ---
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-pack-sys-"));
  fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "control"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "packs", "demo"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "registry", "packs.yaml"),
    [
      "packs_version: 1",
      "system_nudge: registry/system-nudge.md",
      "defaults:",
      "  pack_system_nudge: system-nudge.md",
      "packs:",
      "  demo:",
      "    label: Demo",
      "    entry: bh-chat",
      "    entry_type: agent",
      "    output: ../design-docs/demo",
      "    skills: []",
      "    route_id: '9'",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(tmp, "control", "pack-load.yaml"), "disabled_packs: []\n");
  fs.writeFileSync(
    path.join(tmp, "registry", "system-nudge.md"),
    "- global only rule\n",
  );

  assert(resolvePackSystemNudgePath(tmp, "demo") == null, "pack file missing → null");
  assert(
    readGlobalSystemNudgeBlock(tmp)?.includes("global only rule"),
    "global block",
  );

  fs.writeFileSync(
    path.join(tmp, "packs", "demo", "system-nudge.md"),
    "- pack overlay rule\n",
  );
  assert(
    resolvePackSystemNudgePath(tmp, "demo")?.endsWith("system-nudge.md"),
    "pack path",
  );
  assert(
    readPackSystemNudgeBlock(tmp, "demo")?.includes("pack overlay rule"),
    "pack block",
  );

  const fakeLr = {
    selection: { mountMode: "pack", packId: "demo" },
    contextPack: {
      onDemand: [
        { id: "doc-x", summary: "X", when: "wx", path: "x.md" },
      ],
      indexSources: { public: "registry/doc-index.yaml", pack: null },
    },
  };
  const merged = mergePackSystemPrompt(tmp, "", fakeLr);
  assert(merged.includes(DOC_INDEX_MARKER), "tmp doc-index");
  assert(merged.includes(GLOBAL_SYSTEM_NUDGE_MARKER), "tmp global");
  assert(merged.includes(PACK_SYSTEM_NUDGE_MARKER), "tmp pack");
  assert(
    merged.indexOf(GLOBAL_SYSTEM_NUDGE_MARKER) <
      merged.indexOf(PACK_SYSTEM_NUDGE_MARKER),
    "global before pack",
  );
  assert(mergePackSystemPrompt(tmp, merged, fakeLr) === merged, "idempotent");

  fs.writeFileSync(
    path.join(tmp, "registry", "packs.yaml"),
    [
      "packs_version: 1",
      "system_nudge: registry/system-nudge.md",
      "defaults:",
      "  pack_system_nudge: system-nudge.md",
      "packs:",
      "  demo:",
      "    label: Demo",
      "    entry: bh-chat",
      "    entry_type: agent",
      "    output: ../design-docs/demo",
      "    skills: []",
      "    route_id: '9'",
      "    pack_system_nudge: false",
      "",
    ].join("\n"),
  );
  assert(
    resolvePackSystemNudgePath(tmp, "demo") == null,
    "pack_system_nudge: false",
  );
  const onlyGlobal = mergePackSystemPrompt(tmp, "", fakeLr);
  assert(onlyGlobal.includes(GLOBAL_SYSTEM_NUDGE_MARKER), "global still on");
  assert(!onlyGlobal.includes(PACK_SYSTEM_NUDGE_MARKER), "pack overlay off");

  fs.writeFileSync(
    path.join(tmp, "registry", "packs.yaml"),
    [
      "packs_version: 1",
      "system_nudge: false",
      "defaults:",
      "  pack_system_nudge: system-nudge.md",
      "packs:",
      "  demo:",
      "    label: Demo",
      "    entry: bh-chat",
      "    entry_type: agent",
      "    output: ../design-docs/demo",
      "    skills: []",
      "    route_id: '9'",
      "",
    ].join("\n"),
  );
  assert(resolveGlobalSystemNudgePath(tmp) == null, "global false");
  const onlyPack = mergePackSystemPrompt(tmp, "", fakeLr);
  assert(!onlyPack.includes(GLOBAL_SYSTEM_NUDGE_MARKER), "global off");
  assert(onlyPack.includes(PACK_SYSTEM_NUDGE_MARKER), "pack still on");

  fs.rmSync(tmp, { recursive: true, force: true });
}

writeUserActivePack(root, "bh-dev-assist");
console.log("test-pack-system: OK");
