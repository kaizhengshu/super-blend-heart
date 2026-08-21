#!/usr/bin/env node
/**
 * 回归：只有 bh-welcome 且未选 Pack 才选题。
 *   cd blend-heart && node verification/scripts/test-welcome-child-session-guards.mjs
 */
const GUIDE_AGENT = "bh-welcome";

function maySelectPack(sessionID, agent, routed) {
  if (!sessionID) return false;
  if (String(agent || "").trim() !== GUIDE_AGENT) return false;
  if (routed) return false;
  return true;
}

const fails = [];
function check(name, cond) {
  if (cond) console.log("  OK  ", name);
  else {
    console.error("  FAIL", name);
    fails.push(name);
  }
}

console.log("== maySelectPack ==");
check(
  "welcome + unrouted",
  maySelectPack("s1", GUIDE_AGENT, false),
);
check("empty agent", !maySelectPack("s1", "", false));
check("general", !maySelectPack("s1", "general", false));
check("superpowers", !maySelectPack("s1", "bh-superpowers", false));
check(
  "welcome but routed (phase2 still welcome)",
  !maySelectPack("s1", GUIDE_AGENT, true),
);
check("no session", !maySelectPack("", GUIDE_AGENT, false));

console.log("\n" + (fails.length ? `FAIL ${fails.length}` : "ALL OK"));
process.exit(fails.length ? 1 : 0);
