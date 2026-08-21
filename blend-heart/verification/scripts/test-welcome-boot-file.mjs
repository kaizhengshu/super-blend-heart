#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPhase1BootPayload,
  buildSpokenBootInstruction,
  buildRouteQuestionSpec,
  extractSpokenExactFromBootMd,
  resolveWelcomeBootPath,
  listOpenRouteChoices,
  DEFAULT_PHASE1_SPOKEN,
} from "../../.opencode/lib/bh-route-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

const payload = buildPhase1BootPayload(ROOT);
const boot = buildSpokenBootInstruction(ROOT);
const spec = buildRouteQuestionSpec(ROOT);
const resolved = resolveWelcomeBootPath(ROOT);

assert(
  resolved && resolved.replace(/\\/g, "/").endsWith("registry/welcome-boot.md"),
  "resolve default welcome-boot.md",
);
assert(payload.bootPath === resolved, "payload.bootPath matches resolve");
assert(
  (payload.spokenExact.includes("——融核") ||
    payload.spokenExact.includes("基座待命")) &&
    (payload.spokenExact.includes("续跑") ||
      payload.spokenExact.includes("开发方式")) &&
    (payload.spokenExact.includes("融核智能助手") ||
      payload.spokenExact.includes("融核向导")),
  "spokenExact intro + wizard lead-in",
);
assert(
  payload.spokenExact.includes("融核智能助手") ||
    payload.spokenExact.includes("接下来请选择"),
  "spokenExact guide + 选择",
);
assert(
  !payload.spokenExact.includes("正式开题") &&
    !payload.spokenExact.includes("弹窗"),
  "spokenExact avoids 开题/弹窗 wording",
);
const spokenLines = payload.spokenExact.split("\n").filter(Boolean);
assert(spokenLines.length >= 5 && spokenLines.length <= 12, "spokenExact concise 5–12 lines");
assert(
  payload.spokenExact.includes("\n\n") || payload.spokenExact.includes("接下来请选择"),
  "spokenExact keeps structure",
);
assert(payload.userPrompt === boot, "buildSpokenBootInstruction ≡ userPrompt");
assert(
  boot.includes("基座导引"),
  "userPrompt: guide wait, not auto-question",
);
assert(
  !boot.includes("立刻调用一次 question") && !boot.includes("只调工具"),
  "userPrompt must not force question on cold start",
);
assert(!boot.includes(payload.spokenExact), "spoken not duplicated inside userPrompt");
assert(!boot.includes("<!-- BH_OPTIONS -->"), "placeholder consumed");
assert(boot.trim() !== "你好", "boot not bare greeting");
assert(
  payload.questionSpec.options?.length ===
    1 + listOpenRouteChoices(ROOT).length,
  "questionSpec = continue + enabled packs",
);
assert(
  spec.options.every((o) => !String(o.description || "").trim()),
  "pack question options hide route_id description",
);

const md = fs.readFileSync(resolved, "utf8");
const extracted = extractSpokenExactFromBootMd(md);
assert(
  extracted.includes("融核") && extracted === payload.spokenExact,
  "extractSpokenExactFromBootMd matches payload",
);

assert(DEFAULT_PHASE1_SPOKEN.includes("基座待命"), "default spoken has 基座待命");
assert(
  DEFAULT_PHASE1_SPOKEN.includes("融核智能助手") &&
    DEFAULT_PHASE1_SPOKEN.includes("接下来请选择"),
  "default spoken mentions assistant + 选择",
);

if (failed) process.exit(1);
console.log("test-welcome-boot-file: OK");
