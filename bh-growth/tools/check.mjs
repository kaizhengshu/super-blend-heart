import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const ignored = new Set([".git", ".obsidian", "node_modules", "captures"]);

async function markdownFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.filter(e => !ignored.has(e.name)).map(async entry => {
    const target = path.join(dir, entry.name);
    return entry.isDirectory() ? markdownFiles(target) : entry.name.endsWith(".md") ? [target] : [];
  }));
  return nested.flat();
}

const files = await markdownFiles(root);
const existing = new Set(files.map(file => path.relative(root, file).replaceAll("\\", "/").replace(/\.md$/, "")));
const errors = [];

for (const file of files) {
  const relative = path.relative(root, file).replaceAll("\\", "/");
  const content = await readFile(file, "utf8");
  const executableContent = content.replace(/```[\s\S]*?```/g, "");
  for (const match of executableContent.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g)) {
    const target = match[1].replace(/\.md$/, "");
    if (/[<>]/.test(target) || target.includes("...") || target.includes("YYYY-") || target.endsWith("/") || ["链接", "路径", "wikilink", "路径/文件名"].includes(target)) continue;
    if (target.startsWith("../") || target.startsWith("./")) {
      errors.push(`${relative}: non-root wikilink [[${match[1]}]]`);
    } else if (!existing.has(target)) {
      errors.push(`${relative}: broken wikilink [[${match[1]}]]`);
    }
  }
  if (relative.startsWith("knowledge/sources/") && relative !== "knowledge/sources/README.md") {
    for (const field of ["类型：", "热度", "URL：", "收录：", "标签：", "状态："]) {
      if (!content.includes(field)) errors.push(`${relative}: missing metadata ${field}`);
    }
  }
}

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} issue(s)`);
  process.exit(1);
}
console.log(`OK: ${files.length} Markdown files, no broken wikilinks or missing source metadata.`);
