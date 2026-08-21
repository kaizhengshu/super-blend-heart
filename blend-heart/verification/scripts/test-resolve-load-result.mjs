/**
 * LoadResult v1 smoke test — selection / tools / skills / contextPack / coreSlot
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveLoadResult,
  toLoadResultPublic,
  applyLoadResultToConfig,
} from "../../.opencode/lib/bh-load-result-lib.js";
import { writeUserActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const REQUIRED = [
  "selection",
  "tools",
  "skills",
  "contextPack",
  "coreSlot",
];

function assertFields(lr, label) {
  for (const f of REQUIRED) {
    if (lr[f] == null) throw new Error(`${label}: missing field ${f}`);
  }
  if (lr.loadResultVersion !== 1) {
    throw new Error(`${label}: loadResultVersion must be 1`);
  }
}

// guide mode
const guide = resolveLoadResult(root, { mode: "guide" });
assertFields(guide, "guide");
if (guide.selection.mountMode !== "guide") {
  throw new Error("guide: mountMode");
}
if (guide.coreSlot.agent !== "bh-welcome") {
  throw new Error("guide: coreSlot.agent");
}
if (!guide.contextPack.stable?.length) {
  throw new Error("guide: contextPack.stable empty");
}

// pack modes
for (const packId of ["bh-dev-assist", "bmad", "superpowers", "mattpocock"]) {
  writeUserActivePack(root, packId);
  const lr = resolveLoadResult(root, { mode: "pack" });
  assertFields(lr, packId);
  if (lr.selection.packId !== packId) {
    throw new Error(`${packId}: selection.packId`);
  }
  if (lr.coreSlot.packId !== packId) {
    throw new Error(`${packId}: coreSlot.packId`);
  }
  if (lr.errors.length && lr._mount?.error) {
    throw new Error(`${packId}: ${lr.errors.join(",")}`);
  }
  const config = { permission: { "*": "allow" } };
  applyLoadResultToConfig(config, lr);
  if (!Array.isArray(config.skills?.paths) || !config.skills.paths.length) {
    throw new Error(`${packId}: applyLoadResultToConfig skills.paths`);
  }
  const pub = toLoadResultPublic(lr);
  if (pub._mount) throw new Error("toLoadResultPublic must strip _mount");
  console.log(
    JSON.stringify(
      {
        pack: packId,
        mountMode: pub.selection.mountMode,
        skillCount: pub.skills.names.length,
        toolsBase: pub.tools.base,
        sessionCaps: pub.contextPack.session.length,
        indexPack: pub.contextPack.indexSources?.pack || null,
        coreEntry: pub.coreSlot.entry,
      },
      null,
      2,
    ),
  );
}

writeUserActivePack(root, "bh-dev-assist");
console.log("test-resolve-load-result: OK");
