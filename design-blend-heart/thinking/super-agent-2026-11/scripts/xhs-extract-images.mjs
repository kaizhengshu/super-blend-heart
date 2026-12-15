#!/usr/bin/env node
/**
 * 从小红书笔记快照里导出配图（图文笔记的正文在图里）。
 * 兼容 noteDetailMap / noteData 两种结构；URL 可能被转义成 \u002F。
 *
 * 用法: node xhs-extract-images.mjs <note.html> [--out dir]
 */
import fs from "node:fs";
import path from "node:path";

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error("usage: node xhs-extract-images.mjs <note.html> [--out dir]");
  process.exit(1);
}
const oi = process.argv.indexOf("--out");
const outDir = oi >= 0 ? path.resolve(process.argv[oi + 1]) : path.join(path.dirname(htmlPath), "xhs-images");

const html = fs.readFileSync(htmlPath, "utf8");
const marker = "__INITIAL_STATE__=";
const i = html.indexOf(marker);
const end = html.indexOf("</script>", i);
let raw = html.slice(i + marker.length, end).trim();
if (raw.endsWith(";")) raw = raw.slice(0, -1);
raw = raw.replace(/\bundefined\b/g, "null");
const state = JSON.parse(raw);

function findNote(obj) {
  if (!obj || typeof obj !== "object") return null;
  if (Array.isArray(obj)) {
    for (const v of obj) {
      const r = findNote(v);
      if (r) return r;
    }
    return null;
  }
  if (Array.isArray(obj.imageList) && obj.imageList.length) return obj;
  for (const v of Object.values(obj)) {
    const r = findNote(v);
    if (r) return r;
  }
  return null;
}

const note = findNote(state) || {};
const images = note.imageList || [];
const urls = [];
const seen = new Set();
for (const img of images) {
  const info = img.infoList || [];
  const pick =
    info.find((x) => x.imageScene === "H5_DTL") ||
    info.find((x) => x.imageScene === "H5_PRV") ||
    info[0];
  const url = pick?.url || img.urlDefault || img.urlPre || "";
  if (!url) continue;
  const key = url.split("?")[0];
  if (seen.has(key)) continue;
  seen.add(key);
  urls.push(url.replace(/^http:/, "https:"));
}

fs.mkdirSync(outDir, { recursive: true });
const manifest = [];
for (let idx = 0; idx < urls.length; idx++) {
  const url = urls[idx];
  const res = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      referer: "https://www.xiaohongshu.com/",
      accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
    },
  });
  if (!res.ok) {
    manifest.push({ idx, url: url.slice(0, 120), error: `HTTP ${res.status}` });
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const file = path.join(outDir, `slide-${String(idx + 1).padStart(2, "0")}.jpg`);
  fs.writeFileSync(file, buf);
  manifest.push({ idx, file, bytes: buf.length });
}
console.log(JSON.stringify({ noteId: note.noteId || note.id, title: note.title, slides: manifest.length, manifest }, null, 2));
