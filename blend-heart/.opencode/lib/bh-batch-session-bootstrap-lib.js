/**
 * 跑批 session bootstrap — 与 welcome finalizeTopicWizard 对齐的 routed 态
 * 不写 pack-load.yaml；仅写 .opencode/bh-welcome-session.json（按 sessionId 隔离）
 */
import fs from "node:fs";
import path from "node:path";

/**
 * @param {string} blendHeartRoot
 */
function sessionStatePath(blendHeartRoot) {
  return path.join(blendHeartRoot, ".opencode/bh-welcome-session.json");
}

/**
 * @param {string} blendHeartRoot
 */
function loadSessionState(blendHeartRoot) {
  try {
    const j = JSON.parse(fs.readFileSync(sessionStatePath(blendHeartRoot), "utf8"));
    return j && typeof j === "object" ? j : { sessions: {} };
  } catch {
    return { sessions: {} };
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} sessionId
 * @param {{ agent: string, pack?: string|null, topicRel?: string|null, skillPaths?: string[] }} opts
 */
export function persistBatchRoutedSession(blendHeartRoot, sessionId, opts) {
  if (!blendHeartRoot || !sessionId || !opts.agent) return;
  const state = loadSessionState(blendHeartRoot);
  if (!state.sessions || typeof state.sessions !== "object") state.sessions = {};
  const prev = state.sessions[sessionId] || {};
  state.sessions[sessionId] = {
    agent: String(opts.agent),
    pack: Object.hasOwn(opts, "pack") ? String(opts.pack || "") || null : prev.pack || null,
    topic_rel:
      opts.topicRel != null
        ? String(opts.topicRel || "").trim() || null
        : prev.topic_rel || null,
    source: "batch",
    skill_paths: Array.isArray(opts.skillPaths) ? opts.skillPaths.map(String) : [],
    ...(Array.isArray(opts.skillPins)&&opts.skillPins.length?{skill_pins:opts.skillPins}:{}),
    at: new Date().toISOString(),
  };
  try {
    fs.mkdirSync(path.dirname(sessionStatePath(blendHeartRoot)), { recursive: true });
    fs.writeFileSync(
      sessionStatePath(blendHeartRoot),
      `${JSON.stringify(state, null, 2)}\n`,
      "utf8",
    );
  } catch {
    // ignore
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} sessionId
 * @param {{ agentId: string, packId?: string|null, topicDir?: string|null, skillPaths?: string[], log?: (s: string) => void }} opts
 */
export function bootstrapRoutedSession(blendHeartRoot, sessionId, opts) {
  const topicRel =
    opts.topicDir != null
      ? String(opts.topicDir).replace(/\\/g, "/").trim() || null
      : null;
  persistBatchRoutedSession(blendHeartRoot, sessionId, {
    agent: opts.agentId,
    pack: opts.packId ?? null,
    topicRel,
    skillPaths: opts.skillPaths,
    skillPins: opts.skillPins,
  });
  opts.log?.(
    `会话已就绪：${opts.agentId}${opts.packId ? ` · Pack ${opts.packId}` : ""}${topicRel ? ` · 题 ${topicRel}` : ""}`,
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {string} sessionId
 */
export function isBatchSessionRouted(blendHeartRoot, sessionId) {
  if (!sessionId) return false;
  try {
    const meta = loadSessionState(blendHeartRoot).sessions?.[sessionId];
    return Boolean(String(meta?.agent || "").trim());
  } catch {
    return false;
  }
}
