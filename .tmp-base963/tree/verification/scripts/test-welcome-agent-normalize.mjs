#!/usr/bin/env node
/**
 * Zen UI 上报 Bh-Welcome 时，开题钩子仍须认作 guide。
 * （逻辑与 bh-session-welcome.js 内 normalize 保持一致）
 */
function normalizeAgentId(agent) {
  return String(agent || "").trim().toLowerCase();
}
function isGuideAgent(agent) {
  return normalizeAgentId(agent) === "bh-welcome";
}

let failed = 0;
function assert(c, m) {
  if (!c) {
    console.error("FAIL", m);
    failed++;
  } else console.log("OK  ", m);
}

assert(isGuideAgent("bh-welcome"), "lowercase id");
assert(isGuideAgent("Bh-Welcome"), "Zen display casing");
assert(isGuideAgent("BH-WELCOME"), "upper");
assert(!isGuideAgent("bh-chat"), "other agent");
assert(!isGuideAgent(""), "empty");

if (failed) process.exit(1);
console.log("test-welcome-agent-normalize: OK");
