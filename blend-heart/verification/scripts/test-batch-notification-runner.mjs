import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { executeRun } from "../../tools/bh-batch-runner/index.mjs";
import { createRunRecord, readRun } from "../../.opencode/lib/bh-batch-runs-lib.js";
import { listMessages } from "../../.opencode/lib/bh-notification-pool-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-notify-runner-"));
const previousStub = process.env.BH_BATCH_STUB;
process.env.BH_BATCH_STUB = "1"; // Script subprocesses are real; model responses use the runner's explicit stub.
try {
  fs.mkdirSync(path.join(root, "registry"));
  fs.writeFileSync(path.join(root, "registry/packs.yaml"), "packs: {}\n");
  fs.copyFileSync(new URL("../../registry/work-types.yaml", import.meta.url), path.join(root, "registry/work-types.yaml"));
  fs.writeFileSync(path.join(root, "success.mjs"), 'console.log("script completed")');
  fs.writeFileSync(path.join(root, "failure.mjs"), 'process.exitCode = 1');
  const lr = { errors: [], skills: { names: [] }, coreSlot: { agent: "build" } };
  for (const kind of ["script", "prompt", "workflow"]) {
    for (const mode of ["on", "off", "legacy", "failure", "invalid-notification"]) {
      const job = {
        id: `job-${kind}-${mode}`, kind, type: "engineering", prompt: "notification fixture",
        scriptPath: mode === "failure" ? "failure.mjs" : "success.mjs", delivery: { type: "none" },
        successNotification: mode === "legacy" ? undefined : {
          enabled: mode !== "off", title: mode === "invalid-notification" ? "" : "任务执行完成", content: "固定内容\n第二行",
        },
      };
      const run = createRunRecord(root, { jobId: job.id, status: "running", kind, type: job.type });
      const result = await executeRun(root, run.id, job, mode === "failure" ? { errors: ["fixture load failure"] } : lr);
      assert.equal(result.status, mode === "failure" ? "error" : "success", `${kind}/${mode}`);
      const stored = readRun(root, run.id);
      const messages = listMessages(root).messages.filter(m => m.metadata?.runId === run.id);
      assert.equal(messages.length, mode === "on" ? 1 : 0, `${kind}/${mode}`);
      if (mode === "on") {
        assert.equal(messages[0].content, job.successNotification.content);
        assert.equal(stored.notificationId, messages[0].id);
      }
      if (mode === "invalid-notification") assert.ok(stored.notificationError);
      if (kind === "script") assert.equal(stored.sessionId, null);
    }
  }
  console.log("PASS runner integration: 15 runs; real scripts, stub prompt/workflow, on/off/legacy/failure, notification errors preserve task success, persisted receipts");
} finally {
  if (previousStub === undefined) delete process.env.BH_BATCH_STUB;
  else process.env.BH_BATCH_STUB = previousStub;
  if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("bh-notify-runner-")) throw new Error("Unsafe fixture path");
  fs.rmSync(root, { recursive: true, force: true });
}
