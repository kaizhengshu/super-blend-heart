#!/usr/bin/env node
/** 模板模块分类接口验收：父类/叶子筛选、旧模板保留、其他类型兼容。 */
const BASE = process.env.CONSOLE_URL || "http://127.0.0.1:19099";
let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(message);
  passed++;
}
async function get(query = "") {
  const response = await fetch(`${BASE}/api/v1/batch/templates${query}`);
  const body = await response.json();
  assert(response.ok, `模板请求失败 ${response.status}: ${JSON.stringify(body)}`);
  return body;
}

const expectedParents = ["system", "engineering", "product", "knowledge", "operations", "ai", "other"];
const all = await get();
const groups = all.groups || [];
assert(expectedParents.every((id) => groups.some((group) => group.id === id)), "一级分类树不完整");
assert(all.platform?.some((tpl) => tpl.id === "bh-pull-base-notifications"), "通知模板未出现在底座模板列表");

const parent = await get("?type=system");
assert(parent.platform?.length > 0 && parent.platform.every((tpl) => ["system", "system-maintenance", "system-upgrade", "system-health", "system-security", "system-announcement"].includes(tpl.type)), "父类筛选未收敛到底座模板");

const leaf = await get("?type=system-maintenance");
assert(leaf.platform?.some((tpl) => tpl.id === "bh-pull-base-notifications"), "叶子类型筛选未命中通知模板");

const other = await get("?type=other");
assert(Array.isArray(other.platform) && Array.isArray(other.custom), "其他类型筛选返回结构不完整");

console.log(`test-template-grouping: ALL PASS (${passed} assertions)`);
