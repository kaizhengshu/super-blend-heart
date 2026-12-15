/**
 * bh-continuation-lib.js — 弱催办策略解析（跨 Pack 共用）
 *
 * 合并：defaults ＜ control/continuation/continuation.yaml ＜ packs/<id>/continuation.yaml（白名单）
 * Pack 仅可覆盖：nudge.message / nudge.agent
 *
 * 开关：platform.effective.weak_continuation（registry default ⊕ Pack 挂载）
 */

import fs from "node:fs";
import path from "node:path";
import { loadYaml } from "./bh-pack-mount-lib.js";

export const CONTINUATION_VERSION = 1;
export const NUDGE_MARKER = "[bh-weak-continuation]";

/** 本机主策略（推荐） */
export const CONTROL_CONTINUATION_REL =
  "control/continuation/continuation.yaml";
/** 短暂兼容：曾用 policy.yaml / default.yaml */
export const CONTROL_CONTINUATION_POLICY_REL =
  "control/continuation/policy.yaml";
export const CONTROL_CONTINUATION_DEFAULT_REL =
  "control/continuation/default.yaml";
/** 根目录旧路径 */
export const CONTROL_CONTINUATION_LEGACY_REL = "control/continuation.yaml";
export const PACK_CONTINUATION_REL = (packId) =>
  `packs/${packId}/continuation.yaml`;

/** Pack 覆盖白名单（点路径） */
export const PACK_OVERLAY_KEYS = new Set(["nudge.message", "nudge.agent"]);

export const DEFAULT_CONTINUATION = Object.freeze({
  continuation_version: CONTINUATION_VERSION,
  max_nudges_per_session: 10,
  cooldown_ms: 45_000,
  idle_debounce_ms: 500,
  incomplete: Object.freeze({ kind: "open_todos" }),
  nudge: Object.freeze({
    message: `${NUDGE_MARKER} 还有未完成待办，请继续推进。`,
    agent: null,
  }),
  clear_on_user_message: true,
});

/**
 * @param {any} doc
 * @param {string[]} warnings
 */
function normalizeIncomplete(doc, warnings) {
  if (doc == null || doc.incomplete === undefined || doc.incomplete === null) {
    return { kind: "open_todos" };
  }
  const raw = doc.incomplete;
  if (typeof raw !== "object") {
    warnings.push("incomplete: invalid shape — using open_todos");
    return { kind: "open_todos" };
  }
  const kind = String(raw.kind || "open_todos").trim();
  if (kind === "none" || kind === "open_todos") return { kind };
  warnings.push(`incomplete.kind=${kind} unsupported — using open_todos`);
  return { kind: "open_todos" };
}

/**
 * @param {any} doc
 * @param {string[]} warnings
 */
function normalizeControlDoc(doc, warnings) {
  if (!doc || typeof doc !== "object") {
    return structuredClone(DEFAULT_CONTINUATION);
  }
  const ver = Number(doc.continuation_version ?? CONTINUATION_VERSION);
  if (ver !== CONTINUATION_VERSION) {
    warnings.push(`unsupported continuation_version=${ver}`);
  }
  const incomplete = normalizeIncomplete(doc, warnings);
  const nudgeIn = doc.nudge && typeof doc.nudge === "object" ? doc.nudge : {};
  let message =
    nudgeIn.message != null
      ? String(nudgeIn.message).trim()
      : DEFAULT_CONTINUATION.nudge.message;
  if (!message) message = DEFAULT_CONTINUATION.nudge.message;
  if (!message.includes(NUDGE_MARKER)) {
    message = `${NUDGE_MARKER}\n${message}`;
  }
  const agent =
    nudgeIn.agent == null || nudgeIn.agent === ""
      ? null
      : String(nudgeIn.agent);

  if (doc.enabled !== undefined) {
    warnings.push(
      "continuation.yaml: ignoring removed key \"enabled\" — use system-capabilities weak_continuation",
    );
  }

  return {
    continuation_version: CONTINUATION_VERSION,
    max_nudges_per_session: Math.max(
      0,
      Number(
        doc.max_nudges_per_session ??
          DEFAULT_CONTINUATION.max_nudges_per_session,
      ) || DEFAULT_CONTINUATION.max_nudges_per_session,
    ),
    cooldown_ms: Math.max(
      0,
      Number(doc.cooldown_ms ?? DEFAULT_CONTINUATION.cooldown_ms) ||
        DEFAULT_CONTINUATION.cooldown_ms,
    ),
    idle_debounce_ms: Math.max(
      0,
      Number(doc.idle_debounce_ms ?? DEFAULT_CONTINUATION.idle_debounce_ms) ||
        DEFAULT_CONTINUATION.idle_debounce_ms,
    ),
    incomplete,
    nudge: { message, agent },
    clear_on_user_message: doc.clear_on_user_message !== false,
  };
}

/**
 * 从 Pack 覆盖里只取白名单字段；其它键 warn 后忽略。
 * @param {any} doc
 * @param {string[]} warnings
 */
