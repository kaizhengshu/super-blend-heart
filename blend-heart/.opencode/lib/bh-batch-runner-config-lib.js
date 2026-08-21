/**
 * control/batch/runner.yaml — OpenCode / webhook 全局配置
 */
import fs from "node:fs";
import path from "node:path";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import { probeOpencodeHttp } from "../../tools/bh-batch-runner/opencode-probe-lib.mjs";

export const RUNNER_YAML_REL = "control/batch/runner.yaml";

/**
 * @param {string} blendHeartRoot
 */
export function runnerYamlPath(blendHeartRoot) {
  return path.join(blendHeartRoot, RUNNER_YAML_REL);
}

/**
 * @param {string} blendHeartRoot
 */
export function readRunnerConfig(blendHeartRoot) {
  const defaults = {
    runner_version: 1,
    opencode: {
      url: process.env.OPENCODE_SERVER_URL || "http://127.0.0.1:4096",
      startupTimeoutMs: 10000,
      pollIntervalMs: 2000,
      pollMaxMs: 600000,
      idleConfirmMs: 90000,
      completionMaxAsks: 3,
      completionUserPrompt: "",
    },
    webhook: {
      maxRetries: 3,
      retryDelayMs: 1000,
    },
  };
  const abs = runnerYamlPath(blendHeartRoot);
  if (!fs.existsSync(abs)) return defaults;
  try {
    const doc = parsePackYaml(fs.readFileSync(abs, "utf8"));
    return {
      ...defaults,
      ...doc,
      opencode: { ...defaults.opencode, ...(doc?.opencode || {}) },
      webhook: { ...defaults.webhook, ...(doc?.webhook || {}) },
    };
  } catch {
    return defaults;
  }
}

/**
 * 实连模式下 OpenCode 不可用则禁止一切跑批（stub 模式不受限）
 * @param {string} blendHeartRoot
 */
export async function checkBatchRunnerGate(blendHeartRoot) {
  if (isBatchStubMode()) {
    return { allowed: true, stub: true, opencode: null, reason: null, message: null };
  }
  const oc = await probeOpencode(blendHeartRoot);
  if (oc.ok) {
    return { allowed: true, stub: false, opencode: oc, reason: null, message: null };
  }
  const detail = oc.error ? `：${oc.error}` : "";
  const urlLabel = oc.url || "managed opencode";
  return {
    allowed: false,
    stub: false,
    opencode: oc,
    reason: "opencode_unavailable",
    message: `OpenCode 不可用（${urlLabel}${detail}），跑批已暂停`,
  };
}

/** 默认 stub；仅 BH_BATCH_STUB=0 时实连 OpenCode HTTP */
export function isBatchStubMode() {
  return process.env.BH_BATCH_STUB !== "0";
}

/**
 * @param {string} blendHeartRoot
 */
export async function probeOpencode(blendHeartRoot) {
  if (isBatchStubMode()) {
    const cfg = readRunnerConfig(blendHeartRoot);
    const base = String(cfg.opencode.url || "").replace(/\/$/, "");
    const timeoutMs = Number(cfg.opencode.startupTimeoutMs || 10000);
    return probeOpencodeHttp(base, { timeoutMs });
  }
  const { probeManagedOpencode } = await import(
    "../../tools/bh-batch-runner/opencode-managed-lib.mjs"
  );
  const cfg = readRunnerConfig(blendHeartRoot);
  const timeoutMs = Number(cfg.opencode.startupTimeoutMs || 10000);
  return probeManagedOpencode(blendHeartRoot, { startupTimeoutMs: timeoutMs });
}

/**
 * 实连模式下解析 OpenCode base URL（仅控制台托管实例）
 * @param {string} blendHeartRoot
 */
export async function resolveOpencodeBaseUrl(blendHeartRoot) {
  if (isBatchStubMode()) {
    const cfg = readRunnerConfig(blendHeartRoot);
    return String(cfg.opencode.url || "http://127.0.0.1:4096").replace(/\/$/, "");
  }
  const { getManagedOpencodeUrl, readOpencodeLinkState } = await import(
    "../../tools/bh-batch-runner/opencode-managed-lib.mjs"
  );
  const url = getManagedOpencodeUrl();
  if (url) return url.replace(/\/$/, "");
  // 托管场景：进程内 URL 缺失时复用 link lastPort（写即读），避免落回陈旧 4096
  const link = readOpencodeLinkState(blendHeartRoot);
  const lastPort = Number(link?.lastPort || 0);
  if (link?.enabled !== false && lastPort > 0) {
    return `http://127.0.0.1:${lastPort}`;
  }
  const cfg = readRunnerConfig(blendHeartRoot);
  return String(cfg.opencode.url || "").replace(/\/$/, "");
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} patch
 */
export function patchRunnerConfig(blendHeartRoot, patch) {
  const current = readRunnerConfig(blendHeartRoot);
  const ocPatch =
    patch.opencode && typeof patch.opencode === "object"
      ? /** @type {Record<string, unknown>} */ (patch.opencode)
      : patch;
  const next = {
    ...current,
    ...patch,
    opencode: { ...current.opencode, ...ocPatch },
    webhook: {
      ...current.webhook,
      ...(patch.webhook && typeof patch.webhook === "object" ? patch.webhook : {}),
    },
  };
  writeRunnerYaml(blendHeartRoot, next);
  return readRunnerConfig(blendHeartRoot);
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, any>} cfg
 */
function writeRunnerYaml(blendHeartRoot, cfg) {
  const oc = cfg.opencode || {};
  const wh = cfg.webhook || {};
  const lines = [
    "# control/batch/runner.yaml · Runner / OpenCode / webhook 全局",
    `runner_version: ${cfg.runner_version ?? 1}`,
    "",
    "opencode:",
    `  url: ${oc.url || "http://127.0.0.1:4096"}`,
  ];
  if (oc.mode) lines.push(`  mode: ${oc.mode}`);
  lines.push(`  startupTimeoutMs: ${Number(oc.startupTimeoutMs || 10000)}`);
  lines.push(`  pollIntervalMs: ${Number(oc.pollIntervalMs || 2000)}`);
  lines.push(`  pollMaxMs: ${Number(oc.pollMaxMs || 600000)}`);
  lines.push(`  idleConfirmMs: ${Number(oc.idleConfirmMs || 90000)}`);
  lines.push(`  completionMaxAsks: ${Number(oc.completionMaxAsks || 3)}`);
  const userPrompt = String(oc.completionUserPrompt || "").trim();
  if (userPrompt) {
    lines.push(`  completionUserPrompt: ${JSON.stringify(userPrompt)}`);
  }
  lines.push("");
  lines.push("webhook:");
  lines.push(`  maxRetries: ${Number(wh.maxRetries || 3)}`);
  lines.push(`  retryDelayMs: ${Number(wh.retryDelayMs || 1000)}`);
  lines.push("");
  const abs = runnerYamlPath(blendHeartRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, lines.join("\n"), "utf8");
}
