#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { discoverProjects, importSystemsDirectory, normalizeSystemId, previewSystemsDirectory } from "../../.opencode/lib/bh-system-import-lib.js";
import { resolveProjectMapPath } from "../../.opencode/lib/bh-pack-mount-lib.js";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-system-import-"));
const root = path.join(tmp, "blend-heart");
const source = path.join(tmp, "A");
const userConfig = path.join(tmp, "user-config");
const previousConfigHome = process.env.BH_CONFIG_HOME;
process.env.BH_CONFIG_HOME = userConfig;
try {
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  for (const name of ["ExistingApp", "MisleadingFolder", "中文项目", ".hidden"]) fs.mkdirSync(path.join(source, name), { recursive: true });
  fs.writeFileSync(path.join(source, "MisleadingFolder", "pom.xml"), "<project><artifactId>must-not-use</artifactId></project>", "utf8");
  fs.writeFileSync(path.join(source, "README.md"), "not a project", "utf8");
  fs.writeFileSync(path.join(root, "config/project_map.md"),
    "# 本机项目路径映射\n\n| 系统 | 路径 | 探索指南 |\n|------|------|----------|\n| existing-app | D:/existing/app | docs/explore.md |\n", "utf8");
  const mapLocation = resolveProjectMapPath(root);
  assert.equal(mapLocation.source, "migrated");
  const mapAbs = mapLocation.abs;
  assert.equal(fs.existsSync(path.join(root, "config/project_map.md")), false, "legacy map removed after migration");

  assert.equal(normalizeSystemId("New_Service"), "new-service");
  const discovery = discoverProjects(source);
  assert.deepEqual(discovery.projects.map((item) => item.folderName).sort(), ["ExistingApp", "MisleadingFolder", "中文项目"].sort());
  assert.equal(discovery.projects.find((item) => item.folderName === "MisleadingFolder")?.id, "misleading-folder", "不得读取 pom 名称");

  const beforePreview = fs.readFileSync(mapAbs, "utf8");
  const preview = previewSystemsDirectory(root, { sourcePath: source });
  assert.equal(preview.projects.find((item) => item.id === "existing-app")?.status, "existing");
  assert.equal(preview.projects.find((item) => item.folderName === "中文项目")?.status, "invalid");
  assert.equal(fs.readFileSync(mapAbs, "utf8"), beforePreview, "预览不得写配置");

  const first = importSystemsDirectory(root, { sourcePath: source, selections: [
    { folderName: "ExistingApp", id: "existing-app" },
    { folderName: "MisleadingFolder", id: "renamed-service" },
  ] });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.deepEqual(first.added.map((item) => item.id), ["renamed-service"]);
  assert.deepEqual(first.merged.map((item) => item.id), ["existing-app"]);
  assert.equal(first.view.rows.find((item) => item.id === "renamed-service")?.path, path.join(source, "MisleadingFolder"));
  assert.equal(importSystemsDirectory(root, { sourcePath: source, selections: [] }).error, "no_projects_selected");
  assert.equal(importSystemsDirectory(root, { sourcePath: source, selections: [{ folderName: "fake", id: "fake" }] }).error, "unknown_project_folders");
  assert.equal(importSystemsDirectory(root, { sourcePath: source, selections: [{ folderName: "中文项目", id: "" }] }).error, "invalid_system_id");
  assert.equal(importSystemsDirectory(root, { sourcePath: source, selections: [
    { folderName: "ExistingApp", id: "same" }, { folderName: "MisleadingFolder", id: "same" },
  ] }).error, "duplicate_selected_ids");
  console.log("system directory import: ALL PASS");
} finally {
  if (previousConfigHome == null) delete process.env.BH_CONFIG_HOME;
  else process.env.BH_CONFIG_HOME = previousConfigHome;
  fs.rmSync(tmp, { recursive: true, force: true });
}
