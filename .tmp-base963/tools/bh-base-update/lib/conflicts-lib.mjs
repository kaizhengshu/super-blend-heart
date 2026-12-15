/**
 * 冲突索引与解决核心：apply-update 写入 conflicts/index.json，控制台 API / 前端共用本库。
 */
import fs from "node:fs";
import path from "node:path";
import {
  isSafeRel,
  resolveSafe,
  atomicWrite,
  detectEol,
  splitLines,
  joinLines,
  looksBinary,
  sha256OfBuffer,
} from "./util.mjs";
import { diffHunks } from "./merge3.mjs";

/**
 * 整文件左右 diff：对比「本地版本」与「底座新版」逐行差异。
 * 返回行模型数组：{ t: "ctx"|"del"|"ins"|"mod", o: [行], th: [行] }
 *  o = 底座新版行（del/mod/ctx 有值），th = 本地行（ins/mod/ctx 有值）。
 */
/** 剔除整文件公共前后缀后仍超过该行数时放弃整文件对比（防 Myers O(ND)/O(D²) 内存失控）。 */
const SIDE_DIFF_MID_MAX = 2000;

export function buildSideDiff(oursText, theirsText) {
  const ours = splitLines(oursText || "");
  const theirs = splitLines(theirsText || "");
  // 先剔除整文件公共前缀/后缀，Myers 只比较中间差异段；
  // 剔除段仍按 ctx 行输出，行号/语义与原实现一致。
  let o0 = 0;
  let t0 = 0;
  let o1 = ours.length;
  let t1 = theirs.length;
  while (o0 < o1 && t0 < t1 && ours[o0] === theirs[t0]) {
    o0++;
    t0++;
  }
  while (o1 > o0 && t1 > t0 && ours[o1 - 1] === theirs[t1 - 1]) {
    o1--;
    t1--;
  }
  const midO = o1 - o0;
  const midT = t1 - t0;
  if (midO + midT > SIDE_DIFF_MID_MAX) return null; // 超出预算 → 调用方降级（冲突块视图）
  const hunks =
    midO === 0 && midT === 0
      ? []
      : diffHunks(ours.slice(o0, o1), theirs.slice(t0, t1)).map((h) => ({
          aStart: h.aStart + o0,
          aEnd: h.aEnd + o0,
          bStart: h.bStart + t0,
          bEnd: h.bEnd + t0,
        }));
  const rows = [];
  let oi = 0;
  let ti = 0;
  const pushCtx = (endO, endT) => {
    while (oi < endO && ti < endT) {
      rows.push({ t: "ctx", o: [ours[oi]], th: [theirs[ti]] });
      oi++;
      ti++;
    }
  };
  for (const h of hunks) {
    pushCtx(h.aStart, h.bStart);
    const op = ours.slice(h.aStart, h.aEnd);
    const tp = theirs.slice(h.bStart, h.bEnd);
    if (op.length === 0) rows.push({ t: "ins", o: [], th: tp });
    else if (tp.length === 0) rows.push({ t: "del", o: op, th: [] });
    else rows.push({ t: "mod", o: op, th: tp });
    oi = h.aEnd;
    ti = h.bEnd;
  }
  pushCtx(ours.length, theirs.length);
  return rows;
}

/** 底座运行时状态目录（新位置 .bh-base；旧位置 config/.bh-base 存在时自动迁移） */
export function stateDirOf(target) {
  const canonical = path.join(target, ".bh-base");
  const legacy = path.join(target, "config", ".bh-base");
  if (!fs.existsSync(canonical) && fs.existsSync(legacy)) {
    try {
      fs.mkdirSync(path.dirname(canonical), { recursive: true });
      fs.renameSync(legacy, canonical);
    } catch {
      /* 迁移失败则继续用新位置 */
    }
  }
  return canonical;
}

export function conflictsIndexPath(target) {
  return path.join(stateDirOf(target), "conflicts", "index.json");
}

export function loadConflictsIndex(target) {
  const p = conflictsIndexPath(target);
  if (!fs.existsSync(p)) return { files: [] };
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return { files: [] };
  }
}

