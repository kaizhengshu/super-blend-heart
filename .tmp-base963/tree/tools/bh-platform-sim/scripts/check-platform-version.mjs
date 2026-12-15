#!/usr/bin/env node
import http from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import { writeMessage, getUnreadCount } from "../../../.opencode/lib/bh-notification-pool-lib.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "../../..");
const service = process.env.PLATFORM_SIM_URL || "http://localhost:8099";
const statePath = path.join(root, "control/batch/platform-sim-version.json");

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method || "GET", headers: options.headers || {} }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += String(chunk)));
      res.on("end", () => {
        let payload = {};
        if (raw.trim()) {
          try {
            payload = JSON.parse(raw);
          } catch {
            payload = {};
          }
        }
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) resolve(payload);
        else reject(new Error(payload?.error || `request failed ${res.statusCode}`));
      });
    });
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function loadState() {
  if (!fs.existsSync(statePath)) return { lastVersion: null };
  try {
    const payload = JSON.parse(fs.readFileSync(statePath, "utf8"));
    return {
      lastVersion: payload?.lastVersion || null,
    };
  } catch {
    return { lastVersion: null };
  }
}

function saveState(next) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(next, null, 2) + "\n", "utf8");
}

async function main() {
  const checkUrl = new URL("/api/version/check", service);
  const result = await requestJson(checkUrl);
  if (!result?.ok) throw new Error(`version check failed: ${JSON.stringify(result)}`);

  const state = loadState();
  const prev = state.lastVersion || null;
  const current = String(result.current || "").trim();
  const changed = current && prev && current !== prev;

  let written = { created: 0, deduped: 0 };
  if (!prev) {
    // 首次运行只记录基线，不发重复告警。
    state.lastVersion = current;
    saveState(state);
  } else if (changed) {
    const message = {
      title: `版本更新：${prev} → ${current}`,
      content: `检测到底座版本变化。上一次：${prev}，当前：${current}。请确认升级内容与兼容性。`,
      type: "system-maintenance",
      level: "warning",
      priority: 2,
      dedupeKey: `platform-version:${current}`,
      source: {
        kind: "platform-sim",
        id: "base-version-checker",
      },
      createdAt: new Date().toISOString(),
      metadata: {
        provider: "8099",
        scenario: "version-change",
        previous: prev,
        current,
        changedAt: result.checkedAt || new Date().toISOString(),
      },
    };
    const outcome = writeMessage(root, message, { source: message.source });
    if (outcome.ok) {
      written = {
        created: outcome.created ? 1 : 0,
        deduped: outcome.deduped ? 1 : 0,
      };
    }
    state.lastVersion = current;
    saveState(state);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        previous: prev,
        current,
        changed,
        written,
        unread: getUnreadCount(root),
        checkedAt: result.checkedAt || new Date().toISOString(),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error?.message || String(error));
  process.exitCode = 1;
});
