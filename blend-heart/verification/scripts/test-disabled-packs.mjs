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
    "disabled_packs:\n  [superpowers]\n",
  );
  if (
    !Array.isArray(inlineParsed.disabled_packs) ||
    !inlineParsed.disabled_packs.includes("superpowers")
  ) {
    throw new Error("indented inline disabled_packs should parse as array");
  }

  fs.writeFileSync(userPath, "disabled_packs:\n  - superpowers\n", "utf8");
  writeUserActivePack(root, "superpowers");
  if (!isPackDisabled({ disabled_packs: ["superpowers"] }, "superpowers")) {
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
  if (choices.some((c) => c.packId === "superpowers")) {
    throw new Error("disabled pack still in open routes");
  }
  if (!choices.some((c) => c.packId === "chat")) {
    throw new Error("other packs should remain");
  }
  console.log("test-disabled-packs: OK");
} finally {
  fs.writeFileSync(userPath, backup, "utf8");
  writeUserActivePack(root, "superpowers");
}