export function saveConflictsIndex(target, idx) {
  atomicWrite(conflictsIndexPath(target), Buffer.from(JSON.stringify(idx, null, 2), "utf8"));
}

/** 未解决冲突列表（不含正文）。 */
export function listConflicts(target) {
  const idx = loadConflictsIndex(target);
  return {
    files: idx.files
      .filter((f) => f.status !== "resolved")
      .map((f) => ({
        rel: f.rel,
        kind: f.kind,
        message: f.message || "",
        regionCount: Array.isArray(f.regions) ? f.regions.length : 0,
        hasUpstreamNew: !!f.hasUpstreamNew,
      })),
  };
}

/** 单个冲突详情（正文 + 冲突块）。 */
export function getConflict(target, rel) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const idx = loadConflictsIndex(target);
  const rec = idx.files.find((f) => f.rel === rel);
  if (!rec) throw new Error(`冲突记录不存在: ${rel}`);
  const out = { rel: rec.rel, kind: rec.kind, status: rec.status, message: rec.message || "" };
  if (rec.kind === "text") {
    out.base = rec.base;
    out.ours = rec.ours;
    out.theirs = rec.theirs;
    out.regions = rec.regions || [];
    try {
      out.diff = buildSideDiff(rec.ours || "", rec.theirs || "");
    } catch {
      // 整文件对比失败/超预算 → null，前端回落冲突块视图，不阻塞详情加载
      out.diff = null;
    }
  } else {
    out.hasUpstreamNew = !!rec.hasUpstreamNew;
    const local = resolveSafe(target, rel);
    out.theirsIsCurrent = fs.existsSync(local);
    out.localPath = rel;
    out.oursPath = `.bh-base/conflicts/${rel}.new`;
    try {
      if (out.theirsIsCurrent && fs.statSync(local).isFile()) {
        Object.assign(out, describeManualFile(local, "local"));
      } else if (out.theirsIsCurrent) {
        out.localKind = "directory";
      } else {
        out.localKind = "missing";
      }
    } catch {
      // 读取本地预览失败（权限/占用/超长路径等）不阻塞详情，页面按无内容展示
      out.localKind = "unreadable";
    }
    if (out.hasUpstreamNew) {
      const neu = path.join(stateDirOf(target), "conflicts", ...rel.split("/")) + ".new";
      out.oursAvailable = fs.existsSync(neu);
      if (out.oursAvailable) {
        try {
          Object.assign(out, describeManualFile(neu, "ours"));
        } catch {
          out.oursContent = null;
        }
      }
    }
  }
  return out;
}

const MANUAL_TEXT_LIMIT = 1024 * 1024;
const MANUAL_READ_MAX = 32 * 1024 * 1024; // 超过该大小的手工冲突文件不再整读（防拖垮控制台）

/** 手工冲突侧内容描述：超大文件只给大小/类型，不整读、不预览。 */
function describeManualFile(abs, prefix) {
  const st = fs.statSync(abs);
  if (st.size > MANUAL_READ_MAX) {
    return {
      [`${prefix}Kind`]: "binary",
      [`${prefix}Size`]: st.size,
      [`${prefix}Sha256`]: null,
      [`${prefix}Truncated`]: false,
      [`${prefix}Content`]: null,
    };
  }
  return describeManualContent(fs.readFileSync(abs), prefix);
}

function describeManualContent(buf, prefix) {
  const binary = looksBinary(buf);
  const shown = binary ? Buffer.alloc(0) : buf.subarray(0, MANUAL_TEXT_LIMIT);
  return {
    [`${prefix}Kind`]: binary ? "binary" : "text",
    [`${prefix}Size`]: buf.length,
    [`${prefix}Sha256`]: sha256OfBuffer(buf),
    [`${prefix}Truncated`]: !binary && buf.length > MANUAL_TEXT_LIMIT,
    [`${prefix}Content`]: binary ? null : shown.toString("utf8"),
  };
}

