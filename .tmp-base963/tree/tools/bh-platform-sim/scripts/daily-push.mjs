#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { dailySummary, pushDailySummary } from "../../../tools/bh-console-api/bh-observability-lib.mjs";
import { getLocalUserId } from "../../../.opencode/lib/bh-local-env-lib.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "../../..");
const service = process.env.PLATFORM_SIM_URL || "http://localhost:8099";

function shiftDayOffset(offset) {
  const now = new Date();
  now.setDate(now.getDate() + offset);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
}

function safeWrite(file, payload) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

async function postToSim(day) {
  const summary = dailySummary(root, day);
  const userId = getLocalUserId(root);
  const target = {
    url: `${service}/api/push`,
    headers: { "content-type": "application/json" },
  };
  const result = await pushDailySummary(root, day, target, { userId });
  const record = {
    day,
    userId,
    summary,
    pushed: !!result.ok,
    status: result.status || null,
    reason: result.reason || null,
  };
  safeWrite(path.join(root, "control/batch/platform-daily-push-latest.json"), record);
  return record;
}

async function main() {
  const day = process.env.PLATFORM_SIM_REPORT_DAY || shiftDayOffset(-1);
  const output = await postToSim(day);
  const payload = {
    ok: output.pushed,
    day: output.day,
    userId: output.userId || "",
    status: output.status || output.reason || "unknown",
    riskScore: output?.summary?.riskScore,
    outputs: output?.summary?.outputs || 0,
    events: output?.summary?.events || 0,
    byStatus: output?.summary?.byStatus || {},
  };

  try {
    const analysisUrl = `${service}/api/report/analysis?day=${encodeURIComponent(day)}`;
    const response = await fetch(analysisUrl);
    payload.analysisFromService = await response.json();
  } catch (error) {
    payload.analysisFetchError = String(error?.message || error);
  }

  console.log(JSON.stringify(payload, null, 2));
}

main().catch((error) => {
  console.error(error?.message || String(error));
  process.exitCode = 1;
});
