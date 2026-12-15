#!/usr/bin/env node
/**
 * bh-topic-gate — bh-dev-assist 产物 / 开工门禁（冷路径 CLI · 只读）
 *
 * 在会话外自检：契约 + 题目录产物 +（可选）stage 是否可批准/开工。
 * **不改** `agent_status.json` / stage；通过后仍由人批准或 `/bh-dev-assist-start-work`。
 *
 * 逻辑真源：
 *   - `.opencode/lib/bh-topic-contract-lib.js` → `checkTopic`
 *   - `.opencode/lib/bh-dev-runtime/topic-stage-manager.js` → 产物断言 / stage
 *
 * Usage:
 *   node tools/topic/bh-topic-gate.mjs --topic merchant-crud
 *   node tools/topic/bh-topic-gate.mjs --topic merchant-crud --stage approve
 *   node tools/topic/bh-topic-gate.mjs --topic merchant-crud --stage start --json
 *
 * --stage:
 *   artifacts  默认：澄清确认 + 总/分规格 + 分计划 + plan 待办（不查是否已批准）
 *   approve    同上（批准前自检；不要求 stage=approved）
 *   start      同上 + stage ∈ approved|execute|verify|deliver（对照 /bh-dev-assist-start-work）
 *
 * 退出码：0 通过 · 1 参数错 · 2 门禁未过
 *
 * 错误码：G01 无题目录 · G10 产物语义 · G11 缺文件 · G12 plan 待办 · G20 stage 不可开工
 *         （契约错误码来自 checkTopic，原样并入）
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTopicStageManager } from "../../.opencode/lib/bh-dev-runtime/topic-stage-manager.js";
import { checkTopic } from "../../.opencode/lib/bh-topic-contract-lib.js";

/** blend-heart 仓根 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function arg(name, def = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  return process.argv[i + 1] ?? def;
}

function flag(name) {
  return process.argv.includes(`--${name}`);
}

const topic = arg("topic");
const pack_id = arg("pack", "bh-dev-assist");
const stageMode = String(arg("stage", "artifacts") || "artifacts").toLowerCase();
const wantJson = flag("json");

if (!topic) {
  console.error(
    "用法: node tools/topic/bh-topic-gate.mjs --topic <名> [--pack bh-dev-assist] [--stage artifacts|approve|start] [--json]",
  );
  process.exit(1);
}

if (!["artifacts", "approve", "start"].includes(stageMode)) {
  console.error(`未知 --stage=${stageMode}（仅 artifacts|approve|start）`);
  process.exit(1);
}

// ① 契约 ② stage 管理器 ③ 题目录
const contract = checkTopic(root, { topic, pack_id });
const mgr = createTopicStageManager(root);
const resolved = mgr.resolveTopic(topic);

/** @type {{ code: string, message: string }[]} */
const errors = [];
/** @type {string[]} */
const hints = [];

if (!contract.ok) {
  for (const e of contract.errors) {
    errors.push({ code: e.code || "T", message: e.message });
  }
}

if (!resolved) {
  errors.push({
    code: "G01",
    message: `无法解析题目录：${pack_id}/${topic}`,
  });
} else {
  const status = mgr.readStatus(resolved.dir);
  const artifacts = mgr.assertTopicArtifacts(resolved.dir, status);
  const hasTodos = mgr.planHasTodos(resolved.dir);
  const stage = String(status?.stage || "");

  if (!artifacts.ok) {
    for (const e of artifacts.errors) {
      errors.push({ code: "G10", message: e });
    }
    for (const m of artifacts.missing) {
      errors.push({ code: "G11", message: `缺少 ${m}` });
    }
  }
  if (!hasTodos) {
    errors.push({
      code: "G12",
      message: "plan.md 缺少「## 待办」或可勾选条目（- [ ] / - [x]）",
    });
  }

  if (stageMode === "approve") {
    hints.push(
      artifacts.ok && hasTodos
        ? "产物齐：人批准后把 agent_status.stage 写成 approved，再 /bh-dev-assist-start-work"
        : "先补齐产物与人确认，再请人批准",
    );
  }

  if (stageMode === "start") {
    const okStage = ["approved", "execute", "verify", "deliver"].includes(stage);
    if (!okStage) {
      errors.push({
        code: "G20",
        message: `stage=${stage || "(空)"}，开工须先到 approved（人批准）`,
      });
    }
    hints.push(
      errors.length === 0
        ? "可打 /bh-dev-assist-start-work 或调 bh_runtime_start_work"
        : "补齐后重跑本命令 --stage start",
    );
  }

  if (stageMode === "artifacts" && errors.length === 0) {
    hints.push("产物门禁通过（未检查 stage 是否已批准）");
  }

  const payload = {
    ok: errors.length === 0,
    topic,
    pack_id,
    dir: resolved.dir,
    stageMode,
    stage: stage || null,
    systems: artifacts.systems || [],
    planHasTodos: hasTodos,
    artifactsOk: artifacts.ok,
    errors,
    hints,
  };

  if (wantJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else if (payload.ok) {
    console.log(`OK  ${pack_id}/${topic}  [--stage ${stageMode}]  stage=${stage || "?"}`);
    if (payload.systems.length) {
      console.log(`  systems: ${payload.systems.join(", ")}`);
    }
    for (const h of hints) console.log(`  → ${h}`);
  } else {
    console.log(`FAIL ${pack_id}/${topic}  [--stage ${stageMode}]  stage=${stage || "?"}`);
    for (const e of errors) console.log(`  [${e.code}] ${e.message}`);
    for (const h of hints) console.log(`  → ${h}`);
  }

  process.exit(payload.ok ? 0 : 2);
}

// 无题目录（resolved == null）
if (wantJson) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        topic,
        pack_id,
        stageMode,
        errors,
        hints,
      },
      null,
      2,
    ),
  );
} else {
  console.log(`FAIL ${pack_id}/${topic}`);
  for (const e of errors) console.log(`  [${e.code}] ${e.message}`);
}
process.exit(2);
