#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
if (!tbh) {
  console.error("TBH_ROOT required");
  process.exit(1);
}

const needed = [
  "test-project/mall-detail-query/pom.xml",
  "test-project/mall-item/pom.xml",
  "test-project/mall-meta/pom.xml",
  "test-project/mall-inventory/pom.xml",
  "test-project/mall-price/pom.xml",
  "test-project/mall-mobile-web/package.json",
  "test-project/mall-detail-query/src/main/java/com/mall/detail/service/PdpAggregateService.java",
  "test-project/mall-mobile-web/src/views/ProductDetail.vue",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(tbh, rel)));
if (missing.length) {
  console.error("pdp skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("pdp chain skeleton ok");
