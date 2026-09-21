import assert from "node:assert/strict";
import { nextRuns } from "../../.opencode/lib/bh-cron-lib.js";

const base = process.env.CONSOLE_URL || "http://127.0.0.1:8787";
async function get(url) {
  const r = await fetch(`${base}/api/v1${url}`, { signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, 200, url);
  return r.json();
}
const [health, jobs, templates, ordinary, maintenance, all] = await Promise.all([
  get("/health"), get("/batch/jobs?includeBase=true"), get("/batch/templates"),
  get("/batch/runs?view=ordinary"), get("/batch/runs?view=maintenance"), get("/batch/runs"),
]);
assert.equal(health.ok, true);
const expected = new Map([["bh-archive-runs", "0 */3 * * *"], ["bh-usage-daily-push", "0 */3 * * *"], ["bh-pull-base-notifications", "0 */2 * * *"]]);
assert.deepEqual(nextRuns("0 */3 * * *", 3, new Date("2026-09-20T00:01:00+08:00")).map(d => d.toISOString()), ["2026-09-19T19:00:00.000Z", "2026-09-19T22:00:00.000Z", "2026-09-20T01:00:00.000Z"]);
for (const [id, schedule] of expected) {
  const job = jobs.jobs.find(j => j.sourceTemplateId === id);
  assert.ok(job, id);
  assert.equal(job.schedule, schedule);
  assert.equal(job.enabled, true);
  const template = templates.platform.find(t => t.id === id);
  assert.ok(template, `template ${id}`);
  assert.equal(template.schedule, schedule);
}
const jobMap = new Map(jobs.jobs.map(j => [j.id, j]));
const isMaintenance = r => (jobMap.get(r.jobId)?.type || r.type) === "system-maintenance";
assert.equal(ordinary.filters.view, "ordinary");
assert.equal(maintenance.filters.view, "maintenance");
assert.ok(ordinary.runs.every(r => !isMaintenance(r)));
assert.ok(maintenance.runs.every(isMaintenance));
assert.equal(ordinary.total + maintenance.total, all.total);
assert.equal(ordinary.runs.length, Math.min(100, ordinary.total));
assert.equal(maintenance.runs.length, Math.min(100, maintenance.total));
console.log(JSON.stringify({ result: "PASS", jobs: expected.size, ordinary: ordinary.total, maintenance: maintenance.total, health: health.ok, stub: health.batch?.stub, opencode: health.opencode?.status }));
