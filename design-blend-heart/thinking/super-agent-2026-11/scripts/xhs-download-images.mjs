#!/usr/bin/env node
/** 从小红书页面 HTML 里提取 sns-webpic 图片并下载（图文笔记正文在图里） */
import fs from "node:fs";
import path from "node:path";

const htmlPath = process.argv[2];
const oi = process.argv.indexOf("--out");
const outDir = oi >= 0 ? path.resolve(process.argv[oi + 1]) : path.join(path.dirname(htmlPath), "xhs-images");

const html = fs.readFileSync(htmlPath, "utf8");
const found = [...html.matchAll(/https?:(?:\\\/|\/){2}sns-webpic-qc\.xhscdn\.com[^"'\s]*/g)]
  .map((m) => m[0].replace(/\\\//g, "/"))
  .filter((u) => /\.(jpg|jpeg|png|webp)/i.test(u));

const seen = new Set();
const urls = [];
for (const u of found) {
  const key = u.split("?")[0];
  if (seen.has(key)) continue;
  seen.add(key);
  urls.push(u.replace(/^http:/, "https:"));
}

fs.mkdirSync(outDir, { recursive: true });
const manifest = [];
for (let i = 0; i < urls.length; i++) {
  const url = urls[i];
  const res = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      referer: "https://www.xiaohongshu.com/",
      accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    },
  });
  if (!res.ok) {
    manifest.push({ i, url: url.slice(0, 120), error: `HTTP ${res.status}` });
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const file = path.join(outDir, `slide-${String(i + 1).padStart(2, "0")}.jpg`);
  fs.writeFileSync(file, buf);
  manifest.push({ i, file, bytes: buf.length });
}
console.log(JSON.stringify({ count: manifest.length, manifest }, null, 2));
