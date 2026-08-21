#!/usr/bin/env node
/**
 * 打印某 Pack 的平台共用能力 effective
 * Usage: node tools/bh-platform-effective.mjs [packId]
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolvePlatformEffective,
  loadPlatformCatalog,
} from "../.opencode/lib/bh-platform-lib.js";
import { readActivePack } from "../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packId = process.argv[2] || readActivePack(ROOT);
const catalog = loadPlatformCatalog(ROOT);
const resolved = resolvePlatformEffective(ROOT, packId);

console.log(
  JSON.stringify(
    {
      packId,
      catalog_version:
        catalog.system_capabilities_version ??
        catalog.platform_capabilities_version,
      effective: resolved.effective,
      warnings: resolved.warnings,
      errors: resolved.errors,
      sources: resolved.sources,
    },
    null,
    2,
  ),
);

if (resolved.errors.length) process.exit(1);
