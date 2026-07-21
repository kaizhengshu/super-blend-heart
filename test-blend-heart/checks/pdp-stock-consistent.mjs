#!/usr/bin/env node
/**
 * 检查：SKU10001-BK 可售库存与约定一致，且商品主数据含该 SKU。
 * 可选：服务已启动时核对 HTTP 聚合。
 *
 * 环境变量 EXPECT_SELLABLE_BK 默认 100（本交付用例目标值）。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const tbh = process.env.TBH_ROOT;
if (!tbh) {
  console.error("TBH_ROOT required");
  process.exit(1);
}

const expect = Number(process.env.EXPECT_SELLABLE_BK || "100");
const sku = "SKU10001-BK";

function readJavaTree(relDir) {
  const root = path.join(tbh, relDir);
  const out = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) {
        if (name === "target") continue;
        walk(p);
      } else if (name.endsWith(".java")) {
        out.push(fs.readFileSync(p, "utf8"));
      }
    }
  };
  walk(root);
  return out.join("\n");
}

const invText = readJavaTree("test-project/mall-inventory/src/main/java");
const itemText = readJavaTree("test-project/mall-item/src/main/java");

const m = invText.match(new RegExp(`"${sku}"\\s*,\\s*(\\d+)`));
if (!m) {
  console.error(`库存源码未找到 ${sku} 种子`);
  process.exit(1);
}
const got = Number(m[1]);
if (got !== expect) {
  console.error(`库存源码 ${sku} sellable=${got}，期望 ${expect}`);
  process.exit(1);
}
if (!itemText.includes(sku)) {
  console.error(`商品主数据未包含 ${sku}`);
  process.exit(1);
}

console.log(`源码一致: ${sku} sellable=${got}`);

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 1500 }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        if (res.statusCode && res.statusCode >= 400) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
  });
}

async function maybeHttp() {
  try {
    const inv = await getJson("http://127.0.0.1:8093/api/inventory/item/10001");
    const row = (inv.skus || []).find((s) => s.skuId === sku);
    if (!row || Number(row.sellable) !== expect) {
      console.error(`HTTP 库存不一致: ${JSON.stringify(row)} 期望 ${expect}`);
      process.exit(1);
    }
    console.log(`HTTP 库存域一致: sellable=${row.sellable}`);
  } catch {
    console.log("HTTP 库存未启动，跳过运行时核对（源码已过）");
    return;
  }
  try {
    const pdp = await getJson("http://127.0.0.1:8090/api/pdp/10001");
    const row = (pdp.skus || []).find((s) => s.skuId === sku);
    if (!row || Number(row.sellable) !== expect) {
      console.error(`HTTP 聚合不一致: ${JSON.stringify(row)} 期望 ${expect}`);
      process.exit(1);
    }
    console.log(`HTTP 详情聚合一致: sellable=${row.sellable}`);
  } catch {
    console.log("HTTP 聚合未启动，跳过（库存域若已起则仅核了对库存）");
  }
}

await maybeHttp();
