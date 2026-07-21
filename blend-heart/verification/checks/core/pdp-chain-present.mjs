#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.env.BH_ROOT;
if (!root) {
  console.error("BH_ROOT required");
  process.exit(1);
}

const needed = [
  "../test-blend-heart/test-project/mall-detail-query/pom.xml",
  "../test-blend-heart/test-project/mall-item/pom.xml",
  "../test-blend-heart/test-project/mall-meta/pom.xml",
  "../test-blend-heart/test-project/mall-inventory/pom.xml",
  "../test-blend-heart/test-project/mall-price/pom.xml",
  "../test-blend-heart/test-project/mall-mobile-web/package.json",
  "../test-blend-heart/test-project/mall-detail-query/src/main/java/com/mall/detail/service/PdpAggregateService.java",
  "../test-blend-heart/test-project/mall-mobile-web/src/views/ProductDetail.vue",
];

const missing = needed.filter((rel) => !fs.existsSync(path.join(root, rel)));
if (missing.length) {
  console.error("pdp skeleton missing:\n" + missing.join("\n"));
  process.exit(1);
}
console.log("pdp chain skeleton ok");
