#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const needed = [
  "../test-blend-heart/test-project/mall-admin-web/package.json",
  "../test-blend-heart/test-project/mall-admin-web/vite.config.ts",
  "../test-blend-heart/test-project/mall-admin-web/src/main.ts",
  "../test-blend-heart/test-project/mall-admin-web/AGENTS.md",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(root, rel)));
if (missing.length) {
  console.error("web skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "../test-blend-heart/test-project/mall-admin-web/package.json"), "utf8"));
for (const dep of ["vue", "ant-design-vue", "vue-router", "pinia"]) {
  if (!pkg.dependencies?.[dep]) {
    console.error(`missing dependency: ${dep}`);
    process.exit(1);
  }
}
console.log("mall-admin-web skeleton ok");
