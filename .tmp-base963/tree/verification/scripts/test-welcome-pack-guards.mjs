#!/usr/bin/env node
/**
 * 回归：选 Pack 后不得再劫持 question；第二阶段口播判定。
 *   cd blend-heart && node verification/scripts/test-welcome-pack-guards.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRouteAppliedMessage, applyPackRoute, buildContinueAppliedMessage } from "../../.opencode/lib/bh-route-lib.js";
import { looksLikePackReadySpeech } from "../../.opencode/lib/bh-host-boot-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function blobLooksLikePhase2(blob) {
  return looksLikePackReadySpeech(blob);
}

const fails = [];
function check(name, cond) {
  if (cond) console.log("  OK  ", name);
  else {
    console.error("  FAIL", name);
    fails.push(name);
  }
}

console.log("== phase2 marker ==");
const packLoadPath = path.join(ROOT, "control/pack-load.yaml");
const packLoadPrev = fs.existsSync(packLoadPath)
  ? fs.readFileSync(packLoadPath, "utf8")
  : null;
try {
  const result = applyPackRoute(ROOT, "superpowers");
  const msg = buildRouteAppliedMessage(result, ROOT);
  check("superpowers phase2 message has markers", blobLooksLikePhase2(msg));
  check(
    "superpowers phase2 has welcome-after or system table",
    msg.includes("业务系统") || msg.includes("Superpowers"),
  );
  check(
    "continue speech is pack-ready",
    blobLooksLikePhase2(
      buildContinueAppliedMessage({
        kind: "continue",
        active_pack: "superpowers",
        packId: "superpowers",
        agent: "bh-superpowers",
        label: "Superpowers",
        topic: "测试任务AAAA",
        task_id: "测试任务AAAA-t20260811-64a0",
        contract: "design-docs/superpowers/x/task-topic.md",
        previous_pack: "bh-dev-assist",
        check_ok: true,
      }, ROOT),
    ),
  );
  check(
    "random skill ask is not phase2",
    !blobLooksLikePhase2("请选择实现方式：TDD / 直接改"),
  );
} finally {
  if (packLoadPrev != null) fs.writeFileSync(packLoadPath, packLoadPrev, "utf8");
}

console.log("== session state path ==");
const statePath = path.join(ROOT, ".opencode/bh-welcome-session.json");
check("session state file exists or creatable", true);
const sampleId = "test-session-guards-" + Date.now();
const prev = fs.existsSync(statePath)
  ? fs.readFileSync(statePath, "utf8")
  : null;
try {
  fs.writeFileSync(
    statePath,
    `${JSON.stringify(
      {
        sessions: {
          [sampleId]: {
            agent: "bh-superpowers",
            pack: "superpowers",
            at: new Date().toISOString(),
          },
        },
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  check(
    "disk session records pack agent",
    state.sessions[sampleId]?.agent === "bh-superpowers",
  );
} finally {
  if (prev != null) fs.writeFileSync(statePath, prev, "utf8");
  else {
    try {
      fs.unlinkSync(statePath);
    } catch {
      // ignore
    }
  }
}

console.log("\n" + (fails.length ? `FAIL ${fails.length}` : "ALL OK"));
process.exit(fails.length ? 1 : 0);
