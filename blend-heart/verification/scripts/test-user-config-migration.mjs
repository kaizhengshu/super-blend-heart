#!/usr/bin/env node
/**
 * 用户配置迁移：旧 config 两文件复制到用户目录并删除旧文件。
 * Run: node verification/scripts/test-user-config-migration.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveProjectMapPath } from "../../.opencode/lib/bh-pack-mount-lib.js";
import { saveProjectMapSystems } from "../../.opencode/lib/bh-route-lib.js";
import {
  loadLocalEnvConfig,
  saveLocalEnvConfig,
} from "../../.opencode/lib/bh-local-env-lib.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-user-config-root-"));
const userConfig = fs.mkdtempSync(path.join(os.tmpdir(), "bh-user-config-home-"));
const previousHome = process.env.BH_CONFIG_HOME;
process.env.BH_CONFIG_HOME = userConfig;

try {
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  const legacyMap = path.join(root, "config", "project_map.md");
  const legacyEnv = path.join(root, "config", "local-env.yaml");
  fs.writeFileSync(
    legacyMap,
    "| 系统 | 路径 | 探索指南 |\n|------|------|----------|\n| demo | D:/demo | - |\n",
    "utf8",
  );
  fs.writeFileSync(
    legacyEnv,
    "env_version: 1\nidentity:\n  userId: U-001\ntools:\n  mysql:\n    enabled: true\n",
    "utf8",
  );

  const map = resolveProjectMapPath(root);
  assert(map.source === "migrated", `project_map source=${map.source}`);
  assert(map.abs === map.userAbs, "project_map must read user path after migration");
  assert(fs.existsSync(map.userAbs), "user project_map was not created");
  assert(!fs.existsSync(legacyMap), "legacy project_map was not removed");

  const savedMap = saveProjectMapSystems(root, [
    { id: "demo", path: "D:/demo2", guide: "-" },
  ]);
  assert(savedMap.ok === true, "console project_map save failed");
  assert(fs.readFileSync(map.userAbs, "utf8").includes("D:/demo2"), "user project_map not updated");

  const env = loadLocalEnvConfig(root);
  assert(env.identity?.userId === "U-001", "local-env was not migrated");
  assert(env.tools?.mysql?.enabled === true, "migrated local-env value missing");
  const userEnv = path.join(userConfig, "local-env.yaml");
  assert(fs.existsSync(userEnv), "user local-env was not created");
  assert(!fs.existsSync(legacyEnv), "legacy local-env was not removed");

  saveLocalEnvConfig(root, { identity: { userId: "U-002" }, tools: {} });
  assert(loadLocalEnvConfig(root).identity?.userId === "U-002", "user local-env save failed");

  const defaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bh-user-config-default-"));
  const defaultUserConfig = fs.mkdtempSync(path.join(os.tmpdir(), "bh-user-config-default-home-"));
  process.env.BH_CONFIG_HOME = defaultUserConfig;
  fs.mkdirSync(path.join(defaultRoot, "config"), { recursive: true });
  fs.writeFileSync(
    path.join(defaultRoot, "config", "project_map.example.md"),
    "| 系统 | 路径 | 探索指南 |\n|------|------|----------|\n| default | D:/default | - |\n",
    "utf8",
  );
  const defaultMap = resolveProjectMapPath(defaultRoot);
  assert(defaultMap.source === "default", `default source=${defaultMap.source}`);
  assert(defaultMap.abs.endsWith("project_map.example.md"), "default template was not selected");
  fs.rmSync(defaultRoot, { recursive: true, force: true });
  fs.rmSync(defaultUserConfig, { recursive: true, force: true });

  console.log("test-user-config-migration: PASS");
} finally {
  if (previousHome == null) delete process.env.BH_CONFIG_HOME;
  else process.env.BH_CONFIG_HOME = previousHome;
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(userConfig, { recursive: true, force: true });
}
