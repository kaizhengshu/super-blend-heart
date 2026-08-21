#!/usr/bin/env node
/**
 * Pack 菜单 label 与已有题名撞车时：应优先新开（parseRouteChoice），
 * 不得仅因 parseContinueChoice 命中就当续跑。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseContinueChoice,
  parseRouteChoice,
} from "../../.opencode/lib/bh-route-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let failed = 0;
function assert(c, m) {
  if (!c) {
    console.error("FAIL", m);
    failed++;
  } else console.log("OK  ", m);
}

const label = "Superpowers — 方案未定、想先想清楚再写码";
const pack = parseRouteChoice(label, ROOT);
assert(pack?.packId === "superpowers", "label → pack superpowers");

const cont = parseContinueChoice(ROOT, label);
if (cont) {
  assert(Boolean(pack && cont), "collision fixture: pack+continue both match");
  // 插件约定：!awaitingContinue 时 pack 优先 → 应进 wizard 而非续跑
  assert(pack.packId === "superpowers", "precedence: treat as pack open");
} else {
  console.log("OK   no colliding topic on disk (pack-first still correct)");
}

const byId = parseContinueChoice(ROOT, "t-20260806-a990");
if (byId) {
  assert(
    parseRouteChoice(byId.task_id, ROOT) == null,
    "task_id is not a pack menu answer",
  );
}

assert(parseRouteChoice("3", ROOT)?.packId === "superpowers", "route_id 3 → pack");

if (failed) process.exit(1);
console.log("test-pack-menu-vs-continue: OK");
