/**
 * 控制台托管 OpenCode serve — 动态端口、与用户 IDE 实例隔离
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { probeOpencodeHttp } from "./opencode-probe-lib.mjs";

/** @type {{ pid: number|null, port: number|null, url: string|null, startedAt: number|null, owned: boolean, status: 'starting'|'ready'|'down', child: import('node:child_process').ChildProcess|null, lastError: string|null, attempted: boolean } | null} */
let managedState = null;

/** @type {Promise<unknown>|null} */
let ensureMutex = null;

/** 用户点了「关闭链接」后，探测/ensure 不得把残留进程标回就绪，也不得自动拉起 */
let stoppedByUser = false;
/** @type {string|null} */
let lastRoot = null;

const LINK_STATE_REL = "control/batch/opencode-link.json";

let shutdownHooksRegistered = false;

function linkStatePath(root) {
  return path.join(root, LINK_STATE_REL);
}

function readLinkState(root) {
  if (!root) return {};
  try {
    const j = JSON.parse(fs.readFileSync(linkStatePath(root), "utf8"));
    return j && typeof j === "object" ? j : {};
  } catch {
    return {};
  }
}

function writeLinkState(root, patch) {
  if (!root) return;
  try {
    const abs = linkStatePath(root);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const next = {
      ...readLinkState(root),
      ...patch,
      at: new Date().toISOString(),
    };
    fs.writeFileSync(abs, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  } catch {
    /* ignore */
  }
}

function readLinkEnabled(root) {
  if (readLinkState(root).enabled === false) return false;
  return !stoppedByUser;
}

/**
 * 读取 control/batch/opencode-link.json（供外部解析 base 时复用上次托管端口）。
 * @param {string} root
 */
export function readOpencodeLinkState(root) {
  return readLinkState(root);
}

function closedProbe(root) {
  const state = getManagedOpencodeState();
  return {
    ok: false,
    url: null,
    error: "已关闭",
    managed: true,
    owned: true,
    port: null,
    pid: null,
    status: "down",
    attempted: state?.attempted ?? true,
  };
}

/**
 * @returns {Promise<number>}
 */
export function findFreePort(host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

export function getManagedOpencodeState() {
  if (!managedState) return null;
  const { child, ...rest } = managedState;
  return { ...rest };
}

export function getManagedOpencodeUrl() {
  return managedState?.url || null;
}

function registerShutdownHooks() {
  if (shutdownHooksRegistered) return;
  shutdownHooksRegistered = true;
  const cleanup = () => {
    stopManagedOpencode({ sync: true, user: false });
  };
  process.on("exit", cleanup);
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });
}

/**
 * @param {string} url
 * @param {number} timeoutMs
 * @param {number} [intervalMs=400]
 */
export async function waitForHealthy(url, timeoutMs, intervalMs = 400) {
  const started = Date.now();
  /** @type {string|null} */
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    const probe = await probeOpencodeHttp(url, { timeoutMs: Math.min(3000, timeoutMs) });
    if (probe.ok) return probe;
    lastError = probe.error || "probe failed";
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return { ok: false, url, error: lastError || "timeout waiting for opencode serve" };
}

/**
 * @param {import('node:child_process').ChildProcess|null} child
 */
