#!/usr/bin/env node
/**
 * 回归：选择 Pack 后入口 Agent 的 UI 切换必须真正落到底栏。
 *
 * 场景：OpenCode 1.18.3 没有 client.tui.setAgent / `/tui/set-agent`；
 * V2 `/api/session/{id}/agent` 只绑定会话，不会改左下角 UI；
 * 因此当 fromAgent 明确为 bh-welcome 且 allowCycle=true 时，必须走
 * `agent.cycle.reverse` 的最短路径，而不是跳过 cycle。
 *
 *   cd blend-heart && node verification/scripts/test-agent-switch-ui.mjs
 */
import http from "node:http";
import {
  switchPrimaryAgent,
  flushPromptBarSync,
} from "../../.opencode/lib/bh-route-lib.js";

process.env.BH_AGENT_UI = "api";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", msg);
  } else {
    console.log("OK  ", msg);
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/tui/set-agent") {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }
  if (req.method === "POST" && req.url === "/api/session/s1/agent") {
    res.writeHead(204);
    res.end();
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;

function makeClient(commands) {
  return {
    tui: {
      publish: async (payload) => {
        const command =
          payload?.body?.properties?.command ||
          payload?.properties?.command ||
          "";
        if (command) commands.push(command);
        return { ok: true };
      },
    },
  };
}

const cycleCommands = [];
const client = makeClient(cycleCommands);

const switched = await switchPrimaryAgent(client, "bh-superpowers", {
  sessionID: "s1",
  serverUrl: `http://127.0.0.1:${port}`,
  blendHeartRoot: ROOT,
  fromAgent: "bh-welcome",
  allowCycle: true,
});

assert(switched.ok, "allowCycle=true 时 switchPrimaryAgent 返回 ok");
assert(switched.uiSynced, "allowCycle=true 时 UI 已同步");
assert(
  cycleCommands.length === 1 && cycleCommands[0] === "agent.cycle.reverse",
  `bh-welcome→bh-superpowers 走反向 1 步，实际=${cycleCommands.join(",") || "none"}`,
);
assert(
  String(switched.method || "").includes("agent.cycle.reverse"),
  `method 包含 agent.cycle.reverse，实际=${switched.method}`,
);

const noCycleCommands = [];
const noCycleClient = makeClient(noCycleCommands);
const boundOnly = await switchPrimaryAgent(noCycleClient, "bh-superpowers", {
  sessionID: "s1",
  serverUrl: `http://127.0.0.1:${port}`,
  blendHeartRoot: ROOT,
  fromAgent: "bh-welcome",
  allowCycle: false,
});

assert(boundOnly.ok, "allowCycle=false 时仍可完成会话绑定");
assert(!boundOnly.uiSynced, "allowCycle=false 时 UI 不应被误报为已同步");
assert(noCycleCommands.length === 0, "allowCycle=false 时不触发 agent.cycle");

// 回归：Windows 默认 both 模式不得二次 cycle（flushPromptBarSync 不得再补一次）
process.env.BH_AGENT_UI = "both";
{
  const bothCommands = [];
  const bothClient = makeClient(bothCommands);
  const bothSwitched = await switchPrimaryAgent(bothClient, "bh-superpowers", {
    sessionID: "s-both",
    serverUrl: `http://127.0.0.1:${port}`,
    blendHeartRoot: ROOT,
    fromAgent: "bh-welcome",
    allowCycle: true,
  });
  assert(bothSwitched.ok, "both 模式 allowCycle=true 时返回 ok");
  assert(bothSwitched.uiSynced, "both 模式 allowCycle=true 时 UI 已同步");
  assert(
    bothCommands.length === 1 && bothCommands[0] === "agent.cycle.reverse",
    `both 模式只发 1 次 agent.cycle.reverse，实际=${bothCommands.join(",") || "none"}`,
  );
  const flushed = await flushPromptBarSync(bothClient, "s-both", "session.idle");
  assert(
    bothCommands.length === 1 && flushed.skipped,
    `flushPromptBarSync 不得二次 cycle（应 skip），实际 cycle=${bothCommands.join(",") || "none"} flushed.skipped=${flushed.skipped}`,
  );
}

// 回归：/tui/set-agent 返回 200 + text/html（SPA 兜底）时，必须判为失败，
// 不得误报 uiSynced，随后应走 agent.cycle 兜底。
{
  const htmlServer = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/tui/set-agent") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><html><body>SPA</body></html>");
      return;
    }
    if (req.method === "POST" && req.url === "/api/session/s-html/agent") {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => htmlServer.listen(0, "127.0.0.1", resolve));
  const htmlPort = htmlServer.address().port;

  process.env.BH_AGENT_UI = "api";
  const htmlCommands = [];
  const htmlClient = makeClient(htmlCommands);
  const htmlSwitched = await switchPrimaryAgent(htmlClient, "bh-superpowers", {
    sessionID: "s-html",
    serverUrl: `http://127.0.0.1:${htmlPort}`,
    blendHeartRoot: ROOT,
    fromAgent: "bh-welcome",
    allowCycle: true,
  });

  assert(htmlSwitched.ok, "HTML 兜底（200 text/html）时仍返回 ok");
  assert(htmlSwitched.uiSynced, "HTML 兜底经 cycle 后 UI 已同步");
  assert(
    !String(htmlSwitched.method || "").includes("/tui/set-agent"),
    `HTML 兜底不得把 /tui/set-agent 当成功，实际 method=${htmlSwitched.method}`,
  );
  assert(
    htmlCommands.length === 1 && htmlCommands[0] === "agent.cycle.reverse",
    `HTML 兜底应走 agent.cycle.reverse，实际=${htmlCommands.join(",") || "none"}`,
  );
  htmlServer.close();
}

// 回归：serverUrl 为 stale（错误端口）时，应优先用 client.client.getConfig().baseUrl
{
  process.env.BH_AGENT_UI = "api";
  const staleCommands = [];
  const staleClient = {
    client: { getConfig: () => ({ baseUrl: `http://127.0.0.1:${port}` }) },
    tui: {
      publish: async (payload) => {
        const command =
          payload?.body?.properties?.command ||
          payload?.properties?.command ||
          "";
        if (command) staleCommands.push(command);
        return { ok: true };
      },
    },
  };
  const staleSwitched = await switchPrimaryAgent(staleClient, "bh-superpowers", {
    sessionID: "s1",
    serverUrl: "http://127.0.0.1:59999",
    blendHeartRoot: ROOT,
    fromAgent: "bh-welcome",
    allowCycle: true,
  });
  assert(staleSwitched.ok, "stale serverUrl 时仍返回 ok（优先 client baseUrl）");
  assert(
    (staleSwitched.steps || []).join("|").includes("204"),
    `stale serverUrl 时仍应完成会话绑定，实际 steps=${(staleSwitched.steps || []).join("|")}`,
  );
}

server.close();

if (failed) {
  console.error(`test-agent-switch-ui: ${failed} failed`);
  process.exit(1);
}

console.log("test-agent-switch-ui: OK");