function rebuildFromRegions(baseText, regions, choose) {
  const eol = detectEol(baseText);
  const lines = splitLines(baseText);
  const sorted = [...regions].sort((a, b) => b.baseStart - a.baseStart);
  for (const r of sorted) {
    const choice = choose(r);
    // 每侧按各自在 base 中的改动区间替换，避免两侧改动行数不一致时丢行
    let start;
    let end;
    let chosen;
    if (choice === "ours") {
      start = r.oursStart ?? r.baseStart;
      end = r.oursEnd ?? r.baseEnd;
      chosen = r.oursLines || [];
    } else if (choice === "theirs") {
      start = r.theirsStart ?? r.baseStart;
      end = r.theirsEnd ?? r.baseEnd;
      chosen = r.theirsLines || [];
    } else {
      start = r.baseStart;
      end = r.baseEnd;
      chosen = [...(r.oursLines || []), ...(r.theirsLines || [])];
    }
    lines.splice(start, end - start, ...chosen);
  }
  return joinLines(lines, eol);
}

/**
 * 解决冲突。
 * mode: ours（采用新版底座）/ theirs（保留本地）/ both（两者都要）/ mixed（按 regions 选择）/ custom（整文件内容）/ keep-current（标记已解决，不改文件）
 */
export function resolveConflict(target, rel, payload = {}) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const idx = loadConflictsIndex(target);
  const rec = idx.files.find((f) => f.rel === rel);
  if (!rec) throw new Error(`冲突记录不存在: ${rel}`);
  const mode = payload.mode || "keep-current";
  const fileAbs = resolveSafe(target, rel);
  const conflictsDir = path.join(stateDirOf(target), "conflicts");

  if (rec.kind === "text") {
    if (mode === "ours" || mode === "theirs" || mode === "both" || mode === "mixed") {
      const content = rebuildFromRegions(rec.base, rec.regions, (r) => {
        if (mode === "ours") return "ours";
        if (mode === "theirs") return "theirs";
        if (mode === "both") return "both";
        const i = rec.regions.indexOf(r);
        const choice = Array.isArray(payload.choices) ? payload.choices[i] : "both";
        if (choice === "ours") return "ours";
        if (choice === "theirs") return "theirs";
        return "both";
      });
      atomicWrite(fileAbs, Buffer.from(content, "utf8"));
    } else if (mode === "custom") {
      if (typeof payload.content !== "string") throw new Error("custom 模式需要 content");
      atomicWrite(fileAbs, Buffer.from(payload.content, "utf8"));
    } else if (mode !== "keep-current") {
      throw new Error(`未知模式: ${mode}`);
    }
  } else {
    if (mode === "ours") {
      if (!rec.hasUpstreamNew) throw new Error("该冲突没有新版底座内容可采用");
      const neu = path.join(conflictsDir, ...rel.split("/")) + ".new";
      if (!fs.existsSync(neu)) throw new Error("新版底座内容缺失（conflicts/<rel>.new）");
      fs.mkdirSync(path.dirname(fileAbs), { recursive: true });
      fs.copyFileSync(neu, fileAbs);
    } else if (mode !== "theirs" && mode !== "keep-current") {
      throw new Error("该冲突仅支持：保留本地 / 采用新版底座 / 标记已解决");
    }
  }

  rec.status = "resolved";
  rec.resolvedAt = new Date().toISOString();
  saveConflictsIndex(target, idx);
  return { ok: true, rel, status: "resolved", mode };
}

/**
 * 一键批量解决所有未解决冲突。
 * mode: ours（全部采用新版底座）/ theirs（全部保留本地）。
 * 个别无法按该模式解决的（如「上游已删除但本地修改」无新版可用的手工冲突）收集为 failed，不中断整体。
 */
export function resolveAllConflicts(target, mode) {
  if (mode !== "ours" && mode !== "theirs") throw new Error(`未知批量模式: ${mode}`);
  const idx = loadConflictsIndex(target);
  const unresolved = idx.files.filter((f) => f.status !== "resolved");
  const resolved = [];
  const failed = [];
  for (const rec of unresolved) {
    try {
      resolveConflict(target, rec.rel, { mode });
      resolved.push(rec.rel);
    } catch (e) {
      failed.push({ rel: rec.rel, error: e.message });
    }
  }
  return { mode, resolved, failed };
}
