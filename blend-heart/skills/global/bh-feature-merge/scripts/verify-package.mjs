#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SHA256_RE = /^[0-9a-f]{64}$/;
const ALLOWED_TOP_LEVEL = new Set(["MANIFEST.json", "合并说明.md"]);

/** 校验合并包的 MANIFEST.json 与包内文件是否一致。 */
export function verifyPackage(packageDir) {
  const errors = [];
  const root = path.resolve(packageDir);
  if (!existsSync(root) || !lstatSync(root).isDirectory()) {
    return { ok: false, errors: [`包目录不存在: ${root}`], counts: null };
  }
  const manifestPath = path.join(root, "MANIFEST.json");
  if (!existsSync(manifestPath)) {
    return { ok: false, errors: ["缺少 MANIFEST.json"], counts: null };
  }

  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return { ok: false, errors: [`MANIFEST.json 解析失败: ${error.message}`], counts: null };
  }
  if (!manifest || typeof manifest !== "object" || !Array.isArray(manifest.files)) {
    return { ok: false, errors: ["MANIFEST.json 缺 files 数组"], counts: null };
  }

  const listed = new Map();
  manifest.files.forEach((entry, index) => {
    const label = `files[${index}]`;
    if (!entry || typeof entry !== "object") {
      errors.push(`${label}: 条目不是对象`);
      return;
    }
    if (typeof entry.rel !== "string" || !entry.rel) {
      errors.push(`${label}: 缺 rel`);
      return;
    }
    const rel = entry.rel;
    if (rel.includes("\\")) errors.push(`${label}: 路径请使用 /（${rel}）`);
    if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes("..")) {
      errors.push(`${label}: 非法相对路径（${rel}）`);
      return;
    }
    const normalized = rel.replace(/\\/g, "/");
    if (listed.has(normalized)) {
      errors.push(`${label}: 重复条目（${rel}）`);
      return;
    }
    listed.set(normalized, entry);

    if (typeof entry.group !== "string" || !entry.group) errors.push(`${label}: 缺 group（${rel}）`);
    if (typeof entry.status !== "string" || !entry.status) errors.push(`${label}: 缺 status（${rel}）`);

    const abs = path.join(root, ...normalized.split("/"));
    if (!existsSync(abs)) {
      errors.push(`${label}: 文件不存在（${rel}）`);
      return;
    }
    const stat = lstatSync(abs);
    if (!stat.isFile()) {
      errors.push(`${label}: 不是普通文件（${rel}）`);
      return;
    }
    const actualSha = createHash("sha256").update(readFileSync(abs)).digest("hex");
    if (!Number.isInteger(entry.bytes) || entry.bytes !== stat.size) {
      errors.push(`${label}: bytes 不符（${rel}）：MANIFEST=${entry.bytes}，实际=${stat.size}`);
    }
    if (typeof entry.sha256 !== "string" || !SHA256_RE.test(entry.sha256)) {
      errors.push(`${label}: sha256 缺失或格式不对（${rel}）`);
    } else if (entry.sha256 !== actualSha) {
      errors.push(`${label}: sha256 不符（${rel}）：MANIFEST=${entry.sha256}，实际=${actualSha}`);
    }
  });

  const groupA = manifest.files.filter((entry) => entry?.group === "A").length;
  const groupB = manifest.files.filter((entry) => entry?.group === "B").length;
  const total = manifest.files.length;
  if (!manifest.counts || typeof manifest.counts !== "object") {
    errors.push("缺 counts");
  } else {
    if (manifest.counts.groupA !== groupA) {
      errors.push(`counts.groupA 不符：MANIFEST=${manifest.counts.groupA}，实际=${groupA}`);
    }
    if (manifest.counts.groupB !== groupB) {
      errors.push(`counts.groupB 不符：MANIFEST=${manifest.counts.groupB}，实际=${groupB}`);
    }
    if (manifest.counts.total !== total) {
      errors.push(`counts.total 不符：MANIFEST=${manifest.counts.total}，实际=${total}`);
    }
  }

  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const abs = path.join(dir, name);
      const stat = lstatSync(abs);
      if (stat.isDirectory()) {
        walk(abs);
        continue;
      }
      const rel = path.relative(root, abs).split(path.sep).join("/");
      if (ALLOWED_TOP_LEVEL.has(rel)) continue;
      if (!listed.has(rel)) errors.push(`未登记文件: ${rel}`);
    }
  };
  walk(root);

  return { ok: errors.length === 0, errors, counts: { groupA, groupB, total } };
}

function main() {
  const dir = process.argv[2];
  if (!dir) {
    console.error("用法: node verify-package.mjs <合并包目录>");
    process.exit(2);
  }
  const result = verifyPackage(dir);
  if (result.ok) {
    console.log(
      `OK ${path.resolve(dir)}：A 组 ${result.counts.groupA} 个 / B 组 ${result.counts.groupB} 个 / 共 ${result.counts.total} 个文件（含辅助）`,
    );
    process.exit(0);
  }
  console.error(`校验失败：${result.errors.length} 个问题`);
  for (const error of result.errors) console.error(`- ${error}`);
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
