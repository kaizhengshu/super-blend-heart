/**
 * 控制台托管 OpenCode serve — 动态端口、与用户 IDE 实例隔离
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { prepareOpencodeEnvironment } from "../../.opencode/lib/bh-opencode-environment-lib.js";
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

/** 自愈节流：探测失败后的「接管 / 拉起」尝试最小间隔，避免健康检查风暴 */
const HEAL_COOLDOWN_MS = 30000;
let lastHealAt = 0;
let healMutex = null;
/** startManagedOpencode 并发守卫：同一时刻只允许一个拉起流程 */
let startInFlight = null;
/** opencode 可执行文件定位缓存 */
let resolvedOpencodeCmd = null;
/** 仅「托管持有方」（调用了 start/ensure 的进程，即控制台 API）才允许自愈 spawn，避免只读探测方拉起重复实例 */
let ownerProcess = false;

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
 * 到点自动开链接是否允许在本进程执行（无人值守策略的托管归属约束）：
 * - 本进程是托管持有方（ownerProcess：控制台 API 已 ensure/start 过）→ 允许；
 * - 链接被显式关闭（link.enabled=false 或本进程 stoppedByUser）→ 允许（这正是「用户手动关闭后到点也自动开」的语义）；
 * - 其余（只读探测方，如 dev snapshot / 直接调 schedulerTick 的验收脚本）→ 拒绝，避免多进程重复托管/spawn。
 * @param {string} blendHeartRoot
 */
export function canAutoOpenManagedOpencode(blendHeartRoot) {
  if (ownerProcess) return true;
  const link = readLinkState(blendHeartRoot);
  if (link.enabled === false || stoppedByUser) return true;
  return false;
}

/**
 * 定位 opencode 可执行文件：优先 PATH（where/which），再按标准 npm 全局布局扫描，
 * 避免「裸命令 opencode 不在 PATH 上导致 spawn 秒退」的环境依赖。
 * @returns {{ command: string, shell: boolean, source: string }}
 */
