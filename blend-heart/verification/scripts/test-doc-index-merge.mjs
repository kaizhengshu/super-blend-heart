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
import { writeUserActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";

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

writeUserActivePack(root, "chat");
const chat = resolveLoadResult(root, { mode: "pack" });
if (!chat.contextPack.indexSources?.public) {
  throw new Error("chat: missing indexSources.public");
}
if (chat.contextPack.indexSources.pack !== "packs/chat/doc-index.yaml") {
  throw new Error(`chat: expected pack overlay, got ${chat.contextPack.indexSources.pack}`);
}
if (chat.contextPack.session?.length) {
  throw new Error("chat: session must be empty (no presets)");
}
if (!chat.contextPack.onDemand?.length) {
  throw new Error("chat: onDemand empty");
}

writeUserActivePack(root, "bmad");
const bmad = resolveLoadResult(root, { mode: "pack" });
if (bmad.contextPack.indexSources?.pack !== "packs/bmad/doc-index.yaml") {
  throw new Error(`bmad pack source: ${bmad.contextPack.indexSources?.pack}`);
}
if (!bmad.contextPack.onDemand.some((e) => e.id === "bmad-workflow-map")) {
  throw new Error("bmad-workflow-map missing from onDemand");
}
if (!bmad.contextPack.onDemand.some((e) => e.id === "doc-paths")) {
  throw new Error("public entries should remain after pack overlay");
}

writeUserActivePack(root, "bh-dev-assist");
const da = resolveLoadResult(root, { mode: "pack" });
if (da.contextPack.indexSources?.pack !== "packs/bh-dev-assist/doc-index.yaml") {
  throw new Error("bh-dev-assist overlay missing");
}
if (!da.contextPack.onDemand.some((e) => e.id === "bh-hourly-cross-impact")) {
  throw new Error("cross-impact should be on bh-dev-assist overlay");
}
if (!da.contextPack.onDemand.some((e) => e.id === "doc-java-backend")) {
  throw new Error("java stack should be on bh-dev-assist overlay");
}

const catalog = formatDocIndexCatalogText(bmad.contextPack);
if (!catalog.includes(DOC_INDEX_MARKER)) {
  throw new Error("catalog missing marker");
}
if (!catalog.includes("bmad-workflow-map")) {
  throw new Error("catalog missing pack entry");
}
if (catalog.includes("bh-hourly-cross-impact")) {
  throw new Error("bmad catalog should not include bh-dev-assist-only hourly");
}

const guide = resolveLoadResult(root, { mode: "guide" });
if (guide.contextPack.session.length || guide.contextPack.onDemand.length) {
  throw new Error("guide should not load doc-index session/onDemand");
}

writeUserActivePack(root, "bh-dev-assist");
console.log("test-doc-index-merge: OK");
