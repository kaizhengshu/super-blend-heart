#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const mapPath = path.join(root, "config/project_map.md");
if (!fs.existsSync(mapPath)) {
  console.error("project_map.md missing（复制 config/project_map.example.md）");
  process.exit(1);
}

const mapText = fs.readFileSync(mapPath, "utf8");
const rows = [];
for (const line of mapText.split(/\r?\n/)) {
  const m = line.match(
    /^\|\s*`?([a-z][a-z0-9-]*)`?\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|$/,
  );
  if (!m) continue;
  const id = m[1];
  if (id === "系统" || id === "系统ID") continue;
  const rel = m[2].replace(/^`|`$/g, "").trim();
  if (!rel || rel === "路径" || /^-+$/.test(rel)) continue;
  rows.push({ id, rel });
}

const required = ["mall-admin", "mallgoods", "mallstock"];
const mapIds = rows.map((r) => r.id);
for (const id of required) {
  if (!mapIds.includes(id)) {
    console.error(`project_map missing ${id}`);
    process.exit(1);
  }
}

for (const id of required) {
  const hit = rows.find((e) => e.id === id);
  const abs = path.isAbsolute(hit.rel) ? hit.rel : path.resolve(root, hit.rel);
  if (!fs.existsSync(abs)) {
    console.error(`project_map path not found for ${id}: ${abs}`);
    process.exit(1);
  }
}

const graph = fs.readFileSync(path.join(root, "config/systems-graph.md"), "utf8");
for (const id of required) {
  if (!graph.includes(id)) {
    console.error(`systems-graph missing node ${id}`);
    process.exit(1);
  }
}

console.log(`map-wire ok (map=${rows.length})`);
