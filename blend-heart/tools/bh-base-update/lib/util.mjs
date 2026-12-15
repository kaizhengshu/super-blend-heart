/**
 * bh-base-update 通用工具：路径安全 / 哈希 / 遍历 / 排除匹配 / 文本与原子写。
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function sha256OfBuffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function sha256OfFile(p) {
  return sha256OfBuffer(fs.readFileSync(p));
}

/** 相对路径必须是纯相对、无 .. / 空段 / 盘符 / 绝对前缀。 */
export function isSafeRel(rel) {
  if (typeof rel !== "string" || rel.length === 0) return false;
  if (rel.startsWith("/") || rel.startsWith("\\") || /^[a-zA-Z]:/.test(rel)) return false;
  const parts = rel.split(/[\\/]+/);
  if (parts.some((x) => x === "" || x === "." || x === "..")) return false;
  return true;
}

/** 解析并校验目标路径仍在 root 内。 */
export function resolveSafe(root, rel) {
  if (!isSafeRel(rel)) throw new Error(`不安全路径: ${rel}`);
  const base = path.resolve(root);
  const abs = path.resolve(base, ...rel.split("/"));
  if (abs !== base && !abs.startsWith(base + path.sep)) {
    throw new Error(`路径越界: ${rel}`);
  }
  return abs;
}

/** 递归遍历普通文件（跳过符号链接/junction），返回 / 分隔的相对路径。 */
export function walkFiles(root, { skipDirNames = new Set() } = {}) {
  const out = [];
  function rec(dir, prefix) {
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      if (it.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.isDirectory()) {
        if (skipDirNames.has(it.name)) continue;
        rec(path.join(dir, it.name), rel);
      } else if (it.isFile()) {
        out.push(rel);
      }
    }
  }
  rec(root, "");
  return out;
}

function toRegex(p) {
  let re = "^";
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "*" && p[i + 1] === "*") {
      i++;
      if (p[i + 1] === "/") { re += "(?:.*/)?"; i++; }
      else re += ".*";
    }
    else if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else re += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  re += "$";
  return new RegExp(re);
}

export function globMatch(rel, pat) {
  let p = pat;
  const isDir = p.endsWith("/");
  if (isDir) p = p.slice(0, -1);
  if (p === "") return false;
  if (rel === p || (isDir && rel.startsWith(p + "/"))) return true;
  if (isDir && /[*?]/.test(p)) {
    const parts = rel.split("/");
    for (let i = 1; i <= parts.length; i++) {
      if (toRegex(p).test(parts.slice(0, i).join("/"))) return true;
    }
  }
  if (p.startsWith("**/")) {
    const sub = p.slice(3);
    if (globMatch(rel, sub)) return true;
  }
  return toRegex(p).test(rel);
}

/** 按 gitignore 风格逐条判定：! 开头反剔除。 */
export function matchExcludes(rel, patterns) {
  let excluded = false;
  for (const raw of patterns) {
    const negate = raw.startsWith("!");
    const pat = negate ? raw.slice(1) : raw;
    if (pat && globMatch(rel, pat)) excluded = !negate;
  }
  return excluded;
}

export function looksBinary(buf) {
  return buf.subarray(0, 8192).includes(0);
}

export function decodeText(buf) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

export function detectEol(text) {
  const m = text.match(/\r\n|\r|\n/);
  return m ? m[0] : "\n";
}

export function splitLines(text) {
  return text.split(/\r\n|\r|\n/);
}

export function joinLines(lines, eol) {
  return lines.join(eol);
}

export function atomicWrite(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, buf);
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
