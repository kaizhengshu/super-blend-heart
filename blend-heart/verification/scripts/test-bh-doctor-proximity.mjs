/**
 * Proximity AGENTS + doctor-related unit checks.
 * Run: node verification/scripts/test-bh-doctor-proximity.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  findNearestAgentsMd,
  createAgentsProximityInjector,
  isUnderRoots,
} from "../../.opencode/lib/bh-dev-runtime/agents-proximity.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");
const FIX = path.join(BH, "verification", `_prox-${Date.now()}`);

let failed = 0;
function assert(name, cond) {
  if (cond) console.log(`ok  ${name}`);
  else {
    console.error(`FAIL ${name}`);
    failed += 1;
  }
}

try {
  fs.mkdirSync(path.join(FIX, "sys"), { recursive: true });
  fs.writeFileSync(path.join(FIX, "sys", "AGENTS.md"), "# sys rules\n", "utf8");
  fs.writeFileSync(path.join(FIX, "sys", "a.js"), "//\n", "utf8");

  const found = findNearestAgentsMd(path.join(FIX, "sys", "a.js"), {
    stopAt: FIX,
    skipFiles: [path.join(BH, "AGENTS.md")],
  });
  assert("findNearestAgentsMd", found === path.join(FIX, "sys", "AGENTS.md"));

  assert(
    "isUnderRoots",
    isUnderRoots(found, [FIX]) === true,
  );

  const inj = createAgentsProximityInjector({
    blendHeartRoot: BH,
    enabled: true,
  });
  // force process under FIX by temporarily using file under FIX — injector
  // jail allows parent of blend-heart; FIX is under BH/verification so under parentRoot
  const r1 = inj.processFilePath("s1", path.join(FIX, "sys", "a.js"));
  assert("first inject", r1.injected === true && Boolean(r1.snippet));
  const r2 = inj.processFilePath("s1", path.join(FIX, "sys", "a.js"));
  assert("dedup same session", r2.injected === false);
  inj.clearSession("s1");
  const r3 = inj.processFilePath("s1", path.join(FIX, "sys", "a.js"));
  assert("after clear reinject", r3.injected === true);
  inj.dispose();

  const doc = spawnSync(
    process.execPath,
    ["plugin/tools/bh-doctor/index.mjs", "--json"],
    { cwd: BH, encoding: "utf8" },
  );
  const out = String(doc.stdout || "");
  const start = out.indexOf("{");
  const end = out.lastIndexOf("}");
  let payload = null;
  if (start >= 0 && end > start) {
    try {
      payload = JSON.parse(out.slice(start, end + 1));
    } catch {
      payload = null;
    }
  }
  assert("doctor --json parses", Boolean(payload && typeof payload.exit === "number"));
  assert(
    "doctor exit not crash",
    payload && [0, 1, 2].includes(payload.exit),
  );
  if (payload?.exit === 1) {
    console.error("doctor errors:", payload.errors);
  }
  assert(
    "doctor mentions HOST or plugin check",
    Array.isArray(payload?.oks) &&
      payload.oks.some(
        (m) =>
          String(m).includes("HOST_PLUGINS") ||
          String(m).includes("plugin") ||
          String(m).includes("resolveMount"),
      ),
  );
} finally {
  fs.rmSync(FIX, { recursive: true, force: true });
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
