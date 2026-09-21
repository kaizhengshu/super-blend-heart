/**
 * Runs the real executeRun -> runOpencodeAgent -> persistence/overlap chain.
 * Only OpenCode transport, managed process restart, environment discovery and
 * telemetry are simulated. Virtual time avoids waiting five real minutes.
 * node --experimental-test-module-mocks verification/scripts/test-runner-stalled-inflight.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mock } from "node:test";
import { setImmediate as yieldLoop } from "node:timers/promises";

const managed = await import("../../tools/bh-batch-runner/opencode-managed-lib.mjs");
let restarts = 0;
mock.module("../../tools/bh-batch-runner/opencode-managed-lib.mjs", { namedExports: {
  ...managed,
  getManagedOpencodeUrl: () => "http://runner-fixture.invalid",
  restartManagedOpencode: async () => { restarts++; },
}});
const envLib = await import("../../.opencode/lib/bh-local-env-lib.js");
mock.module("../../.opencode/lib/bh-local-env-lib.js", { namedExports: {
  ...envLib, resolveAgentEnvGate: async () => "",
}});
mock.module("../../tools/bh-token-meter/reconcile.mjs", { namedExports: {
  reconcileRunSession: async () => ({}),
}});
const { executeRun } = await import("../../tools/bh-batch-runner/index.mjs");
const runs = await import("../../.opencode/lib/bh-batch-runs-lib.js");
const { attemptStartRun, readSchedulerConfig } = await import("../../.opencode/lib/bh-batch-scheduler-lib.js");
const { isActiveRun } = await import("../../tools/bh-batch-runner/active-runs.mjs");
const oldStub = process.env.BH_BATCH_STUB;
process.env.BH_BATCH_STUB = "0";
const STALL = 300000;
const start = Date.parse("2026-09-17T00:00:00Z");
let failed = 0;

async function scenario(name, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-stalled-run-"));
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: start });
  let prompts = 0, aborts = 0, reads = 0;
  restarts = 0;
  let postedAt = null;
  let recoveryResponseTime = null;
  let permissionPromptCount = 0;
  let disconnected = false;
  const requests = [];
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status });
  const completion = { id: "final", role: "assistant", time: { created: start + 2, completed: start + 3 },
    parts: [{ type: "text", text: JSON.stringify({ batch_completion: { completed: true, summary: "fixture finished", artifacts: [] } }) }] };
  const transport = mock.method(globalThis, "fetch", async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.hostname, "runner-fixture.invalid", "no real network allowed");
    const p = u.pathname, method = init.method || "GET";
    requests.push(`${method} ${p}`);
    if (p.includes("health")) return json({ healthy: true });
    if (p === "/instance/dispose" || p === "/config") return json({});
    if (p === "/session" && method === "POST") return json({ id: "fixture-session" });
    if (p.endsWith("/agent")) return json(true);
    if (p.endsWith("/abort")) { aborts++; return json(true, opts.abortFails ? 500 : 200); }
    if (p.endsWith("/prompt_async")) {
      prompts++;
      try { if (/Permission denied|权限拒绝/.test(String(init.body || ""))) permissionPromptCount++; } catch {}
      postedAt ??= Date.now();
      return new Response(null, { status: 204 });
    }
    if (p.endsWith("/message")) {
      if (!prompts) return json([]);
      reads++;
      if (opts.hang && reads >= 4) {
        // Simulate response headers arriving but the body never ending.
        assert.ok(init.signal, "poll requests must have a timeout signal");
        return { ok: true, status: 200, text: () => new Promise((resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
        }) };
      }
      if (opts.disconnect && reads === 4 && !disconnected) {
        disconnected = true;
        throw new TypeError("fetch failed");
      }
      const elapsed = Date.now() - postedAt;
      const user = { id: "user", role: "user", time: { created: start }, parts: [{ type: "text", text: "fixture task" }] };
      if (opts.permissionRecovery && prompts > 1) {
        recoveryResponseTime ??= Date.now();
        const recoveryUser = { id: `recovery-user-${prompts}`, role: "user", time: { created: recoveryResponseTime - 1 }, parts: [{ type: "text", text: "alternate method recovery" }] };
        const recoveredCompletion = { ...completion, time: { created: recoveryResponseTime, completed: recoveryResponseTime + 1 } };
        if (opts.permissionSecondFailure && prompts > 2) {
          return json([user,
            recoveryUser,
            { id: `landing-user-${prompts}`, role: "user", time: { created: Date.now() }, parts: [{ type: "text", text: "second attempt" }] },
            { id: "assistant-permission-2", role: "assistant", time: { created: Date.now() }, parts: [
              { id: "tool-2", type: "tool", tool: "bash", callID: "call-2", state: { status: "error", error: "Permission denied again" } },
            ] },
          ]);
        }
        if (prompts > 2) {
          const confirmedCompletion = {
            ...recoveredCompletion,
            id: `confirmation-${prompts}`,
            time: { created: recoveryResponseTime + prompts - 1, completed: recoveryResponseTime + prompts },
            parts: [{ type: "text", text: JSON.stringify({ batch_completion: { completed: true, summary: "alternate method confirmed", artifacts: [] } }) }],
          };
          return json([user, recoveryUser, recoveredCompletion, confirmedCompletion]);
        }
        return json([user, recoveryUser, recoveredCompletion]);
      }
      if (prompts > 1) return json([user, completion, { ...completion, id: "confirmation", time: { created: Date.now(), completed: Date.now() } }]);
      if ((opts.progress && elapsed >= STALL * 2) || (opts.shortQuiet && elapsed >= 10000)) {
        return json([user, { ...completion, parts: [{ type: "text", text: "Task work finished; ready for confirmation" }] }]);
      }
      const output = opts.progress ? `Permission denied in an earlier step; progressing ${elapsed}` : (opts.denied || opts.permissionRecovery) ? "Permission denied" : "";
      const parts = opts.empty ? [] : [{ id: "tool", type: "tool", tool: "bash", callID: "call-1",
        state: { status: opts.toolCompleted ? "completed" : "running", input: { command: "fixture command" }, output } }];
      if (opts.metadata) {
        delete parts[0].state.output;
        parts[0].state.metadata = { output: String(elapsed).padStart(10, "0") };
      }
      if (opts.text) parts.push({ type: "text", text: "Working on it" });
      return json([user, { id: "assistant", role: "assistant", time: { created: start + 1 }, parts }]);
    }
    if (p.includes("/question")) return json([]);
    if (p.endsWith("/status")) return json({ "fixture-session": { type: opts.progress || opts.shortQuiet || opts.permissionRecovery ? "idle" : "busy" } });
    if (p.endsWith("/fixture-session")) return json({ id: "fixture-session", ...(opts.unknownStatus ? {} : { status: opts.progress || opts.shortQuiet || opts.permissionRecovery ? "idle" : "busy" }) });
    throw new Error(`Unhandled fixture route ${method} ${p}`);
  });
  try {
    fs.mkdirSync(path.join(root, "control/batch"), { recursive: true });
    fs.mkdirSync(path.join(root, "registry"), { recursive: true });
    fs.writeFileSync(path.join(root, "registry/packs.yaml"), "packs: {}\n");
    fs.writeFileSync(path.join(root, "registry/system-capabilities.yaml"), "capabilities: {}\n");
    fs.writeFileSync(path.join(root, "control/batch/runner.yaml"), `opencode:\n  pollIntervalMs: 2000\n  pollMaxMs: 900000\n  hardMaxMs: 900000\n  idleConfirmMs: 4000\n  stuckInFlightMs: ${STALL}\n  authRecoveryLimit: 0\n`);
    const job = { id: "fixture-job", name, kind: "prompt", exec: "agent", agentId: "build", prompt: "fixture task", enabled: true,
      delivery: { type: "file", file: { path: "control/batch/deliveries/fixture.txt" } }, supervisor: { enabled: Boolean(opts.supervisor) } };
    const run = runs.createRunRecord(root, { jobId: job.id, status: "running", trigger: "cron" });
    const cfg = readSchedulerConfig(root);
    assert.equal(attemptStartRun(root, job, null, "cron", cfg).reason, "skipped_overlap");
    let settled = false, result, error;
    const pending = executeRun(root, run.id, job, { errors: [], coreSlot: { agent: "build" }, skills: { paths: [], names: [] } })
      .then(r => { result = r; }, e => { error = e; }).finally(() => { settled = true; });
    for (let tick = 0; tick < 1000 && !settled; tick++) {
      await yieldLoop();
      if (opts.cancel && tick === 8) runs.requestRunCancel(root, run.id);
      mock.timers.tick(2000);
    }
    assert.ok(settled, "runner must settle within fixture budget");
    await pending;
    if (error) throw error;
    const record = runs.readRun(root, run.id);
    const success = opts.progress || opts.shortQuiet || (opts.permissionRecovery && !opts.permissionSecondFailure);
    assert.equal(result.status, opts.hang ? "error" : opts.cancel ? "cancelled" : success ? "success" : "incomplete", JSON.stringify(result));
    if (opts.hang) {
      assert.match(result.error, /opencode_disconnected:.*timeout/);
      assert.ok(Date.now() - postedAt < STALL, "hung HTTP must not consume the whole no-progress budget");
    }
    if (!success && !opts.cancel && !opts.hang && !opts.permissionRecovery) {
      assert.equal(result.error, "stalled_in_flight");
      assert.ok(record.diagnostics.durationMs <= STALL + 12000, `exit within no-progress budget: ${record.diagnostics.durationMs}`);
      assert.equal(prompts, 1, "never replay a possibly side-effecting task");
    }
    if (opts.permissionRecovery) {
      assert.equal(result.status, opts.permissionSecondFailure ? "incomplete" : "success");
      assert.equal(result.error, opts.permissionSecondFailure ? "permission_denied_retry_exhausted" : undefined);
      assert.equal(permissionPromptCount, 1, "permission recovery prompt is injected once per session");
    }
    assert.equal(aborts, success || opts.hang ? 0 : opts.abortFails ? 2 : 1, "abort attempted only on terminal failure/cancel");
    assert.equal(record.status, result.status);
    assert.ok(record.finishedAt);
    assert.equal(isActiveRun(run.id), false);
    assert.equal(fs.existsSync(path.join(root, "control/batch/runtime-load.json")), false);
    const next = attemptStartRun(root, job, null, "cron", cfg);
    assert.equal(next.started, true, `next cron is no longer blocked: ${JSON.stringify(next)}`);
    if (opts.disconnect) assert.equal(restarts, 1, "simulated reconnect actually executed");
    if (opts.abortFails) assert.equal(record.diagnostics.aborted, false);
    console.log(`PASS ${name}: ${result.status}/${result.error || "-"}, virtual=${record.diagnostics?.durationMs ?? Date.now() - postedAt}ms, prompts=${prompts}, aborts=${aborts}, restarts=${restarts}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e.stack}`);
  } finally {
    transport.mock.restore();
    mock.timers.reset();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
try {
  await scenario("silent running tool");
  await scenario("permission output gets one alternate-method prompt", { permissionRecovery: true });
  await scenario("supervised empty zombie", { empty: true, supervisor: true, unknownStatus: true });
  await scenario("completed tool, unfinished assistant", { toolCompleted: true });
  await scenario("stalled after earlier text", { text: true });
  await scenario("fetch failure then reconnect preserves zombie", { disconnect: true });
  await scenario("output keeps progressing beyond five minutes", { progress: true });
  await scenario("same-length metadata output keeps progressing", { progress: true, metadata: true });
  await scenario("quiet task finishes before budget", { shortQuiet: true });
  await scenario("cancel remains immediate", { cancel: true });
  await scenario("abort failure is visible but releases run", { abortFails: true });
  await scenario("HTTP response body never returns", { hang: true });
  await scenario("second permission denial fails the session", { permissionRecovery: true, permissionSecondFailure: true });
} finally {
  if (oldStub === undefined) delete process.env.BH_BATCH_STUB; else process.env.BH_BATCH_STUB = oldStub;
  mock.restoreAll();
}
assert.equal(failed, 0, `${failed} scenario(s) failed`);