export function resolveOpencodeCommand() {
  if (resolvedOpencodeCmd) return resolvedOpencodeCmd;

  // 1) PATH 解析（兼容 npm shim：opencode.cmd / opencode.exe）
  try {
    const whichCmd = process.platform === "win32" ? "where" : "which";
    const out = spawnSync(whichCmd, ["opencode"], { encoding: "utf8", windowsHide: true });
    const lines = String(out.stdout || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    // 优先 bin/opencode.exe（CLI 原生二进制，跳过同目录 GUI 版 OpenCode.exe）；
    // 其次 .cmd/.bat npm shim（可能指向不存在的 JS 入口）；再普通 .exe；最后兜底。
    const binExeRe = /bin[\\/]opencode\.exe$/i;
    const cmdRe = /\.(cmd|bat)$/i;
    const execRe = /\.exe$/i;
    const line =
      lines.find((s) => binExeRe.test(s)) ||
      lines.find((s) => cmdRe.test(s)) ||
      lines.find((s) => execRe.test(s)) ||
      lines[0];
    if (line) {
      // npm shim（.cmd/.bat）可能指向不存在的 JS 入口；
      // 从 shim 所在目录推导 bin/opencode.exe，存在则直接用原生二进制。
      if (cmdRe.test(line)) {
        const shimDir = path.dirname(line);
        const directExe = path.join(shimDir, "node_modules", "opencode-ai", "bin", "opencode.exe");
        if (fs.existsSync(directExe)) {
          resolvedOpencodeCmd = { command: directExe, shell: false, source: "shim-dir-exe" };
          return resolvedOpencodeCmd;
        }
      }
      const shell =
        /\.(cmd|bat)$/i.test(line) ||
        (process.platform === "win32" && !/\.exe$/i.test(line));
      resolvedOpencodeCmd = { command: line, shell, source: "PATH" };
      return resolvedOpencodeCmd;
    }
  } catch {
    /* PATH 解析失败则继续扫描 */
  }

  // 2) 标准 npm 全局布局扫描（Windows 主路径 + 通用 node_modules 布局）
  const rel = ["node_modules", "opencode-ai", "bin", `opencode${process.platform === "win32" ? ".exe" : ""}`];
  const candidates = [];
  const add = (p) => {
    if (p) candidates.push(p);
  };
  const exeDir = process.execPath ? path.dirname(process.execPath) : null;
  if (exeDir) {
    add(path.join(exeDir, ...rel));
    add(path.join(exeDir, "..", ...rel));
    add(path.join(exeDir, "..", "..", ...rel));
  }
  if (process.platform === "win32") {
    if (process.env.APPDATA) {
      add(path.join(process.env.APPDATA, "npm", "opencode.cmd"));
      add(path.join(process.env.APPDATA, "npm", ...rel));
    }
    if (process.env.LOCALAPPDATA) {
      const nodeRoot = path.join(process.env.LOCALAPPDATA, "Programs", "nodejs");
      add(path.join(nodeRoot, ...rel));
      try {
        for (const d of fs.readdirSync(nodeRoot, { withFileTypes: true })) {
          if (d.isDirectory() && /^node-v/.test(d.name)) {
            add(path.join(nodeRoot, d.name, ...rel));
          }
        }
      } catch {
        /* 目录不存在则跳过 */
      }
    }
  }
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        resolvedOpencodeCmd = { command: p, shell: /\.(cmd|bat)$/i.test(p), source: "auto-locate" };
        console.log(`[bh-opencode-managed] auto-located opencode: ${p}`);
        return resolvedOpencodeCmd;
      }
    } catch {
      /* ignore */
    }
  }

  // 3) 全部落空：保留裸命令，交给 spawn 失败路径报错
  resolvedOpencodeCmd = { command: "opencode", shell: true, source: "fallback" };
  return resolvedOpencodeCmd;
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
  if (startInFlight) return startInFlight;
  const run = async () => {
    lastRoot = blendHeartRoot;
    registerShutdownHooks();
    ownerProcess = true;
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
    const bin = resolveOpencodeCommand();
    // 带空格的 .cmd/.bat 路径：shell:true 走 cmd.exe /c，必须加引号，否则 cmd 会在空格处截断
    // （如 D:\\Program File\\opencode\\opencode.cmd 会被当成 D:\\Program → 秒退）。
    const command = bin.shell && /\\s/.test(bin.command) ? `"${bin.command}"` : bin.command;
    const child = spawn(command, args, {
      cwd: blendHeartRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...prepareOpencodeEnvironment(blendHeartRoot), BH_OPENCODE_SERVER_URL: url },
      windowsHide: true,
      shell: bin.shell,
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
      managedState.lastError = "failed to spawn opencode (binary not found)";
      return {
        ok: false,
        state: getManagedOpencodeState(),
        probe: { ok: false, url, error: managedState.lastError },
      };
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
  };
  startInFlight = run();
  try {
    return await startInFlight;
  } finally {
    startInFlight = null;
  }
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
function buildProbeResult(blendHeartRoot, probe, status) {
  const st = getManagedOpencodeState();
  const link = readLinkState(blendHeartRoot);
  return {
    ...probe,
    url: probe.url || st?.url || null,
    port: st?.port ?? (Number(link.lastPort || 0) || null),
    managed: true,
    owned: true,
    pid: st?.pid ?? null,
    status,
    attempted: st?.attempted ?? true,
    startedAt: st?.startedAt ?? null,
    version: probe.version ?? null,
  };
}

/**
 * 探测失败后的自愈（限频）：先尝试接管 link lastPort 上的健康实例，
 * 无实例可接管再拉起新实例。健康检查/跑批闸门每分钟都可能触发，
 * 用 HEAL_COOLDOWN_MS 节流，避免失败状态下反复 spawn。
 * @param {string} blendHeartRoot
 * @param {{ startupTimeoutMs?: number }} [opts]
 */
async function recoverManagedOpencode(blendHeartRoot, opts = {}) {
  if (healMutex) return healMutex;
  healMutex = (async () => {
    try {
      // 接管探测不受节流限制（只读、代价低）：自愈拉起成功后，冷却期内也能立即识别新实例
      const adopt = await tryAdoptLinkOpencode(
        blendHeartRoot,
        Math.min(3000, Number(opts.startupTimeoutMs) || 3000),
      );
      if (adopt.adopted) {
        return { ok: true, adopted: true, state: getManagedOpencodeState(), probe: adopt.probe };
      }
      // 仅「拉起新实例」需要节流，避免失败状态下健康检查风暴
      if (Date.now() - lastHealAt < HEAL_COOLDOWN_MS) {
        return {
          ok: false,
          cooldown: true,
          error: "recent recovery attempt",
          state: getManagedOpencodeState(),
        };
      }
      if (!ownerProcess) {
        // 只读探测方（如 dev snapshot）：不拉起新实例，避免多进程重复托管
        return { ok: false, error: "managed opencode not started (read-only probe)" };
      }
      lastHealAt = Date.now();
      return await startManagedOpencode(blendHeartRoot, { startupTimeoutMs: opts.startupTimeoutMs });
    } finally {
      healMutex = null;
    }
  })();
  return healMutex;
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
  const url = getManagedOpencodeUrl();

  if (url) {
    const probe = await probeOpencodeHttp(url, { timeoutMs: Math.min(timeoutMs, 5000), verifyModel: true, modelTimeoutMs: Math.min(timeoutMs, 30000) });
    if (probe.ok && managedState) {
      managedState.status = "ready";
      managedState.lastError = null;
      return buildProbeResult(blendHeartRoot, probe, "ready");
    }
    if (managedState?.status === "starting") {
      // 启动流程仍在进行：交给启动流程（waitForHealthy 有超时兜底），探测不标记 down、不触发自愈，
      // 避免前端健康轮询与启动竞态，把刚拉起的实例误判为失败
      return buildProbeResult(
        blendHeartRoot,
        { ok: false, url, error: probe.error || "managed opencode starting" },
        "starting",
      );
    }
    // 心跳失败：清空盯死的进程内 URL，进入自愈流程（接管/拉起）
    const reason = probe.error || managedState?.lastError || "managed opencode down";
    markManagedDown(reason);
  }

  const recovered = await recoverManagedOpencode(blendHeartRoot, { startupTimeoutMs: timeoutMs });
  if (recovered.ok) {
    const st = getManagedOpencodeState();
    return buildProbeResult(blendHeartRoot, recovered.probe || { ok: true, url: st?.url }, "ready");
  }
  const st = getManagedOpencodeState();
  return buildProbeResult(
    blendHeartRoot,
    {
      ok: false,
      url: st?.url || null,
      error: recovered.error || st?.lastError || "managed opencode not started",
    },
    st?.status || "down",
  );
}
