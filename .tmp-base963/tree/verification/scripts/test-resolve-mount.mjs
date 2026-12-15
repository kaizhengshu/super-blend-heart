import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import {
  resolveMount,
  writeUserActivePack,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

function setPack(id) {
  writeUserActivePack(root, id);
  const m = resolveMount(root);
  if (m.legacy_fallback) throw new Error("legacy_fallback must be false");
  if (m.error) throw new Error(`mount error: ${m.error}`);
  return m;
}

for (const id of ["bh-dev-assist", "bmad", "superpowers"]) {
  const m = setPack(id);
  console.log(
    JSON.stringify(
      {
        pack: id,
        active_pack: m.active_pack,
        paths: m.paths,
        entry: m.entry,
        entry_type: m.entry_type,
        skillCount: m.skills.length,
        allow: Object.keys(m.skill_permission).filter(
          (k) => m.skill_permission[k] === "allow",
        ),
      },
      null,
      2,
    ),
  );
}

writeUserActivePack(root, "bh-dev-assist");
console.log("restored active_pack=bh-dev-assist");
