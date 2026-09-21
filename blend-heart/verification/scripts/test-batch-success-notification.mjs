import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sendJobSuccessNotification, validateSuccessNotification } from "../../.opencode/lib/bh-batch-notification-lib.js";
import { formatJobsYaml, validateJob } from "../../.opencode/lib/bh-batch-jobs-lib.js";
import { parsePackYaml } from "../../.opencode/lib/bh-pack-mount-lib.js";
import { listMessages } from "../../.opencode/lib/bh-notification-pool-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-batch-notify-"));
try {
  fs.mkdirSync(path.join(root, "registry"));
  fs.copyFileSync(new URL("../../registry/work-types.yaml", import.meta.url), path.join(root, "registry/work-types.yaml"));
  const job = { id: "job-archive", name: "归档", kind: "script", type: "system-maintenance", scriptPath: "archive.mjs", schedule: "30 18 * * *", notification: { mode: "ingest", provider: "base" }, successNotification: { enabled: true, title: "{{jobName}}完成", content: "{{summary}}\n编号：{{runId}}" } };
  const result = { status: "success", outputText: JSON.stringify({ ok: true, summary: "实际归档 3 条" }) };
  const roundTrip = parsePackYaml(formatJobsYaml({ jobs: [job] })).jobs[0];
  assert.deepEqual(roundTrip.successNotification, job.successNotification);
  assert.deepEqual(roundTrip.notification, job.notification);
  assert.equal(validateJob(roundTrip).ok, true);
  const sent = sendJobSuccessNotification(root, roundTrip, "run-1", result);
  assert.equal(sent.created, true);
  assert.equal(sent.message.title, job.successNotification.title);
  assert.equal(sent.message.content, job.successNotification.content); // 文本原样发送，即使含大括号也不替换。
  assert.equal(sent.message.metadata.runId, "run-1");
  assert.equal(sent.message.readAt, null);
  assert.equal(sendJobSuccessNotification(root, job, "run-1", result).deduped, true);
  assert.equal(sendJobSuccessNotification(root, job, "run-2", result).created, true);
  for (const status of ["error", "cancelled", "needs_user"]) assert.equal(sendJobSuccessNotification(root, job, "run-bad", { status }).skipped, true);
  assert.equal(sendJobSuccessNotification(root, job, "run-bad", { status: "success", outputText: '{"ok":false}' }).skipped, true);
  assert.equal(sendJobSuccessNotification(root, { ...job, successNotification: { ...job.successNotification, enabled: false } }, "run-off", result).skipped, true);
  assert.equal(sendJobSuccessNotification(root, { ...job, successNotification: undefined }, "run-old", result).skipped, true);
  let expected = 2;
  for (const kind of ["script", "prompt", "workflow"]) {
    for (const type of ["system-maintenance", "engineering", "other", undefined]) {
      const candidate = { ...job, kind, type };
      const runId = `run-${kind}-${type}`;
      const notification = sendJobSuccessNotification(root, candidate, runId, result);
      assert.equal(notification.created, true, `${kind}/${type}`);
      assert.equal(notification.message.type, type || "other");
      assert.equal(notification.message.content, job.successNotification.content);
      assert.equal(sendJobSuccessNotification(root, candidate, runId, result).deduped, true);
      for (const status of ["error", "cancelled", "needs_user"]) {
        assert.equal(sendJobSuccessNotification(root, candidate, runId + status, { status }).skipped, true);
      }
      for (const successNotification of [undefined, { ...job.successNotification, enabled: false }]) {
        assert.equal(sendJobSuccessNotification(root, { ...candidate, successNotification }, runId + "off", result).skipped, true);
      }
      expected++;
    }
  }
  assert.equal(listMessages(root).messages.filter(m => m.source.kind === "batch").length, expected);
  assert.equal(sendJobSuccessNotification(root, job, "", result).ok, false);
  const defaults = sendJobSuccessNotification(root, { ...job, successNotification: { enabled: true, title: " ", content: "" } }, "run-default", { status: "success", outputText: "ordinary stdout" });
  assert.equal(defaults.ok, false);
  assert.equal(validateSuccessNotification({ enabled: false, title: "", content: "" }), null);
  assert.ok(validateSuccessNotification({ enabled: "false" }));
  assert.ok(validateSuccessNotification({ enabled: true, content: "{{missing}}" }));
  assert.equal(validateSuccessNotification({ enabled: true, title: "题".repeat(20), content: "文".repeat(100) }), null);
  assert.ok(validateSuccessNotification({ enabled: true, title: "题".repeat(21), content: "内容" }));
  assert.ok(validateSuccessNotification({ enabled: true, title: "标题", content: "文".repeat(101) }));
  assert.equal(validateJob({ ...job, successNotification: { enabled: "true" } }).ok, false);
  console.log("PASS batch success notification: 3 kinds x 4 types, YAML roundtrip, independent provider config, literal/multiline text, dedupe, disabled/failure/legacy suppression, required fields");
} finally {
  if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("bh-batch-notify-")) throw new Error("Unsafe fixture path");
  fs.rmSync(root, { recursive: true, force: true });
}
