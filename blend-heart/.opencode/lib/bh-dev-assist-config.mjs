/**
 * bh-dev-assist 能力配置唯一读取入口（SSOT）。
 * 默认值须与 config/bh-dev-assist.yaml 可配项一致；勿塞未接线的假开关。
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const DEFAULTS = {
  version: 1,
  features: {
    compaction_preserve: { enabled: true },
  },
  runtime: {
    enabled: true,
    continuation: { enabled: false },
    background: { enabled: false },
    gates: {
      intent_block_edits: true,
      require_approval: true,
      proximity_agents: true,
    },
  },
};

function deepMerge(base, over) {
  if (!over || typeof over !== "object") return structuredClone(base);
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      base?.[k] &&
      typeof base[k] === "object" &&
      !Array.isArray(base[k])
    ) {
      out[k] = deepMerge(base[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function loadYaml(text) {
  for (const name of ["yaml", "js-yaml"]) {
    try {
      const mod = require(name);
      const load = mod.load || mod.parse || mod.default?.load;
      if (typeof load === "function") return load(text);
    } catch {
      /* try next */
    }
  }
  return naiveYamlFeatures(text);
}

/** Tiny fallback for our known feature-flag shape. */
function naiveYamlFeatures(text) {
  const features = structuredClone(DEFAULTS.features);
  for (const key of Object.keys(features)) {
    const re = new RegExp(
      `${key}:\\s*\\n(?:\\s+[^\\n]*\\n)*?\\s+enabled:\\s*(true|false)`,
      "m",
    );
    const m = text.match(re);
    if (m) features[key].enabled = m[1] === "true";
  }
  const out = { features };
  const vm = text.match(/^version:\s*(\d+)/m);
  if (vm) out.version = Number(vm[1]);
  return out;
}

/** @param {string} blendHeartRoot */
export function loadBhDevAssistConfig(blendHeartRoot) {
  const file = path.join(blendHeartRoot, "config", "bh-dev-assist.yaml");
  if (!fs.existsSync(file)) {
    return {
      ...structuredClone(DEFAULTS),
      _source: "defaults",
      _path: file,
      _missing: true,
    };
  }
  const text = fs.readFileSync(file, "utf8");
  const parsed = loadYaml(text) || {};
  const merged = deepMerge(DEFAULTS, parsed);
  return {
    ...merged,
    _source: "file",
    _path: file,
    _missing: false,
  };
}

export function isFeatureEnabled(cfg, name) {
  return Boolean(cfg?.features?.[name]?.enabled);
}

export function resolveBlendHeartRootFromHere() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../..");
}
