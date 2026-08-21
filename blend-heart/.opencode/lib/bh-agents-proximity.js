/**
 * agents-proximity.js — 邻近 AGENTS.md 注入
 *
 * 职责：
 *   在 read/edit/write 等工具触碰某文件后，沿目录向上找最近的 AGENTS.md，
 *   把内容截断后追加到 tool output，让模型看到「当前目录约定」。
 *
 * 规则：
 *   - 每个 session × 每个 AGENTS.md 路径只注入一次（内存 Set）
 *   - 跳过 blend-heart 根的 AGENTS.md（宿主上下文通常已带）
 *   - 向上最多 40 层，止于 blend-heart 的父目录（workspace 根）
 *   - jail：AGENTS.md 必须落在 parentRoot 或 blendHeartRoot 之下，防路径逃逸
 *   - 正文超过 6000 字符截断，避免撑爆 tool 输出
 *
 * 由 create-runtime 的 `tool.execute.after` 调用；session.deleted 时 clearSession。
 */

import fs from "node:fs";
import path from "node:path";

/** 注入块标题标记，便于人眼与测试识别 */
const INJECT_MARKER = "[bh-dev-runtime] 邻近 AGENTS.md";

/**
 * 从 filePath 所在目录向上找最近的 AGENTS.md。
 *
 * @param {string} filePath 刚被工具触及的文件路径
 * @param {{ stopAt?: string, skipFiles?: Set<string>|string[] }} [opts]
 *   stopAt — 到达该目录后停止（含该层）
 *   skipFiles — 命中这些绝对路径则跳过（继续往上）
 * @returns {string|null} AGENTS.md 绝对路径；找不到则 null
 */
export function findNearestAgentsMd(filePath, opts = {}) {
  let dir = path.dirname(path.resolve(String(filePath || "")));
  const stopAt = opts.stopAt ? path.resolve(opts.stopAt) : null;
  const skip = new Set(
    [...(opts.skipFiles || [])].map((p) => path.resolve(String(p))),
  );

  for (let i = 0; i < 40; i++) {
    const candidate = path.join(dir, "AGENTS.md");
    if (fs.existsSync(candidate) && !skip.has(path.resolve(candidate))) {
      return candidate;
    }
    if (stopAt && path.resolve(dir) === stopAt) break;
    const parent = path.dirname(dir);
    if (parent === dir) break; // 已到文件系统根
    dir = parent;
  }
  return null;
}

/**
 * 路径 jail：agentsPath 必须等于或位于某一 allowed root 之下。
 *
 * @param {string} agentsPath
 * @param {string[]} roots
 */
export function isUnderRoots(agentsPath, roots) {
  const abs = path.resolve(agentsPath);
  return roots.some((r) => {
    const root = path.resolve(r);
    return abs === root || abs.startsWith(root + path.sep);
  });
}

/**
 * @param {{ blendHeartRoot: string, enabled?: boolean }} opts
 */
export function createAgentsProximityInjector(opts) {
  const blendHeartRoot = path.resolve(opts.blendHeartRoot);
  const enabled = opts.enabled !== false;
  /** 宿主根 AGENTS：始终 skip，避免重复注入 */
  const rootAgents = path.join(blendHeartRoot, "AGENTS.md");
  /** 向上搜索上界：blend-heart 的父目录（通常是 monorepo / workspace 根） */
  const parentRoot = path.resolve(blendHeartRoot, "..");
  /** sessionID → 已注入过的 AGENTS.md 绝对路径集合 */
  /** @type {Map<string, Set<string>>} */
  const injectedBySession = new Map();

  /**
   * 处理一次文件触及：找邻近 AGENTS → jail → 去重 → 读文件 → 拼 snippet。
   *
   * @param {string} sessionID 无则用 "_" 桶（仍去重）
   * @param {string} filePath
   * @returns {{ injected: boolean, agentsPath?: string, snippet?: string }}
   */
  function processFilePath(sessionID, filePath) {
    if (!enabled || !filePath) return { injected: false };
    const agentsPath = findNearestAgentsMd(filePath, {
      stopAt: parentRoot,
      skipFiles: [rootAgents],
    });
    if (!agentsPath) return { injected: false };
    if (!isUnderRoots(agentsPath, [parentRoot, blendHeartRoot])) {
      return { injected: false };
    }

    const sid = String(sessionID || "_");
    let set = injectedBySession.get(sid);
    if (!set) {
      set = new Set();
      injectedBySession.set(sid, set);
    }
    const key = path.resolve(agentsPath);
    // 本会话已注入过该文件：返回 agentsPath 但不带 snippet
    if (set.has(key)) return { injected: false, agentsPath };

    let body = "";
    try {
      body = fs.readFileSync(agentsPath, "utf8");
    } catch {
      return { injected: false };
    }
    // keep injection small
    const truncated =
      body.length > 6000
        ? body.slice(0, 6000) + "\n…(truncated for proximity inject)"
        : body;
    const rel =
      path.relative(parentRoot, agentsPath).replace(/\\/g, "/") || agentsPath;
    const snippet = [
      "",
      `---`,
      `【blend-heart】已加载邻近 AGENTS.md`,
      `路径：\`${rel}\``,
      `${INJECT_MARKER}`,
      truncated.trim(),
      `---`,
      "",
    ].join("\n");

    set.add(key);
    return { injected: true, agentsPath, snippet, displayPath: rel };
  }

  /** 会话结束时清缓存，避免长期泄漏；新会话可重新注入 */
  function clearSession(sessionID) {
    if (sessionID) injectedBySession.delete(String(sessionID));
  }

  function dispose() {
    injectedBySession.clear();
  }

  return {
    processFilePath,
    clearSession,
    dispose,
    INJECT_MARKER,
    rootAgents,
  };
}

/**
 * 从 tool.execute 的 input/output 里抠出可能的文件系统路径。
 * 跳过含换行或过短的字符串，降低把标题误当路径的概率。
 *
 * @param {any} input
 * @param {any} output
 * @returns {string|null}
 */
export function extractToolFilePath(input, output) {
  const args = input?.args || input?.parameters || {};
  const candidates = [
    args.filePath,
    args.path,
    args.file,
    args.filepath,
    output?.title,
    output?.metadata?.filepath,
    output?.metadata?.filePath,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim() && !c.includes("\n")) {
      // skip obvious non-paths
      if (c.length < 2) continue;
      return c.trim();
    }
  }
  return null;
}
