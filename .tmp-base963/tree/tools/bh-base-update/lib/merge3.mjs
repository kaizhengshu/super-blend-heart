/**
 * 行级三方合并（diff3）：Myers diff + 标准三路合并。
 * 冲突标记：<<<<<<< 本地 / ======= / >>>>>>> 底座新版
 */
import { looksBinary, decodeText, detectEol, splitLines, joinLines } from "./util.mjs";

export const CONFLICT_BEGIN = "<<<<<<< 本地";
export const CONFLICT_MID = "=======";
export const CONFLICT_END = ">>>>>>> 底座新版";

/** Myers O(ND) diff，返回 {op:'eq'|'del'|'ins', aIdx?, bIdx?} 编辑序列。 */
export function myersDiff(a, b) {
  const max = a.length + b.length;
  const trace = [];
  let finishD = -1;
  outer: for (let d = 0; d <= max; d++) {
    const v = new Map();
    trace.push(v);
    const prev = d > 0 ? trace[d - 1] : null;
    for (let k = -d; k <= d; k += 2) {
      let x;
      let prevK;
      if (k === -d || (k !== d && (prev?.get(k - 1)?.x ?? -1) < (prev?.get(k + 1)?.x ?? -1))) {
        prevK = k + 1;
        x = prev?.get(prevK)?.x ?? 0;
      } else {
        prevK = k - 1;
        x = (prev?.get(prevK)?.x ?? 0) + 1;
      }
      let y = x - k;
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++;
        y++;
      }
      v.set(k, { x, y, prevK });
      if (x >= a.length && y >= b.length) {
        finishD = d;
        break outer;
      }
    }
  }
  if (finishD < 0) throw new Error("diff 失败");

  const ops = [];
  let x = a.length;
  let y = b.length;
  for (let d = finishD; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    const cur = v.get(k);
    if (!cur) throw new Error("diff 回溯失败");
    const prevK = cur.prevK;
    const prevX = d > 0 ? trace[d - 1].get(prevK)?.x ?? 0 : 0;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push({ op: "eq", aIdx: x - 1, bIdx: y - 1 });
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) {
        ops.push({ op: "ins", bIdx: y - 1 });
        y--;
      } else {
        ops.push({ op: "del", aIdx: x - 1 });
        x--;
      }
    }
  }
  ops.reverse();
  return ops;
}

/** 将编辑序列折叠为 hunk 列表 {aStart,aEnd,bStart,bEnd}（a 为被删除区间，b 为替换区间；纯插入 aStart==aEnd）。 */
export function diffHunks(a, b) {
  const ops = myersDiff(a, b);
  const hunks = [];
  let cur = null;
  let ai = 0;
  let bi = 0;
  const flush = () => {
    if (cur) {
      hunks.push(cur);
      cur = null;
    }
  };
  for (const op of ops) {
    if (op.op === "eq") {
      flush();
      ai++;
      bi++;
    } else if (op.op === "del") {
      if (!cur) cur = { aStart: op.aIdx, aEnd: op.aIdx + 1, bStart: bi, bEnd: bi };
      else cur.aEnd = op.aIdx + 1;
      ai++;
    } else {
      if (!cur) cur = { aStart: ai, aEnd: ai, bStart: op.bIdx, bEnd: op.bIdx + 1 };
      else cur.bEnd = op.bIdx + 1;
      bi++;
    }
  }
  flush();
  return hunks;
}

