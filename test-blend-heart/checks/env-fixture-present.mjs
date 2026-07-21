#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
if (!tbh) {
  console.error("TBH_ROOT required");
  process.exit(1);
}

const needed = [
  "test-project/mall-admin-api",
  "test-project/mall-admin-web",
  "test-project/mall-mobile-web",
  "test-project/mall-detail-query",
  "test-project/mall-item",
  "test-project/mall-meta",
  "test-project/mall-inventory",
  "test-project/mall-price",
  "test-project/mall-item/AGENTS.md",
  "test-project/mall-detail-query/AGENTS.md",
  "test-project/mall-inventory/探索指南.md",
  "infra/docker-compose.yml",
  "docs/PDP拓扑.md",
  "docs/测试体系.md",
  "README.md",
  "run.mjs",
  "cases/base",
  "cases/delivery",
  "checks",
  "tracks",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(tbh, rel)));
if (missing.length) {
  console.error("missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log(`夹具与测试目录齐全 (${needed.length})`);