function attachChildHandlers(child) {
  if (!child) return;
  child.on("exit", (code, signal) => {
    if (!managedState || managedState.child !== child) return;
    managedState.status = "down";
    managedState.lastError = `process exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
    managedState.child = null;
    managedState.pid = null;
  });
  child.on("error", (err) => {
    if (!managedState || managedState.child !== child) return;
    managedState.status = "down";
    managedState.lastError = String(err?.message || err);
  });
}

/**
 * Windows 上 spawn({ shell: true }) 的 pid 是 cmd，只 kill 子进程杀不掉 opencode。
 * @param {number|null} pid
 * @param {import('node:child_process').ChildProcess|null} child
 */
function killPidTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    /* ignore */
  }
}

/** 从 netstat -ano 解析某端口 LISTENING 的 pid（避免 :80 误匹配 :8080） */
export function parseListeningPids(stdout, port) {
  const want = Number(port);
  const pids = new Set();
  if (!want) return [];
  for (const line of String(stdout || "").split(/\r?\n/)) {
    if (!/LISTENING/i.test(line)) continue;
    const cols = line.trim().split(/\s+/);
    const local = cols[1] || "";
    const m = local.match(/:(\d+)$/);
    if (!m || Number(m[1]) !== want) continue;
    const pid = Number(cols[cols.length - 1]);
    if (pid > 0 && pid !== process.pid) pids.add(pid);
  }
  return [...pids];
}

/** 采纳 link 端口时，解析真实监听 pid（Windows shell 包装 pid 会漂移） */
function resolveListeningPid(port) {
  if (!port || process.platform !== "win32") return null;
  try {
    const out = spawnSync("netstat", ["-ano"], { encoding: "utf8", windowsHide: true });
    const pids = parseListeningPids(out.stdout, port);
    return pids[0] || null;
  } catch {
    return null;
  }
}

/**
 * 复用上一次托管实例：link lastPort 探测健康则直接采纳为 managedState，
 * 不 spawn 新进程（console-api 重启后能接回同一实例，避免端口漂移/重复实例）。
 * @param {string} blendHeartRoot
 * @param {number} [timeoutMs]
 * @returns {Promise<{ adopted: boolean, probe: { ok: boolean, url?: string|null, error?: string } }>}
 */
async function tryAdoptLinkOpencode(blendHeartRoot, timeoutMs = 3000) {
  const link = readLinkState(blendHeartRoot);
  const lastPort = Number(link.lastPort || 0);
  if (link.enabled === false || !(lastPort > 0)) {
    return { adopted: false, probe: { ok: false, url: null, error: "no link port" } };
  }
  const adoptUrl = `http://127.0.0.1:${lastPort}`;
  const probe = await probeOpencodeHttp(adoptUrl, {
    timeoutMs: Math.min(3000, Number(timeoutMs) || 3000),
  });
  if (!probe.ok) return { adopted: false, probe };
  managedState = {
    pid: resolveListeningPid(lastPort),
    port: lastPort,
    url: adoptUrl,
    startedAt: Date.now(),
    owned: true,
    status: "ready",
    child: null,
    lastError: null,
    attempted: true,
  };
  return { adopted: true, probe };
}

/** 子进程引用丢失时，按监听端口杀掉残留 opencode */
function killListenersOnPort(port) {
  if (!port) return;
  if (process.platform === "win32") {
    const out = spawnSync("netstat", ["-ano"], { encoding: "utf8", windowsHide: true });
    for (const pid of parseListeningPids(out.stdout, port)) killPidTree(pid);
    return;
  }
  spawnSync("sh", ["-c", `fuser -k ${Number(port)}/tcp`], { stdio: "ignore" });
}

function killProcessTree(pid, child, port) {
  killPidTree(pid || child?.pid);
  try {
    child?.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  killListenersOnPort(port);
}

function markManagedDown(reason) {
  if (!managedState) return;
  managedState.status = "down";
  managedState.child = null;
  managedState.pid = null;
  managedState.url = null;
  managedState.port = null;
  if (reason) managedState.lastError = reason;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ force?: boolean, startupTimeoutMs?: number }} [opts]
 */
export async function startManagedOpencode(blendHeartRoot, opts = {}) {
  lastRoot = blendHeartRoot;
  registerShutdownHooks();
  const timeoutMs = Number(opts.startupTimeoutMs || 10000);

  if (managedState?.status === "ready" && managedState.url && !opts.force) {
    const probe = await probeOpencodeHttp(managedState.url, { timeoutMs: 3000 });
    if (probe.ok) return { ok: true, state: getManagedOpencodeState(), probe };
  }

  if (managedState?.child || managedState?.port) {
    await stopManagedOpencode({ user: false, root: blendHeartRoot });
  }
  stoppedByUser = false;

  // 非 force：优先复用 link lastPort 上的健康实例（写即读），避免重复 spawn
  if (!opts.force) {
    const adopt = await tryAdoptLinkOpencode(blendHeartRoot, timeoutMs);
    if (adopt.adopted) {
      console.log(
        `[bh-opencode-managed] adopt ${adopt.probe.url} (link lastPort, pid=${managedState?.pid ?? "?"})`,
      );
      return { ok: true, state: getManagedOpencodeState(), probe: adopt.probe };
    }
  }

  const port = await findFreePort("127.0.0.1");
  writeLinkState(blendHeartRoot, { enabled: true, lastPort: port });
  const url = `http://127.0.0.1:${port}`;
  managedState = {
    pid: null,
    port,
    url,
    startedAt: Date.now(),
    owned: true,
    status: "starting",
    child: null,
    lastError: null,
    attempted: true,
  };

  const args = ["serve", "--hostname", "127.0.0.1", "--port", String(port)];
  const child = spawn("opencode", args, {
    cwd: blendHeartRoot,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env },
    shell: true,
  });

  managedState.child = child;
  managedState.pid = child.pid ?? null;
  attachChildHandlers(child);

  /** @type {string} */
  let logTail = "";
  const appendLog = (d) => {
    logTail = (logTail + d.toString()).slice(-4000);
  };
  child.stdout?.on("data", appendLog);
  child.stderr?.on("data", appendLog);

  if (!child.pid) {
    managedState.status = "down";
    managedState.lastError = "failed to spawn opencode (is it on PATH?)";
    return { ok: false, state: getManagedOpencodeState(), probe: { ok: false, url, error: managedState.lastError } };
  }

  const probe = await waitForHealthy(url, timeoutMs);
  if (probe.ok) {
    managedState.status = "ready";
    managedState.lastError = null;
    console.log(`[bh-opencode-managed] ready ${url} pid=${managedState.pid}`);
    return { ok: true, state: getManagedOpencodeState(), probe };
  }

  managedState.status = "down";
  managedState.lastError = probe.error || logTail.slice(-500) || "startup failed";
  console.error(`[bh-opencode-managed] failed ${url}: ${managedState.lastError}`);
  return { ok: false, state: getManagedOpencodeState(), probe: { ...probe, url } };
}

/**
 * @param {{ sync?: boolean }} [opts]
 */
export async function stopManagedOpencode(opts = {}) {
  const root = opts.root || lastRoot;
  if (opts.user !== false) {
    stoppedByUser = true;
    writeLinkState(root, { enabled: false });
  }
  const child = managedState?.child || null;
  const pid = managedState?.pid || child?.pid || null;
  const port = managedState?.port || Number(readLinkState(root).lastPort) || null;
  if (pid || child || port) {
    killProcessTree(pid, child, port);
    if (!opts.sync && child) {
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 800);
        child.once("exit", () => {
          clearTimeout(t);
          resolve(undefined);
        });
      });
    }
  }
  markManagedDown("stopped by user");
}

