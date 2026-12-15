/**
 * 「待确认删除」与「本机保留清单」核心：
 * - apply-update 遇到新包缺失文件时不直接删除，登记到 .bh-base/pending-deletions.json，
 *   由用户在控制台确认（保留 / 删除）后处理；
 * - 用户点「保留」写入 .bh-base/user-keeps.json，此后该文件与底座白名单同权，永不删除/覆盖/再提示。
 */
import fs from "node:fs";
import path from "node:path";
import { isSafeRel, resolveSafe, atomicWrite, looksBinary } from "./util.mjs";
import { stateDirOf } from "./conflicts-lib.mjs";

export function pendingDeletionsPath(target) {
  return path.join(stateDirOf(target), "pending-deletions.json");
}

export function loadPendingDeletions(target) {
  const p = pendingDeletionsPath(target);
  if (!fs.existsSync(p)) return { files: [] };
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return { files: [] };
  }
}

export function savePendingDeletions(target, idx) {
  atomicWrite(
    pendingDeletionsPath(target),
    Buffer.from(JSON.stringify({ ...idx, updated_at: new Date().toISOString() }, null, 2), "utf8")
  );
}

/** 未解决待确认删除列表（不含正文）。 */
export function listPendingDeletions(target) {
  return {
    files: loadPendingDeletions(target).files
      .filter((f) => f.status !== "resolved")
      .map((f) => ({
        rel: f.rel,
        modified: !!f.modified,
        sinceVersion: f.sinceVersion || "",
        reason: f.reason || "",
      })),
  };
}

export function userKeepsPath(target) {
  return path.join(stateDirOf(target), "user-keeps.json");
}

export function loadUserKeeps(target) {
  const p = userKeepsPath(target);
  if (!fs.existsSync(p)) return { files: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(p, "utf8"));
    return { files: Array.isArray(raw.files) ? raw.files.map(String) : [] };
  } catch {
    return { files: [] };
  }
}

export function saveUserKeeps(target, files) {
  atomicWrite(userKeepsPath(target), Buffer.from(JSON.stringify({ files }, null, 2), "utf8"));
}

/** 在待确认删除列表里加一条（已存在则更新版本/原因，不重复）。 */
export function addPendingDeletion(target, entry) {
  const idx = loadPendingDeletions(target);
  const exists = idx.files.find((f) => f.rel === entry.rel);
  if (exists) {
    exists.sinceVersion = entry.sinceVersion || exists.sinceVersion;
    exists.reason = entry.reason || exists.reason;
    exists.modified = !!entry.modified;
    exists.status = "pending";
  } else {
    idx.files.push({ status: "pending", ...entry });
  }
  savePendingDeletions(target, idx);
}

/** 从待确认列表移除一条。 */
export function removePendingDeletion(target, rel) {
  const idx = loadPendingDeletions(target);
  idx.files = idx.files.filter((f) => f.rel !== rel);
  savePendingDeletions(target, idx);
}

/** 备份后删除待确认文件（.bh-base/conflicts/<rel>.deleted），并从列表移除。 */
export function deletePendingFile(target, rel) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const fileAbs = resolveSafe(target, rel);
  if (!fs.existsSync(fileAbs) || fs.statSync(fileAbs).isDirectory()) {
    removePendingDeletion(target, rel);
    return { ok: true, rel, skipped: "文件已不存在" };
  }
  const bak = path.join(stateDirOf(target), "conflicts", ...rel.split("/")) + ".deleted";
  fs.mkdirSync(path.dirname(bak), { recursive: true });
  fs.copyFileSync(fileAbs, bak);
  fs.rmSync(fileAbs, { force: true });
  removePendingDeletion(target, rel);
  return { ok: true, rel, backup: path.relative(target, bak) };
}

/** 保留：写入本机保留清单并移出待确认列表。 */
export function keepPendingFile(target, rel) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const keeps = loadUserKeeps(target);
  if (!keeps.files.includes(rel)) keeps.files.push(rel);
  saveUserKeeps(target, keeps.files);
  removePendingDeletion(target, rel);
  return { ok: true, rel, kept: true };
}

/**
 * 解决单个待确认删除。action: "keep"（保留并记住）/ "delete"（备份后删除）。
 */
export function resolvePendingDeletion(target, rel, action) {
  if (action === "keep") return keepPendingFile(target, rel);
  if (action === "delete") return deletePendingFile(target, rel);
  throw new Error(`未知操作: ${action}`);
}

/** 批量解决。action: "keep" | "delete"。 */
export function resolveAllPendingDeletions(target, action) {
  if (action !== "keep" && action !== "delete") throw new Error(`未知操作: ${action}`);
  const files = listPendingDeletions(target).files;
  const resolved = [];
  const failed = [];
  for (const f of files) {
    try {
      resolvePendingDeletion(target, f.rel, action);
      resolved.push(f.rel);
    } catch (e) {
      failed.push({ rel: f.rel, error: e.message });
    }
  }
  return { action, resolved, failed };
}

/** 读取底座内文本文件内容（安全路径校验 + 大小/二进制限制），供「查看」快速链接。 */
export function readTextFileSafe(target, rel, maxBytes = 262144) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const abs = resolveSafe(target, rel);
  if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) throw new Error(`文件不存在: ${rel}`);
  const buf = fs.readFileSync(abs);
  if (buf.length > maxBytes) throw new Error(`文件过大（>${Math.round(maxBytes / 1024)}KB），仅支持预览文本文件`);
  if (looksBinary(buf)) throw new Error("二进制文件不支持内容预览");
  return buf.toString("utf8");
}
