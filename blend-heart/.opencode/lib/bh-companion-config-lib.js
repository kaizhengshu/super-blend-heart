/**
 * companion.yaml 读写 — 融融功能权限
 */
import fs from "node:fs";
import path from "node:path";
import { ensureRongrongUserData } from "../../bh-agent/personal/user-storage.mjs";
import { parsePackYaml } from "./bh-pack-mount-lib.js";
import {
  DEFAULT_SUPERVISOR_INSTRUCTION,
  stripSupervisorSystemTail,
} from "./bh-supervisor-prompt-lib.js";

export { DEFAULT_SUPERVISOR_INSTRUCTION };

export const COMPANION_YAML_REL = "config/blend-heart/companion.yaml";

/**
 * @param {unknown} text
 */
/** 旧版整段默认（规则未拆分前）；剥壳后命中则收敛为新精简默认 */
const LEGACY_DEFAULT_INSTRUCTIONS = [
  "根据【执行 Agent 最新回复】，对照【本轮任务】做判断，推进任务做完。\n不要反问用户；不要加任务以外的事。吃不准就给可立刻执行的默认。",
];

export function normalizeSupervisorInstruction(text) {
  const t = stripSupervisorSystemTail(text).trim();
  if (!t) return DEFAULT_SUPERVISOR_INSTRUCTION;
  // 旧整段默认（含判断口径/action 规则）被剥壳后：命中旧默认原文，或只剩新默认首句，都收敛为精简默认
  if (LEGACY_DEFAULT_INSTRUCTIONS.includes(t)) return DEFAULT_SUPERVISOR_INSTRUCTION;
  if (
    DEFAULT_SUPERVISOR_INSTRUCTION.startsWith(t) &&
    t !== DEFAULT_SUPERVISOR_INSTRUCTION
  ) {
    return DEFAULT_SUPERVISOR_INSTRUCTION;
  }
  return t;
}

/**
 * @param {Record<string, any>} fn
 */
export function mergeMaxRounds(fn) {
  const a = Number(fn?.maxRounds ?? 5);
  const b = Number(fn?.maxClarifications ?? 0);
  const n = Math.max(a > 0 ? a : 5, b > 0 ? b : 0);
  return n > 0 ? n : 5;
}

/**
 * @param {string} blendHeartRoot
 */
export function companionYamlPath(blendHeartRoot) {
  ensureRongrongUserData(blendHeartRoot);
  return path.join(blendHeartRoot, COMPANION_YAML_REL);
}

/**
 * @param {number} indent
 * @param {string} key
 * @param {string} text
 */
function yamlBlockLines(indent, key, text) {
  const pad = " ".repeat(indent);
  const inner = " ".repeat(indent + 2);
  const body = String(text ?? "").replace(/\r\n/g, "\n");
  const lines = [`${pad}${key}: |`];
  const parts = body.split("\n");
  for (const line of parts) lines.push(`${inner}${line}`);
  return lines;
}

/**
 * @param {Record<string, unknown>} next
 */
function writeCompanionYaml(abs, next) {
  const lines = [
    "# 融融 companion 配置",
    `reportsDir: ${next.reportsDir}`,
    `dialogueDir: ${next.dialogueDir}`,
    `sessionState: ${next.sessionState}`,
    "",
    "functions:",
  ];
  for (const [fid, raw] of Object.entries(/** @type {Record<string, any>} */ (next.functions || {}))) {
    const fn = { ...(raw || {}) };
    delete fn.autonomy;
    delete fn.maxClarifications;
    fn.enabled = fn.enabled !== false;
    fn.instruction = normalizeSupervisorInstruction(fn.instruction);
    fn.maxRounds = mergeMaxRounds(fn);
    lines.push(`  ${fid}:`);
    lines.push(`    enabled: ${fn.enabled}`);
    lines.push(...yamlBlockLines(4, "instruction", fn.instruction));
    lines.push(`    maxRounds: ${fn.maxRounds}`);
  }
  fs.writeFileSync(abs, lines.join("\n") + "\n", "utf8");
}

/**
 * @param {string} blendHeartRoot
 */
export function readCompanionConfig(blendHeartRoot) {
  const abs = companionYamlPath(blendHeartRoot);
  const defaults = {
    reportsDir: "config/blend-heart/reports",
    dialogueDir: "config/blend-heart/dialogues",
    sessionState: "config/blend-heart/chat/session.json",
    functions: {
      batch_supervisor: {
        enabled: true,
        instruction: DEFAULT_SUPERVISOR_INSTRUCTION,
        maxRounds: 5,
      },
    },
  };
  if (!fs.existsSync(abs)) return defaults;
  try {
    const doc = parsePackYaml(fs.readFileSync(abs, "utf8"));
    const functions = { ...defaults.functions, ...(doc?.functions || {}) };
    for (const fn of Object.values(functions)) {
      if (fn && typeof fn === "object") {
        fn.maxRounds = mergeMaxRounds(fn);
        fn.instruction = normalizeSupervisorInstruction(fn.instruction);
        delete fn.maxClarifications;
        delete fn.autonomy;
      }
    }
    const out = {
      ...defaults,
      ...doc,
      functions,
    };
    delete out.tickMs;
    out.reportsDir = defaults.reportsDir;
    out.dialogueDir = defaults.dialogueDir;
    out.sessionState = defaults.sessionState;
    return out;
  } catch {
    return defaults;
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} patch
 */
export function patchCompanionConfig(blendHeartRoot, patch) {
  const current = readCompanionConfig(blendHeartRoot);
  const next = { ...current, ...patch };
  if (patch.functions && typeof patch.functions === "object") {
    next.functions = {
      ...current.functions,
      .../** @type {Record<string, unknown>} */ (patch.functions),
    };
    for (const [k, v] of Object.entries(/** @type {Record<string, any>} */ (patch.functions))) {
      if (v && typeof v === "object") {
        const merged = { ...current.functions?.[k], ...v };
        delete merged.autonomy;
        if (v.instruction != null) {
          merged.instruction = normalizeSupervisorInstruction(v.instruction);
        } else {
          merged.instruction = normalizeSupervisorInstruction(merged.instruction);
        }
        next.functions[k] = merged;
      }
    }
  }
  const abs = companionYamlPath(blendHeartRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  writeCompanionYaml(abs, next);
  return readCompanionConfig(blendHeartRoot);
}

/**
 * @param {Record<string, unknown>} companion
 * @param {string} functionId
 * @param {Record<string, unknown>} [jobSupervisor]
 */
export function loadFunctionConfig(companion, functionId, jobSupervisor = {}) {
  const base = /** @type {any} */ (companion.functions)?.[functionId];
  if (!base) {
    return {
      enabled: false,
      instruction: DEFAULT_SUPERVISOR_INSTRUCTION,
      maxRounds: 0,
    };
  }
  const js = /** @type {any} */ (jobSupervisor);
  return {
    ...base,
    ...jobSupervisor,
    maxRounds: mergeMaxRounds({ ...base, ...jobSupervisor }),
    instruction: normalizeSupervisorInstruction(js.instruction || base.instruction),
  };
}
