#!/usr/bin/env node
/**
 * resolveBatchLoadResult smoke test
 * cd blend-heart && node verification/scripts/test-batch-load-result.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveBatchLoadResult,
  batchLoadResultOk,
} from "../../.opencode/lib/bh-batch-load-result-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
}

console.log("test-batch-load-result\n");

const guide = resolveBatchLoadResult(root, { mode: "guide" });
ok("guide ok", batchLoadResultOk(guide));
ok("guide no packId", guide.selection.packId == null || guide.selection.mountMode === "guide");
ok("guide default agent bh-welcome", guide.coreSlot?.agent === "bh-welcome");
ok("guide default label 开题引导", guide.coreSlot?.label === "开题引导");

const guidePrompt = resolveBatchLoadResult(root, { mode: "guide", agentId: "build" });
ok("guide prompt keeps agentId", guidePrompt.coreSlot?.agent === "build");
ok("guide prompt label 提示词任务", guidePrompt.coreSlot?.label === "提示词任务");
ok("guide prompt no packId", guidePrompt.selection.packId == null);

const pack = resolveBatchLoadResult(root, { packId: "bh-dev-assist", mode: "pack" });
ok("workflow pack ok", batchLoadResultOk(pack));
ok("pack id", pack.selection.packId === "bh-dev-assist");
ok("has skills", (pack.skills?.names?.length || 0) > 0);

const withSkills = resolveBatchLoadResult(root, {
  mode: "guide",
  skillPaths: fs.existsSync(path.join(root, "skills/hourly/code-wiki"))
    ? ["skills/hourly/code-wiki"]
    : [],
});
ok("skillPaths merge", batchLoadResultOk(withSkills));

const absSkillDir = path.join(root, "skills", "hourly", "code-wiki");
if (fs.existsSync(absSkillDir)) {
  const withAbs = resolveBatchLoadResult(root, {
    mode: "guide",
    skillPaths: [absSkillDir],
  });
  const hit = (withAbs.skills?.paths_abs || []).some(
    (p) => path.resolve(String(p)) === path.resolve(absSkillDir),
  );
  ok("absolute skillPaths mount", batchLoadResultOk(withAbs) && hit);
}

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
