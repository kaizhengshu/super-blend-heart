/**
 * Pack artifact-seed.yaml engine (generic; no pack-name branches).
 * Compat: also reads legacy topic-init.yaml / topic_init_version / bh-topic-init anchors.
 */

import fs from "node:fs";
import path from "node:path";
import { loadYaml } from "./bh-pack-mount-lib.js";

/**
 * @param {Record<string, string>} vars
 * @param {string} text
 */
function applyPlaceholders(text, vars) {
  let out = String(text ?? "");
  for (const [key, val] of Object.entries(vars)) {
    out = out.replaceAll(`{{${key}}}`, val);
  }
  return out;
}

/**
 * Resolve pack seed config path: prefer artifact-seed.yaml, else topic-init.yaml.
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @returns {string|null}
 */
export function resolvePackArtifactSeedPath(blendHeartRoot, packId) {
  const dir = path.join(blendHeartRoot, "packs", packId);
  const preferred = path.join(dir, "artifact-seed.yaml");
  if (fs.existsSync(preferred)) return preferred;
  const legacy = path.join(dir, "topic-init.yaml");
  if (fs.existsSync(legacy)) return legacy;
  return null;
}

/**
 * @param {Record<string, any>} config
 * @returns {number|undefined}
 */
function readSeedVersion(config) {
  if (config.artifact_seed_version != null) return config.artifact_seed_version;
  if (config.topic_init_version != null) return config.topic_init_version;
  return undefined;
}

/**
 * Normalize inject_blocks anchors: accept both new and legacy markers in yaml.
 * Also try legacy markers when looking up in file if new ones missing (handled at inject time).
 * @param {{ start?: string, end?: string }} block
 */
function normalizeAnchors(block) {
  let start = String(block.start || "");
  let end = String(block.end || "");
  return { start, end };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} topicDir
 * @param {Record<string, any>} meta
 * @param {{ system_ids?: string[] }} [opts]
 * @returns {{ seeded: string[], warnings: string[] }}
 */
export function runPackArtifactSeed(blendHeartRoot, packId, topicDir, meta, opts = {}) {
  const configPath = resolvePackArtifactSeedPath(blendHeartRoot, packId);
  if (!configPath) return { seeded: [], warnings: [] };

  const config = loadYaml(configPath);
  if (!config) return { seeded: [], warnings: [] };

  const version = readSeedVersion(config);
  if (version !== 1) {
    throw new Error(
      `artifact_seed_version/topic_init_version must be 1, got ${String(version)}`,
    );
  }

  const system_ids = Array.isArray(opts.system_ids)
    ? opts.system_ids.map(String)
    : Array.isArray(meta.system_ids)
      ? meta.system_ids.map(String)
      : [];

  const templatesDir = path.join(
    blendHeartRoot,
    "packs",
    packId,
    String(config.templates_dir || "_template"),
  );

  /** @type {string[]} */
  const seeded = [];
  /** @type {string[]} */
  const warnings = [];

  const baseVars = {
    topic: String(meta.topic || ""),
    pack_id: String(meta.pack_id || packId),
    task_id: String(meta.task_id || ""),
  };

  /**
   * @param {{ from?: string, to?: string, merge_status?: boolean }} item
   */
  function processOnceItem(item) {
    const from = String(item.from || "").trim();
    const toRel = String(item.to || "").trim();
    if (!from || !toRel) {
      warnings.push("once item missing from/to");
      return;
    }

    const srcPath = path.join(templatesDir, from);
    const destPath = path.join(topicDir, toRel);
    const destRel = toRel.replace(/\\/g, "/");

    if (fs.existsSync(destPath)) return;

    if (!fs.existsSync(srcPath)) {
      warnings.push(`missing template: ${from}`);
      return;
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    if (item.merge_status) {
      let status = {};
      try {
        status = JSON.parse(fs.readFileSync(srcPath, "utf8"));
      } catch {
        status = {};
      }
      status.pack_id = baseVars.pack_id;
      status.topic = baseVars.topic;
      status.task_id = baseVars.task_id;
      if (system_ids.length) {
        status.systems = system_ids;
        status.active_system = system_ids[0];
      }
      fs.writeFileSync(destPath, JSON.stringify(status, null, 2) + "\n", "utf8");
    } else {
      const content = applyPlaceholders(fs.readFileSync(srcPath, "utf8"), baseVars);
      fs.writeFileSync(destPath, content, "utf8");
    }
    seeded.push(destRel);
  }

  for (const item of config.once || []) {
    processOnceItem(item);
  }

  for (const sys of system_ids) {
    const vars = { ...baseVars, system_id: sys };
    for (const item of config.per_system || []) {
      const from = String(item.from || "").trim();
      const toPattern = String(item.to || "").trim();
      if (!from || !toPattern) {
        warnings.push("per_system item missing from/to");
        continue;
      }

      const toRel = applyPlaceholders(toPattern, vars).replace(/\\/g, "/");
      const srcPath = path.join(templatesDir, from);
      const destPath = path.join(topicDir, toRel);

      if (fs.existsSync(destPath)) continue;

      if (!fs.existsSync(srcPath)) {
        warnings.push(`missing template: ${from}`);
        continue;
      }

      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const content = applyPlaceholders(fs.readFileSync(srcPath, "utf8"), vars);
      fs.writeFileSync(destPath, content, "utf8");
      seeded.push(toRel);
    }
  }

  for (const block of config.inject_blocks || []) {
    const fileRel = String(block.file || "").trim();
    const { start, end } = normalizeAnchors(block);
    const rowTpl = String(block.row || "");
    if (!fileRel || !start || !end || !rowTpl) {
      warnings.push("inject_blocks item incomplete");
      continue;
    }

    const filePath = path.join(topicDir, fileRel);
    if (!fs.existsSync(filePath)) {
      warnings.push(`inject_blocks target missing: ${fileRel}`);
      continue;
    }

    let text = fs.readFileSync(filePath, "utf8");
    let startMark = start;
    let endMark = end;
    let startIdx = text.indexOf(startMark);
    let endIdx = text.indexOf(endMark);

    // Compat: yaml says new anchors but template still has legacy (or reverse)
    if (startIdx < 0 || endIdx < 0) {
      const legacyStart = "<!-- bh-topic-init:systems -->";
      const legacyEnd = "<!-- /bh-topic-init:systems -->";
      const newStart = "<!-- bh-artifact-seed:systems -->";
      const newEnd = "<!-- /bh-artifact-seed:systems -->";
      const alts = [
        [legacyStart, legacyEnd],
        [newStart, newEnd],
      ];
      for (const [s, e] of alts) {
        const si = text.indexOf(s);
        const ei = text.indexOf(e);
        if (si >= 0 && ei > si) {
          startMark = s;
          endMark = e;
          startIdx = si;
          endIdx = ei;
          break;
        }
      }
    }

    if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
      warnings.push(`inject_blocks anchors not found in ${fileRel}`);
      continue;
    }

    const rows = system_ids
      .map((sys) => applyPlaceholders(rowTpl, { ...baseVars, system_id: sys }))
      .join("\n");

    const before = text.slice(0, startIdx + startMark.length);
    const after = text.slice(endIdx);
    const injected = rows ? `\n${rows}\n` : "\n";
    text = before + injected + after;
    fs.writeFileSync(filePath, text, "utf8");
  }

  return { seeded, warnings };
}

/** @deprecated use runPackArtifactSeed */
export function runPackTopicInit(blendHeartRoot, packId, topicDir, meta, opts = {}) {
  return runPackArtifactSeed(blendHeartRoot, packId, topicDir, meta, opts);
}
