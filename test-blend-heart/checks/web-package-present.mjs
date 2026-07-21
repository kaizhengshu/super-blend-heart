#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
if (!tbh) {
  console.error("TBH_ROOT required");
  process.exit(1);
}

const needed = [
  "test-project/mall-admin-web/package.json",
  "test-project/mall-admin-web/vite.config.ts",
  "test-project/mall-admin-web/src/main.ts",
  "test-project/mall-admin-web/AGENTS.md",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(tbh, rel)));
if (missing.length) {
  console.error("web skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(tbh, "test-project/mall-admin-web/package.json"), "utf8"));
for (const dep of ["vue", "ant-design-vue", "vue-router", "pinia"]) {
  if (!pkg.dependencies?.[dep]) {
    console.error(`missing dependency: ${dep}`);
    process.exit(1);
  }
}
console.log("mall-admin-web skeleton ok");