/**
 * @param {string} blendHeartRoot
 * @param {{ startupTimeoutMs?: number, force?: boolean }} [opts]
 */
export async function restartManagedOpencode(blendHeartRoot, opts = {}) {
  await stopManagedOpencode({ user: false, root: blendHeartRoot });
  return startManagedOpencode(blendHeartRoot, { ...opts, force: true });
}

/**
 * @param {string} blendHeartRoot
 * @param {{ startupTimeoutMs?: number }} [opts]
 */
export async function ensureManagedOpencode(blendHeartRoot, opts = {}) {
  lastRoot = blendHeartRoot;
  if (!opts.force && !readLinkEnabled(blendHeartRoot)) {
    return {
      ok: false,
      state: getManagedOpencodeState(),
      probe: { ok: false, url: null, error: "已关闭" },
    };
  }
  if (ensureMutex) return ensureMutex;
  ensureMutex = (async () => {
    try {
      return await startManagedOpencode(blendHeartRoot, opts);
    } finally {
      ensureMutex = null;
    }
  })();
  return ensureMutex;
}

/**
 * @param {string} blendHeartRoot
 */
export async function probeManagedOpencode(blendHeartRoot, opts = {}) {
  lastRoot = blendHeartRoot;
  if (!readLinkEnabled(blendHeartRoot)) {
    return closedProbe(blendHeartRoot);
  }
  const timeoutMs = Number(opts.startupTimeoutMs || 10000);
  const state = getManagedOpencodeState();
  const url = getManagedOpencodeUrl();

  if (!url) {
    // 无进程内 URL：先探测 link lastPort（可能复用一个健康的上一次托管实例）
    const adopt = await tryAdoptLinkOpencode(blendHeartRoot, timeoutMs);
    if (adopt.adopted) {
      return {
        ...adopt.probe,
        url: adopt.probe.url,
        port: managedState?.port ?? null,
        managed: true,
        owned: true,
        pid: managedState?.pid ?? null,
        status: "ready",
        attempted: true,
        startedAt: managedState?.startedAt ?? null,
        version: adopt.probe.version ?? null,
      };
    }
    return {
      ok: false,
      url: adopt.probe.url || null,
      error:
        adopt.probe.error ||
        state?.lastError ||
        "managed opencode not started",
      managed: true,
      owned: true,
      port: state?.port ?? (Number(readLinkState(blendHeartRoot).lastPort) || null),
      pid: state?.pid ?? null,
      status: state?.status || "down",
      attempted: state?.attempted ?? true,
    };
  }

  const probe = await probeOpencodeHttp(url, { timeoutMs: Math.min(timeoutMs, 5000) });
  if (probe.ok && managedState) {
    managedState.status = "ready";
    managedState.lastError = null;
  } else if (!probe.ok && managedState) {
    managedState.status = "down";
    managedState.lastError = probe.error || managedState.lastError;
  }

  return {
    ...probe,
    url: probe.url || url,
    port: state?.port ?? null,
    managed: true,
    owned: true,
    pid: state?.pid ?? null,
    status: managedState?.status || (probe.ok ? "ready" : "down"),
    attempted: state?.attempted ?? true,
    startedAt: state?.startedAt ?? null,
    version: probe.version ?? null,
  };
}
