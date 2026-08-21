/**
 * disabled_packs filter smoke test
 */
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  resolveMount,
  listDisabledPacks,
  isPackDisabled,
  parsePackYaml,
  writeUserActivePack,
} from "../../.opencode/lib/bh-pack-mount-lib.js";
import { listOpenRouteChoices } from "../../.opencode/lib/bh-route-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const userPath = path.join(root, "control/pack-load.yaml");
const backup = fs.readFileSync(userPath, "utf8");

try {
  const inlineParsed = parsePackYaml(
    "active_pack: superpowers\ndisabled_packs:\n  [bh-dev-assist]\n",
  );
  if (
    !Array.isArray(inlineParsed.disabled_packs) ||
    !inlineParsed.disabled_packs.includes("bh-dev-assist")
  ) {
    throw new Error("indented inline disabled_packs should parse as array");
  }

  fs.writeFileSync(
    userPath,
    "active_pack: bmad\ndisabled_packs:\n  - bmad\n",
    "utf8",
  );
  if (!isPackDisabled({ disabled_packs: ["bmad"] }, "bmad")) {
    throw new Error("isPackDisabled");
  }
  if (listDisabledPacks({}).length !== 0) {
    throw new Error("empty disabled should be []");
  }
  const mount = resolveMount(root);
  if (mount.error !== "pack_disabled") {
    throw new Error(`expected pack_disabled, got ${mount.error}`);
  }
  const choices = listOpenRouteChoices(root);
  if (choices.some((c) => c.packId === "bmad")) {
    throw new Error("disabled pack still in open routes");
  }
  if (!choices.some((c) => c.packId === "bh-dev-assist")) {
    throw new Error("other packs should remain");
  }
  console.log("test-disabled-packs: OK");
} finally {
  fs.writeFileSync(userPath, backup, "utf8");
  writeUserActivePack(root, "bh-dev-assist");
}
