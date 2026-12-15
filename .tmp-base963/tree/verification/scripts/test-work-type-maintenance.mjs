#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createCustomWorkType,
  deleteCustomWorkType,
  getWorkTypeUsage,
  loadWorkTypes,
  updateCustomWorkType,
} from "../../.opencode/lib/bh-work-types-lib.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-work-type-maintenance-"));
try {
  fs.mkdirSync(path.join(root, "registry"), { recursive: true });
  fs.copyFileSync(path.resolve("registry/work-types.yaml"), path.join(root, "registry/work-types.yaml"));

  const parent = createCustomWorkType(root, { label: "客户成功", description: "客户相关工作" });
  assert.equal(parent.ok, true);
  const child = createCustomWorkType(root, { label: "客户回访", parentId: parent.type.id });
  assert.equal(child.ok, true);
  const empty = createCustomWorkType(root, { label: "待定分类" });
  assert.equal(empty.ok, true);
  assert.equal(loadWorkTypes(root).length, 33);

  fs.mkdirSync(path.join(root, "control", "batch"), { recursive: true });
  fs.writeFileSync(path.join(root, "control", "batch", "templates.yaml"), `version: 1\n\ntemplates:\n  - id: tpl-custom\n    name: 客户回访模板\n    kind: prompt\n    type: ${child.type.id}\n`, "utf8");
  assert.equal(getWorkTypeUsage(root, child.type.id).templates, 1);
  assert.equal(getWorkTypeUsage(root, parent.type.id).templates, 1);

  const childBlocked = deleteCustomWorkType(root, child.type.id);
  assert.equal(childBlocked.error, "type_in_use");
  assert.equal(childBlocked.usage.templates, 1);
  const parentBlocked = deleteCustomWorkType(root, parent.type.id);
  assert.equal(parentBlocked.error, "type_in_use");
  assert.equal(parentBlocked.children.length, 1);

  assert.equal(updateCustomWorkType(root, parent.type.id, { label: "客户运营" }).ok, true);
  assert.equal(deleteCustomWorkType(root, empty.type.id).ok, true);
  fs.rmSync(path.join(root, "control", "batch", "templates.yaml"));
  assert.equal(deleteCustomWorkType(root, child.type.id).ok, true);
  assert.equal(deleteCustomWorkType(root, parent.type.id).ok, true);
  assert.equal(deleteCustomWorkType(root, "other").error, "protected_type");

  console.log("test-work-type-maintenance: ALL PASS");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
