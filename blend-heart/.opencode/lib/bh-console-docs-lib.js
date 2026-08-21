/**
 * 控制台文档索引 — registry doc-index + docs/howto
 */
import fs from "node:fs";
import path from "node:path";
import { resolveEffectiveDocIndex } from "./bh-doc-index-lib.js";

const HOWTO_DIR_REL = "docs/howto";

/**
 * @param {string} blendHeartRoot
 */
export function listHowtoDocs(blendHeartRoot) {
  const dir = path.join(blendHeartRoot, HOWTO_DIR_REL);
  if (!fs.existsSync(dir)) return [];

  const readmeOrder = [];
  const readmePath = path.join(dir, "README.md");
  if (fs.existsSync(readmePath)) {
    const text = fs.readFileSync(readmePath, "utf8");
    for (const m of text.matchAll(/\[[^\]]+\]\(\.\/([^)]+)\)/g)) {
      if (m[1]?.endsWith(".md")) readmeOrder.push(m[1]);
    }
  }

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .map((f) => {
      const rel = `${HOWTO_DIR_REL}/${f}`.replace(/\\/g, "/");
      const title = f.replace(/\.md$/, "");
      return { id: `howto-${title}`, title, path: rel, kind: "howto" };
    });

  const byName = new Map(files.map((f) => [path.basename(f.path), f]));
  /** @type {typeof files} */
  const ordered = [];
  for (const name of readmeOrder) {
    const item = byName.get(name);
    if (item) {
      ordered.push(item);
      byName.delete(name);
    }
  }
  for (const rest of byName.values()) ordered.push(rest);
  return ordered;
}

/**
 * @param {string} blendHeartRoot
 * @param {{ packId?: string|null }} [opts]
 */
export function buildDocsIndex(blendHeartRoot, opts = {}) {
  const effective = resolveEffectiveDocIndex(blendHeartRoot, {
    mode: opts.packId ? "pack" : "guide",
    packId: opts.packId || null,
  });

  const indexEntries = Object.entries(effective.entries || {}).map(([id, e]) => ({
    id,
    summary: e?.summary ?? "",
    when: e?.when ?? "",
    path: String(e?.path || "").replace(/\\/g, "/"),
    kind: e?.kind ?? "index",
  }));

  indexEntries.sort((a, b) => a.id.localeCompare(b.id));

  return {
    howto: listHowtoDocs(blendHeartRoot),
    index: indexEntries,
    indexSources: effective.indexSources ?? null,
  };
}
