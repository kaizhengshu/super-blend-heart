#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const mapText = fs.readFileSync(path.join(root, "config/project_map.md"), "utf8");
const mapIds = [...mapText.matchAll(/^\|\s*([a-z][a-z0-9-]*)\s*\|/gm)]
  .map((x) => x[1])
  .filter((id) => id !== "系统ID");

for (const id of [
  "mall-mobile-web",
  "mall-detail-query",
  "mall-item",
  "mall-meta",
  "mall-inventory",
  "mall-price",
  "mall-admin-web",
  "mall-admin-api",
]) {
  if (!mapIds.includes(id)) {
    console.error(`project_map missing ${id}`);
    process.exit(1);
  }
}

const graph = fs.readFileSync(path.join(root, "config/systems-graph.md"), "utf8");
for (const edge of [
  "e-pdp-mobile-query",
  "e-pdp-query-item",
  "e-pdp-query-meta",
  "e-pdp-query-inv",
  "e-pdp-query-price",
  "e-mall-web-api",
]) {
  if (!graph.includes(edge)) {
    console.error(`systems-graph missing ${edge}`);
    process.exit(1);
  }
}

const overridesPath = path.join(root, "config/overrides.local.yaml");
if (!fs.existsSync(overridesPath)) {
  console.error("overrides.local.yaml missing（复制 example）");
  process.exit(1);
}
const otext = fs.readFileSync(overridesPath, "utf8");
const pathsBlock = otext.split(/^system_paths:\s*$/m)[1] || "";
const nextTop = pathsBlock.search(/^[a-zA-Z_][\w-]*:\s*$/m);
const block = nextTop >= 0 ? pathsBlock.slice(0, nextTop) : pathsBlock;
const oEntries = [...block.matchAll(/^\s+([a-z0-9-]+):\s+(\S+)/gm)].map((x) => ({
  id: x[1],
  rel: x[2].replace(/^["']|["']$/g, ""),
}));

for (const { id } of oEntries) {
  if (!mapIds.includes(id)) {
    console.error(`overrides key ${id} not in project_map`);
    process.exit(1);
  }
}

for (const id of [
  "mall-mobile-web",
  "mall-detail-query",
  "mall-item",
  "mall-meta",
  "mall-inventory",
  "mall-price",
  "mall-admin-web",
  "mall-admin-api",
]) {
  const hit = oEntries.find((e) => e.id === id);
  if (!hit) {
    console.error(`overrides missing path for ${id}`);
    process.exit(1);
  }
  const abs = path.isAbsolute(hit.rel) ? hit.rel : path.resolve(root, hit.rel);
  if (!fs.existsSync(abs)) {
    console.error(`overrides path not found for ${id}: ${abs}`);
    process.exit(1);
  }
  const agents = path.join(abs, "AGENTS.md");
  if (!fs.existsSync(agents)) {
    console.error(`业务仓缺少根目录 AGENTS.md: ${id} → ${agents}`);
    process.exit(1);
  }
}

console.log(`map-wire ok (map=${mapIds.length}, overrides=${oEntries.length}, AGENTS.md ok)`);
