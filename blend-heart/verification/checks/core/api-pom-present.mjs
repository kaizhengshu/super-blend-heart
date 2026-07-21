#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const needed = [
  "../test-blend-heart/test-project/mall-admin-api/pom.xml",
  "../test-blend-heart/test-project/mall-admin-api/admin-api/pom.xml",
  "../test-blend-heart/test-project/mall-admin-api/admin-service/pom.xml",
  "../test-blend-heart/test-project/mall-admin-api/admin-bootstrap/pom.xml",
  "../test-blend-heart/test-project/mall-admin-api/AGENTS.md",
  "../test-blend-heart/test-project/mall-admin-api/admin-api/src/main/java/com/mall/admin/api/ProductAdminApi.java",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(root, rel)));
if (missing.length) {
  console.error("api skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("mall-admin-api skeleton ok");
