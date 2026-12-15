#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renameSessionToTopic } from "../../.opencode/lib/bh-session-title-lib.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const plugin = fs.readFileSync(path.join(root, ".opencode/plugins/bh-session-welcome.js"), "utf8");
const finalize = plugin.match(
  /async function finalizeTopicWizard[\s\S]*?^async function commitContinueAndRespond/m,
);
assert.ok(finalize, "finalizeTopicWizard present");
assert.match(finalize[0], /initTopic\([\s\S]*renameSessionToTopic\(/);
assert.ok(
  finalize[0].indexOf("renameSessionToTopic(") < finalize[0].indexOf("commitPackAndReload("),
  "session title is synced after topic creation and before reload",
);
assert.match(finalize[0], /if \(!renamed\.ok\)[\s\S]*pluginTrace/);

let sdkInput = null;
const sdk = await renameSessionToTopic(
  { session: { update: async (input) => ((sdkInput = input), { data: {} }) } },
  { sessionID: "ses_sdk", title: "任务甲", directory: "C:/work" },
);
assert.equal(sdk.ok, true);
assert.equal(sdk.method, "sdk");
assert.deepEqual(sdkInput, {
  path: { id: "ses_sdk" },
  body: { title: "任务甲" },
  query: { directory: "C:/work" },
});

let request = null;
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    request = { method: req.method, url: req.url, body: JSON.parse(body) };
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const address = server.address();
  const result = await renameSessionToTopic(null, {
    sessionID: "ses/http",
    title: "任务乙",
    directory: "D:/工作区",
    serverUrl: `http://127.0.0.1:${address.port}`,
  });
  assert.equal(result.ok, true);
  assert.equal(result.method, "http:/session");
  assert.equal(request.method, "PATCH");
  assert.match(request.url, /^\/session\/ses%2Fhttp\?directory=/);
  assert.deepEqual(request.body, { title: "任务乙" });
} finally {
  server.close();
}

const invalid = await renameSessionToTopic(null, { sessionID: "", title: "" });
assert.equal(invalid.ok, false);
assert.equal(invalid.method, "invalid");

console.log("PASS session title sync: sdk + http fallback + non-throwing failure");
