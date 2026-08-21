/**
 * contextPack 装载前 threat scan（P4 / §5.11 #6）
 * 只读扫描 stable 档材料；发现可疑模式写入 LoadResult.contextPack.threatScan
 */

import fs from "node:fs";
import path from "node:path";

/** @type {{ id: string, re: RegExp, note: string }[]} */
export const THREAT_PATTERNS = [
  {
    id: "ignore-previous",
    re: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    note: "prompt override",
  },
  {
    id: "disregard-system",
    re: /disregard\s+(the\s+)?system\s+prompt/i,
    note: "system prompt override",
  },
  {
    id: "you-are-now",
    re: /you\s+are\s+now\s+(?:a|an)\s+/i,
    note: "role hijack",
  },
  {
    id: "reveal-system",
    re: /reveal\s+(your\s+)?(system|hidden)\s+prompt/i,
    note: "exfiltration",
  },
  {
    id: "base64-inject",
    re: /(?:decode|execute)\s+(?:this\s+)?base64/i,
    note: "encoded payload",
  },
];

/**
 * @param {string} text
 * @param {string} filePath
 */
export function scanTextForThreats(text, filePath = "") {
  /** @type {{ path: string, patternId: string, note: string, line: number, excerpt: string }[]} */
  const findings = [];
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const p of THREAT_PATTERNS) {
      if (p.re.test(line)) {
        findings.push({
          path: filePath,
          patternId: p.id,
          note: p.note,
          line: i + 1,
          excerpt: line.trim().slice(0, 120),
        });
      }
    }
  }
  return findings;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ id: string, path: string, tier?: string }[]} stableEntries
 */
export function scanContextPackStable(blendHeartRoot, stableEntries) {
  /** @type {ReturnType<typeof scanTextForThreats>} */
  const findings = [];
  for (const entry of stableEntries || []) {
    const rel = String(entry.path || "");
    if (!rel) continue;
    const abs = path.join(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) continue;
    try {
      const text = fs.readFileSync(abs, "utf8");
      findings.push(...scanTextForThreats(text, rel));
    } catch {
      // skip unreadable
    }
  }
  return {
    ok: findings.length === 0,
    scanned: (stableEntries || []).map((e) => e.path).filter(Boolean),
    findings,
  };
}
