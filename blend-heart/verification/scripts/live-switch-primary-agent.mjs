#!/usr/bin/env node
/**
 * 实机调用 switchPrimaryAgent，验证 OpenCode server 的会话 Agent 确实被切换。
 *
 *   cd blend-heart
 *   node verification/scripts/live-switch-primary-agent.mjs [baseUrl]
 */
import { createOpencodeClient } from "../../.opencode/node_modules/@opencode-ai/sdk/dist/v2/client.js";
import { switchPrimaryAgent } from "../../.opencode/lib/bh-route-lib.js";

const BASE = String(process.argv[2] || "http://127.0.0.1:4096").replace(/\/$/, "");
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

async function api(pathname, init = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // ignore
  }
  return { ok: res.ok, status: res.status, json, data: json?.data ?? json };
}

async function sessionAgent(sessionID) {
  for (const p of [`/api/session/${sessionID}`, `/session/${sessionID}`]) {
    const res = await api(p);
    if (!res.ok) continue;
    const agent =
      res.data?.agent ||
      res.json?.agent ||
      res.data?.data?.agent ||
      null;
    if (agent) return String(agent);
  }
  return null;
}

const created = await api("/session", { method: "POST", body: "{}" });
const sessionID = created.data?.id || created.json?.id;
if (!sessionID) {
  console.error("create session failed", created.status);
  process.exit(1);
}

const client = createOpencodeClient({ baseUrl: BASE });

// 场景 1：显式传 serverUrl
const switched = await switchPrimaryAgent(client, "bh-superpowers", {
  sessionID,
  serverUrl: BASE,
  blendHeartRoot: ROOT,
  fromAgent: "bh-welcome",
  allowCycle: true,
});
const agent = await sessionAgent(sessionID);

// 场景 2：不传 serverUrl，靠 resolveClientBaseUrl 从 client 取 baseUrl
const created2 = await api("/session", { method: "POST", body: "{}" });
const sessionID2 = created2.data?.id || created2.json?.id;
const switched2 = await switchPrimaryAgent(client, "bh-superpowers", {
  sessionID: sessionID2,
  blendHeartRoot: ROOT,
  fromAgent: "bh-welcome",
  allowCycle: true,
});
const agent2 = await sessionAgent(sessionID2);

console.log(
  JSON.stringify(
    {
      withServerUrl: { sessionID, agent, switched },
      withoutServerUrl: { sessionID: sessionID2, agent: agent2, switched: switched2 },
    },
    null,
    2,
  ),
);

const pass =
  switched.ok &&
  agent === "bh-superpowers" &&
  switched2.ok &&
  agent2 === "bh-superpowers";

if (!pass) {
  console.error("FAIL live-switch-primary-agent");
  process.exit(1);
}

console.log("PASS live-switch-primary-agent");