function sameLines(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * 三方合并。base/ours/theirs 为行数组。
 * 返回 { merged: 行数组, conflicts: [{aStart,aEnd}] }。
 */
export function merge3(base, ours, theirs) {
  const diffO = diffHunks(base, ours);
  const diffT = diffHunks(base, theirs);
  const out = [];
  const conflicts = [];
  let io = 0;
  let it = 0;
  let pos = 0;
  const curO = () => (io < diffO.length ? diffO[io] : null);
  const curT = () => (it < diffT.length ? diffT[it] : null);

  while (pos < base.length || curO() || curT()) {
    const o = curO();
    const t = curT();
    const nextChange = Math.min(o ? o.aStart : base.length, t ? t.aStart : base.length);
    for (let i = pos; i < nextChange; i++) out.push(base[i]);
    if (nextChange >= base.length && !o && !t) break;

    const regions = [];
    let regionEnd = nextChange;
    if (o && o.aStart === nextChange) {
      regions.push({ side: "ours", h: o });
      regionEnd = Math.max(regionEnd, o.aEnd);
      io++;
    }
    if (t && t.aStart === nextChange) {
      regions.push({ side: "theirs", h: t });
      regionEnd = Math.max(regionEnd, t.aEnd);
      it++;
    }
    let absorbed = true;
    while (absorbed) {
      absorbed = false;
      const o2 = curO();
      const t2 = curT();
      if (o2 && o2.aStart < regionEnd) {
        regions.push({ side: "ours", h: o2 });
        regionEnd = Math.max(regionEnd, o2.aEnd);
        io++;
        absorbed = true;
      }
      if (t2 && t2.aStart < regionEnd) {
        regions.push({ side: "theirs", h: t2 });
        regionEnd = Math.max(regionEnd, t2.aEnd);
        it++;
        absorbed = true;
      }
    }

    const oursLines = regions.filter((r) => r.side === "ours").flatMap((r) => ours.slice(r.h.bStart, r.h.bEnd));
    const theirsLines = regions.filter((r) => r.side === "theirs").flatMap((r) => theirs.slice(r.h.bStart, r.h.bEnd));
    const hasOurs = regions.some((r) => r.side === "ours");
    const hasTheirs = regions.some((r) => r.side === "theirs");

    if (hasOurs && hasTheirs) {
      if (sameLines(oursLines, theirsLines)) {
        out.push(...oursLines);
      } else {
        const spanOf = (arr) =>
          arr.length
            ? { start: Math.min(...arr.map((r) => r.h.aStart)), end: Math.max(...arr.map((r) => r.h.aEnd)) }
            : null;
        const os = spanOf(regions.filter((r) => r.side === "ours"));
        const ts = spanOf(regions.filter((r) => r.side === "theirs"));
        conflicts.push({
          aStart: nextChange,
          aEnd: regionEnd,
          oursStart: os ? os.start : nextChange,
          oursEnd: os ? os.end : regionEnd,
          theirsStart: ts ? ts.start : nextChange,
          theirsEnd: ts ? ts.end : regionEnd,
          ours: [...oursLines],
          theirs: [...theirsLines],
        });
        out.push(CONFLICT_BEGIN, ...oursLines, CONFLICT_MID, ...theirsLines, CONFLICT_END);
      }
    } else if (hasOurs) {
      out.push(...oursLines);
    } else {
      out.push(...theirsLines);
    }
    pos = regionEnd;
  }
  return { merged: out, conflicts };
}

/**
 * 文件级合并入口。任一文件为二进制 → { binary: true }。
 * 返回 { binary:false, merged:string, conflicts:[...] }。
 */
export function mergeFile(baseBuf, oursBuf, theirsBuf) {
  if (looksBinary(baseBuf) || looksBinary(oursBuf) || looksBinary(theirsBuf)) {
    return { binary: true };
  }
  const baseText = decodeText(baseBuf);
  const oursText = decodeText(oursBuf);
  const theirsText = decodeText(theirsBuf);
  if (baseText === null || oursText === null || theirsText === null) return { binary: true };
  const eol = detectEol(baseText || theirsText || oursText);
  const r = merge3(splitLines(baseText), splitLines(oursText), splitLines(theirsText));
  return { binary: false, merged: joinLines(r.merged, eol), conflicts: r.conflicts };
}

/**
 * 定位 [bh-env-gate] begin ～ end 本机门禁块（含标记行；无则返回 null）。
 * 门禁内容由控制台按本机工具环境生成，属于机器私有，不参与上游合并。
 */
export function envGateBlock(text) {
  if (typeof text !== "string") return null;
  const m = text.match(/\[bh-env-gate\]\s*begin[\s\S]*?\[bh-env-gate\]\s*end/);
  return m ? { start: m.index, end: m.index + m[0].length, block: m[0] } : null;
}

/** 两文本是否仅门禁块内容不同（去掉各自门禁块后逐字符相等）。 */
export function envGateOnlyDiff(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const gateA = envGateBlock(a);
  const gateB = envGateBlock(b);
  if (!gateA && !gateB) return false;
  const norm = (t, g) => (g ? t.slice(0, g.start) + t.slice(g.end) : t);
  return norm(a, gateA) === norm(b, gateB);
}

/**
 * 尊重 [bh-env-gate] 本机门禁块的合并入口：
 * - base/ours 都含门禁块时，把新版底座门禁块替换为 base 门禁块后再三路合并，
 *   使上游门禁变化不覆盖本地、不产生冲突（本地门禁自动保留）；
 * - 若归一化后 ours == base（新旧上游差异仅落在门禁块内），返回 { envGateOnly: true }，
 *   调用方应「保留本地、静默跳过」，无需用户更新该文件。
 * 返回结构与 mergeFile 一致，另附 envGateOnly / envGateHandled。
 */
export function mergeFileWithEnvGate(baseBuf, oursBuf, theirsBuf) {
  const baseText = decodeText(baseBuf);
  const oursText = decodeText(oursBuf);
  const theirsText = decodeText(theirsBuf);
  if (baseText === null || oursText === null || theirsText === null) {
    return mergeFile(baseBuf, oursBuf, theirsBuf);
  }
  const baseGate = envGateBlock(baseText);
  const oursGate = envGateBlock(oursText);
  let oursNormText = oursText;
  if (baseGate && oursGate) {
    oursNormText = oursText.replace(oursGate.block, baseGate.block);
    if (oursNormText === baseText) {
      return { binary: false, merged: null, conflicts: [], envGateOnly: true, envGateHandled: true };
    }
  }
  const m = mergeFile(baseBuf, Buffer.from(oursNormText, "utf8"), theirsBuf);
  return { ...m, envGateOnly: false, envGateHandled: !!(baseGate && oursGate) };
}
