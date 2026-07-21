#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
if (!tbh) {
  console.error("TBH_ROOT required");
  process.exit(1);
}

const needed = [
  "test-project/mall-admin-api/pom.xml",
  "test-project/mall-admin-api/admin-api/pom.xml",
  "test-project/mall-admin-api/admin-service/pom.xml",
  "test-project/mall-admin-api/admin-bootstrap/pom.xml",
  "test-project/mall-admin-api/AGENTS.md",
  "test-project/mall-admin-api/admin-api/src/main/java/com/mall/admin/api/ProductAdminApi.java",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(tbh, rel)));
if (missing.length) {
  console.error("api skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("mall-admin-api skeleton ok");
