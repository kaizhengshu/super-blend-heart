#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const fixtures = [
  "../test-blend-heart/test-project/mall-admin-api",
  "../test-blend-heart/test-project/mall-admin-web",
  "../test-blend-heart/test-project/mall-mobile-web",
  "../test-blend-heart/test-project/mall-detail-query",
  "../test-blend-heart/test-project/mall-item",
  "../test-blend-heart/test-project/mall-meta",
  "../test-blend-heart/test-project/mall-inventory",
  "../test-blend-heart/test-project/mall-price",
  "../test-blend-heart/infra/docker-compose.yml",
  "../test-blend-heart/docs/PDP拓扑.md",
  "../test-blend-heart/README.md",
];

const missing = fixtures.filter((rel) => !fs.existsSync(path.join(root, rel)));
if (missing.length) {
  console.error("missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log(`fixtures present (${fixtures.length})`);
