#!/usr/bin/env node
/**
 * 独立控制台重启助手：停 8787 旧进程 → 以 BH_BATCH_STUB=0 拉起新进程 → 健康检查。
 * 供控制台「离线升级」接口在合并后延迟调用（避免请求处理进程自杀）。
 * 用法: node tools/bh-base-update/restart-console.mjs [--port 8787] [--delay 2000]
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const PORT = Number(process.argv.find((a, i) => process.argv[i - 1] === "--port") || 8787);
const DELAY = Number(process.argv.find((a, i) => process.argv[i - 1] === "--delay") || 2000);

function log(msg) {
  try {
    fs.appendFileSync(path.join(ROOT, "control/batch/console-restart.log"), `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    /* ignore */
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function findPidOnPort(port) {
  const r = spawnSync("netstat", ["-ano"], { encoding: "utf8" });
  if (r.status !== 0) return null;
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line.includes(`:${port}`) || !line.includes("LISTENING")) continue;
    const parts = line.trim().split(/\s+/);
    const pid = parts[parts.length - 1];
    if (/^\d+$/.test(pid)) return pid;
  }
  return null;
}

function readPidFile() {
  try {
    const p = path.join(ROOT, "control/batch/console-api.pid");
    if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim() || null;
  } catch {
    /* ignore */
  }
  return null;
}

async function main() {
  log(`restart-console 启动 port=${PORT} delay=${DELAY} root=${ROOT}`);
  await sleep(DELAY);
  log("等待完成，开始定位进程");
  const oldPid = findPidOnPort(PORT) || readPidFile();
  const pid = oldPid;
  log(`oldPid=${pid || "无"}`);
  if (pid) {
    let kill = spawnSync("taskkill", ["/F", "/T", "/PID", pid], { encoding: "utf8" });
    if (kill.status !== 0) {
      // 偶发句柄/权限竞争：等 1 秒重试一次再放弃
      log(`taskkill 首次失败 status=${kill.status}，1 秒后重试`);
      await sleep(1000);
      kill = spawnSync("taskkill", ["/F", "/T", "/PID", pid], { encoding: "utf8" });
    }
    log(`taskkill status=${kill.status} stdout=${(kill.stdout || "").trim()} stderr=${(kill.stderr || "").trim()}`);
    if (kill.status !== 0) {
      console.error(`[restart-console] 无法停止控制台进程 ${pid}（可能需管理员权限）`);
      log(`taskkill 失败，退出`);
      process.exit(1);
    }
    await sleep(1500);
  } else {
    log("未找到进程，直接启动");
    console.warn("[restart-console] 未找到控制台进程（端口/PID 文件均无），直接尝试启动");
  }
  log("启动新控制台进程");
  const child = spawn(
    process.execPath,
    ["tools/bh-console-api/index.mjs", "--port", String(PORT)],
    {
      cwd: ROOT,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, BH_BATCH_STUB: "0" },
    }
  );
  child.unref();
  log("等待健康检查");
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/v1/health`);
      if (res.ok) {
        const newPid = readPidFile();
        log(`health ok i=${i} newPid=${newPid || "-"}`);
        if (pid && newPid && newPid === pid) {
          console.error(`[restart-console] 重启未生效：PID 未变化（${pid}），旧进程仍在服务`);
          log("重启未生效：PID 未变化");
          process.exit(1);
        }
        log("重启成功");
        console.log(`[restart-console] ok port=${PORT} oldPid=${pid || "-"} newPid=${newPid || "-"}`);
        process.exit(0);
      }
    } catch {
      /* not ready */
    }
    await sleep(1000);
  }
  log("30 秒健康检查未通过");
  console.error(`[restart-console] 30 秒健康检查未通过 port=${PORT}`);
  process.exit(1);
}

main();
