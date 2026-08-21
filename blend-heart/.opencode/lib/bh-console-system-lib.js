/**
 * 控制台系统信息 — 版本 · 路径 · bh-doctor
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * @param {string} blendHeartRoot
 */
export function readConsoleVersion(blendHeartRoot) {
  const pkgPath = path.join(blendHeartRoot, "bh-web/package.json");
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return { name: pkg.name || "bh-web", version: pkg.version || "0.0.0" };
  } catch {
    return { name: "bh-web", version: "0.0.0" };
  }
}

/**
 * @param {string} blendHeartRoot
 */
export function buildSystemInfo(blendHeartRoot) {
  const version = readConsoleVersion(blendHeartRoot);
  let packCount = 0;
  const packsYaml = path.join(blendHeartRoot, "registry/packs.yaml");
  if (fs.existsSync(packsYaml)) {
    const text = fs.readFileSync(packsYaml, "utf8");
    packCount = (text.match(/^\s{2}\w[\w-]*:/gm) || []).length;
  }

  const designDocsRoot = path.resolve(blendHeartRoot, "../design-docs");
  return {
    blendHeartRoot: path.resolve(blendHeartRoot),
    designDocsRoot: fs.existsSync(designDocsRoot) ? designDocsRoot : null,
    console: version,
    packCount,
    nodeVersion: process.version,
  };
}

/**
 * @param {string} blendHeartRoot
 */
export function runDoctorJson(blendHeartRoot) {
  const doctorScript = path.join(blendHeartRoot, "tools/bh-doctor/index.mjs");
  const result = spawnSync(process.execPath, [doctorScript, "--json"], {
    cwd: blendHeartRoot,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  /** @type {{ ok?: boolean, exit?: number, errors?: string[], warns?: string[], oks?: string[] }} */
  let parsed = {};
  try {
    parsed = JSON.parse(result.stdout || "{}");
  } catch {
    parsed = {
      ok: false,
      exit: result.status ?? 1,
      errors: [result.stderr?.trim() || "doctor_json_parse_failed"],
      warns: [],
      oks: [],
    };
  }

  return {
    ...parsed,
    exit: result.status ?? parsed.exit ?? 1,
    ok: parsed.ok ?? result.status === 0,
  };
}
