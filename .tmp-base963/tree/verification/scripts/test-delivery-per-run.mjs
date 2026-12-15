#!/usr/bin/env node
/**
 * 投递按 run 存档：详情页不得把 job latest（上一场）当成本场。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  writeFileDelivery,
  readRunDeliveryContent,
} from "../../.opencode/lib/bh-batch-delivery-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-del-"));
let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
}

const job = {
  id: "job-x",
  delivery: { type: "file", file: { path: "control/batch/deliveries/job-x/latest.txt" } },
};

const r1 = writeFileDelivery(root, job, {
  runId: "run-old",
  status: "success",
  outputText: "OLD_OUT",
  finishedAt: "2026-08-17T09:00:00.000Z",
});
const r2 = writeFileDelivery(root, job, {
  runId: "run-new",
  status: "success",
  outputText: "NEW_OUT",
  finishedAt: "2026-08-17T10:00:00.000Z",
});

console.log("test-delivery-per-run\n");
ok("old run file", String(r1.path).endsWith("run-old.txt") && fs.existsSync(path.join(root, r1.path)));
ok("new run file", String(r2.path).endsWith("run-new.txt"));
ok(
  "latest is newest",
  fs.readFileSync(path.join(root, "control/batch/deliveries/job-x/latest.txt"), "utf8").includes("NEW_OUT"),
);
ok(
  "running run sees empty",
  readRunDeliveryContent(root, job, { id: "run-running", status: "running" }) == null,
);
ok(
  "old run keeps OLD",
  String(readRunDeliveryContent(root, job, { id: "run-old", deliveryPath: r1.path })).includes("OLD_OUT"),
);
ok(
  "new run sees NEW",
  String(readRunDeliveryContent(root, job, { id: "run-new", deliveryPath: r2.path })).includes("NEW_OUT"),
);
ok(
  "old run without deliveryPath still OLD",
  String(readRunDeliveryContent(root, job, { id: "run-old" })).includes("OLD_OUT"),
);

fs.rmSync(root, { recursive: true, force: true });
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
