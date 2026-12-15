/**
 * bh-console-dev — 只读开发者 API（旁路望远镜）
 * BH_CONSOLE_DEV=0 时不挂载
 */
import fs from "node:fs";
import path from "node:path";
import { listRuns, runLogPath, readRun } from "../../.opencode/lib/bh-batch-runs-lib.js";

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {string} pathname
 * @param {URL} url
 * @param {string} root
 * @param {(res: import("node:http").ServerResponse, code: number, body: unknown) => void} json
 * @returns {Promise<boolean>} handled
 */
export async function handleDevRequest(req, res, pathname, url, root, json) {
  const snapMatch = pathname.match(/^\/api\/v1\/dev\/runs\/([^/]+)\/snapshot$/);
  if (snapMatch && req.method === "GET") {
    const runId = decodeURIComponent(snapMatch[1]);
    const run = readRun(root, runId);
    if (!run) return json(res, 404, { error: "run_not_found", runId }), true;
    let logTail = "";
    const lp = runLogPath(root, runId);
    if (fs.existsSync(lp)) {
      const raw = fs.readFileSync(lp, "utf8");
      logTail = raw.slice(-8000);
    }
    return json(res, 200, { run, logTail }), true;
  }

  const logStreamMatch = pathname.match(/^\/api\/v1\/dev\/runs\/([^/]+)\/log\/stream$/);
  if (logStreamMatch && req.method === "GET") {
    const runId = decodeURIComponent(logStreamMatch[1]);
    const lp = runLogPath(root, runId);
    if (!fs.existsSync(lp)) return json(res, 404, { error: "log_not_found", runId }), true;
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    let offset = 0;
    const send = () => {
      const stat = fs.statSync(lp);
      if (stat.size > offset) {
        const buf = Buffer.alloc(stat.size - offset);
        const fd = fs.openSync(lp, "r");
        fs.readSync(fd, buf, 0, buf.length, offset);
        fs.closeSync(fd);
        offset = stat.size;
        res.write(`data: ${JSON.stringify({ chunk: buf.toString("utf8") })}\n\n`);
      }
      const run = readRun(root, runId);
      if (
        run?.status &&
        !["running", "pending_supervisor", "needs_user"].includes(String(run.status))
      ) {
        res.write(`event: end\ndata: ${JSON.stringify({ status: run.status })}\n\n`);
        clearInterval(timer);
        res.end();
      }
    };
    send();
    const timer = setInterval(send, 2000);
    req.on("close", () => clearInterval(timer));
    return true;
  }

  const liveStreamMatch = pathname.match(/^\/api\/v1\/dev\/runs\/([^/]+)\/live\/stream$/);
  if (liveStreamMatch && req.method === "GET") {
    const runId = decodeURIComponent(liveStreamMatch[1]);
    const dialoguePath = path.join(root, "bh-agent/dialogues", `${runId}.md`);
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    let offset = 0;
    const send = () => {
      if (fs.existsSync(dialoguePath)) {
        const stat = fs.statSync(dialoguePath);
        if (stat.size > offset) {
          const buf = Buffer.alloc(stat.size - offset);
          const fd = fs.openSync(dialoguePath, "r");
          fs.readSync(fd, buf, 0, buf.length, offset);
          fs.closeSync(fd);
          offset = stat.size;
          res.write(`data: ${JSON.stringify({ chunk: buf.toString("utf8") })}\n\n`);
        }
      }
    };
    send();
    const timer = setInterval(send, 2000);
    req.on("close", () => clearInterval(timer));
    return true;
  }

  if (pathname === "/api/v1/dev/runs" && req.method === "GET") {
    const runs = listRuns(root, { limit: 30 });
    return json(res, 200, { runs }), true;
  }

  if (pathname === "/api/v1/dev/scheduler/snapshot" && req.method === "GET") {
    const { readSchedulerConfig } = await import(
      "../../.opencode/lib/bh-batch-scheduler-lib.js"
    );
    const cfg = readSchedulerConfig(root);
    const running = listRuns(root, { limit: 50 }).filter((r) =>
      ["running", "pending_supervisor", "needs_user"].includes(String(r.status)),
    );
    let schedulerState = null;
    const stateAbs = path.join(root, "control/batch/scheduler-state.json");
    try {
      schedulerState = JSON.parse(fs.readFileSync(stateAbs, "utf8"));
    } catch {
      schedulerState = null;
    }
    return json(res, 200, { cfg, running, schedulerState }), true;
  }

  if (pathname === "/api/v1/dev/opencode/snapshot" && req.method === "GET") {
    const { probeOpencode, resolveOpencodeBaseUrl } = await import(
      "../../.opencode/lib/bh-batch-runner-config-lib.js"
    );
    const probe = await probeOpencode(root);
    let url = null;
    try {
      url = await resolveOpencodeBaseUrl(root);
    } catch {
      url = probe.url || null;
    }
    return json(res, 200, { probe, url, sessions: [] }), true;
  }

  return false;
}