function extractPackOverlay(doc, warnings) {
  /** @type {{ message?: string, agent?: string|null }} */
  const nudge = {};
  if (!doc || typeof doc !== "object") return { nudge };

  for (const key of Object.keys(doc)) {
    if (key === "continuation_version" || key === "nudge") continue;
    warnings.push(
      `pack continuation.yaml: ignoring non-whitelist key "${key}"`,
    );
  }

  if (doc.nudge != null && typeof doc.nudge !== "object") {
    warnings.push("pack continuation.yaml: nudge must be object — ignored");
    return { nudge };
  }
  if (doc.nudge && typeof doc.nudge === "object") {
    for (const k of Object.keys(doc.nudge)) {
      const pathKey = `nudge.${k}`;
      if (!PACK_OVERLAY_KEYS.has(pathKey)) {
        warnings.push(
          `pack continuation.yaml: ignoring non-whitelist key "${pathKey}"`,
        );
        continue;
      }
      if (k === "message" && doc.nudge.message != null) {
        let message = String(doc.nudge.message).trim();
        if (message && !message.includes(NUDGE_MARKER)) {
          message = `${NUDGE_MARKER}\n${message}`;
        }
        if (message) nudge.message = message;
      }
      if (k === "agent") {
        nudge.agent =
          doc.nudge.agent == null || doc.nudge.agent === ""
            ? null
            : String(doc.nudge.agent);
      }
    }
  }
  return { nudge };
}

/**
 * @param {string} blendHeartRoot
 * @param {string|null|undefined} packId
 * @returns {{
 *   max_nudges_per_session: number,
 *   cooldown_ms: number,
 *   idle_debounce_ms: number,
 *   incomplete: { kind: string },
 *   nudge: { message: string, agent: string|null },
 *   clear_on_user_message: boolean,
 *   source: { control: string|null, pack: string|null },
 *   warnings: string[],
 *   controlMissing: boolean,
 * }}
 */
export function loadContinuationPolicy(blendHeartRoot, packId) {
  /** @type {string[]} */
  const warnings = [];
  const candidates = [
    CONTROL_CONTINUATION_REL,
    CONTROL_CONTINUATION_POLICY_REL,
    CONTROL_CONTINUATION_DEFAULT_REL,
    CONTROL_CONTINUATION_LEGACY_REL,
  ];
  let controlMissing = true;
  /** @type {string|null} */
  let controlRel = null;
  let base = structuredClone(DEFAULT_CONTINUATION);

  for (const rel of candidates) {
    const abs = path.join(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) continue;
    controlMissing = false;
    controlRel = rel;
    if (rel !== CONTROL_CONTINUATION_REL) {
      warnings.push(`using ${rel}; prefer ${CONTROL_CONTINUATION_REL}`);
    }
    const doc = loadYaml(abs) || {};
    base = normalizeControlDoc(doc, warnings);
    break;
  }

  let packRel = null;
  if (packId && packId !== "(guide)") {
    const rel = PACK_CONTINUATION_REL(packId);
    const packPath = path.join(blendHeartRoot, rel);
    if (fs.existsSync(packPath)) {
      packRel = rel;
      const overlay = extractPackOverlay(loadYaml(packPath) || {}, warnings);
      if (overlay.nudge.message != null) {
        base.nudge.message = overlay.nudge.message;
      }
      if (Object.prototype.hasOwnProperty.call(overlay.nudge, "agent")) {
        base.nudge.agent = overlay.nudge.agent;
      }
    }
  }

  return {
    ...base,
    source: {
      control: controlRel,
      pack: packRel,
    },
    warnings,
    controlMissing,
  };
}

/**
 * 文案是否为本系统 auto 催办（reset 必须忽略）。
 * @param {string} text
 */
export function isAutoNudgeText(text) {
  return String(text || "").includes(NUDGE_MARKER);
}

/**
 * @param {any} parts
 */
export function partsText(parts) {
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && (p.type === "text" || p.type == null))
    .map((p) => String(p.text || ""))
    .join("\n");
}

/**
 * OpenCode 会话 todo：pending / in_progress 视为未完成。
 * @param {any} client
 * @param {string} sessionID
 * @returns {Promise<boolean>}
 */
export async function sessionHasOpenTodos(client, sessionID) {
  if (!client?.session || !sessionID) return false;
  const todoFn = client.session.todo;
  if (typeof todoFn !== "function") return false;

  /** @type {any[]} */
  let todos = [];
  try {
    let res;
    try {
      res = await todoFn.call(client.session, { path: { id: sessionID } });
    } catch {
      res = await todoFn.call(client.session, { id: sessionID });
    }
    const raw = res?.data ?? res?.todos ?? res;
    if (Array.isArray(raw)) todos = raw;
    else if (raw && Array.isArray(raw.todos)) todos = raw.todos;
  } catch {
    return false;
  }

  return todos.some((t) => {
    const status = String(t?.status || "").toLowerCase();
    return status === "pending" || status === "in_progress" || status === "in-progress";
  });
}

/**
 * @param {any} client
 * @param {string} sessionID
 * @param {{ kind?: string }} incomplete
 * @returns {Promise<boolean>} true = 仍应催
 */
export async function isIncomplete(client, sessionID, incomplete) {
  const kind = String(incomplete?.kind || "open_todos");
  if (kind === "none") return true;
  if (kind === "open_todos") {
    return sessionHasOpenTodos(client, sessionID);
  }
  return false;
}
