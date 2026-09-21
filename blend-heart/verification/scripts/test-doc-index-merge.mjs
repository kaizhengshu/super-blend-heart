/**
 * doc-index merge + catalog format smoke test
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  mergeDocIndexDocs,
  formatDocIndexCatalogText,
  DOC_INDEX_MARKER,
} from "../../.opencode/lib/bh-doc-index-lib.js";
import { resolveLoadResult } from "../../.opencode/lib/bh-load-result-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const pub = {
  entries: {
    a: { summary: "A", path: "a.md", when: "wa" },
    b: { summary: "B", path: "b.md", when: "wb" },
    c: { summary: "C", path: "c.md", when: "wc" },
  },
};
const pack = {
  exclude_ids: ["b"],
  entries: {
    a: { summary: "A-pack", path: "a2.md", when: "wa2" },
    "pack-x": { summary: "X", path: "x.md", when: "wx" },
  },
};
const merged = mergeDocIndexDocs(pub, pack);
if (merged.entries.b) throw new Error("exclude failed");
if (merged.entries.a.summary !== "A-pack") throw new Error("override failed");
if (!merged.entries["pack-x"]) throw new Error("pack entry missing");
if (merged.presets) throw new Error("presets must be gone");

for (const id of ["chat", "superpowers", "mattpocock"]) {
  const lr = resolveLoadResult(root, { mode: "pack", packIdOverride: id });
  if (lr.contextPack.indexSources?.pack !== 'packs/' + id + '/doc-index.yaml') throw Error('Missing overlay ' + id);
  if (!lr.contextPack.onDemand.some(e => e.id === 'doc-paths')) throw Error('Missing public entries');
  if (id !== 'chat' && !lr.contextPack.onDemand.some(e => e.id === id + '-workflow-map')) throw Error('Missing Pack entry');
  const catalog = formatDocIndexCatalogText(lr.contextPack);
  if (!catalog.includes(DOC_INDEX_MARKER)) throw Error('Missing catalog marker');
}
const guide = resolveLoadResult(root, { mode: "guide" });
if (guide.contextPack.session.length || guide.contextPack.onDemand.length) throw Error('Guide loaded Pack docs');
console.log('test-doc-index-merge: OK');
