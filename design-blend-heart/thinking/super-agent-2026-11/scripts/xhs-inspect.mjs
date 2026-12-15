#!/usr/bin/env node
/** 检查小红书笔记快照里到底有什么：note 字段、可能的图片 URL、长文字段 */
import fs from "node:fs";

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error("usage: node xhs-inspect.mjs <note.html>");
  process.exit(1);
}
const html = fs.readFileSync(htmlPath, "utf8");
const marker = "__INITIAL_STATE__=";
const i = html.indexOf(marker);
const end = html.indexOf("</script>", i);
let raw = html.slice(i + marker.length, end).trim();
if (raw.endsWith(";")) raw = raw.slice(0, -1);
raw = raw.replace(/\bundefined\b/g, "null");
const state = JSON.parse(raw);

console.log("STATE KEYS:", Object.keys(state));
const map = state?.note?.noteDetailMap || {};
console.log("NOTE IDS:", Object.keys(map));
for (const id of Object.keys(map)) {
  const entry = map[id];
  console.log("ENTRY KEYS:", Object.keys(entry));
  const note = entry.note || {};
  console.log("NOTE KEYS:", Object.keys(note));
  console.log("noteType:", note.type, "| title:", note.title);
  console.log("desc len:", (note.desc || "").length);
  if (note.noteContent) console.log("noteContent len:", String(note.noteContent).length);
  if (note.content) console.log("content len:", String(note.content).length);
  const imgs = note.imageList || note.images || [];
  console.log("imageList:", imgs.length);
  if (imgs.length) console.log(JSON.stringify(imgs[0], null, 2).slice(0, 1200));
  if (note.cover) console.log("cover:", JSON.stringify(note.cover).slice(0, 600));
}

const urls = [...html.matchAll(/https?:\\?\/\\?\/[^"'\\\s]+?(?:xhscdn|xiaohongshu)[^"'\\\s]*/g)]
  .map((m) => m[0].replace(/\\\//g, "/"))
  .filter((u) => /\.(jpg|jpeg|png|webp)/i.test(u) || /sns-webpic|sns-img/.test(u));
const uniq = [...new Set(urls)];
console.log("IMAGE URLS FOUND:", uniq.length);
for (const u of uniq.slice(0, 20)) console.log(" -", u.slice(0, 220));
