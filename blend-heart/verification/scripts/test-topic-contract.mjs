import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkTopic,
  initTopic,
  parseFrontmatterFile,
  CONTRACT_FILE,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

const blendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-topic-"));
const packsDir = path.join(tmp, "config");
fs.mkdirSync(packsDir, { recursive: true });
fs.writeFileSync(
  path.join(packsDir, "packs.yaml"),
  `
packs_version: 1
common_skills: []
packs:
  bh-dev-assist:
    entry: x
    entry_type: agent
    output: design-docs/bh-dev-assist
    skills: []
    route_id: "1"
`,
  "utf8",
);
fs.writeFileSync(
  path.join(packsDir, "user.yaml"),
  "active_pack: bh-dev-assist\nenabled_packs:\n  - bh-dev-assist\n",
  "utf8",
);
fs.writeFileSync(
  path.join(packsDir, "project_map.md"),
  "| 系统ID | 系统名 |\n|--------|--------|\n| mall-meta | 品牌规格 |\n",
  "utf8",
);
// design-docs relative to tmp/config's parent = tmp
fs.mkdirSync(path.join(tmp, "design-docs", "bh-dev-assist"), { recursive: true });

// Point resolve: pack output is ../design-docs from blend root = tmp
const root = tmp;

const created = initTopic(root, {
  workflow: "bh-dev-assist",
  topic: "样例题",
  system_ids: ["mall-meta"],
});
if (!fs.existsSync(created.contractPath)) throw new Error("contract missing");

let r = checkTopic(root, { topic: "样例题", workflow: "bh-dev-assist", expectActive: true });
if (!r.ok) throw new Error("expected ok: " + JSON.stringify(r.errors));

// T03: mismatch topic inside file
const bad = parseFrontmatterFile(fs.readFileSync(created.contractPath, "utf8"));
bad.meta.topic = "别的名字";
fs.writeFileSync(
  created.contractPath,
  `---\nworkflow: bh-dev-assist\ntopic: 别的名字\nsystem_ids:\n  - mall-meta\nmode: new\nintensity: full\nsensitivity: normal\ncontract_version: 1\nlocked: true\n---\n\n# x\n`,
  "utf8",
);
r = checkTopic(root, { topic: "样例题", workflow: "bh-dev-assist" });
if (r.ok || !r.errors.some((e) => e.code === "T03")) {
  throw new Error("expected T03");
}

// restore + T06
fs.rmSync(path.dirname(created.contractPath), { recursive: true, force: true });
initTopic(root, {
  workflow: "bh-dev-assist",
  topic: "样例题",
  system_ids: ["mall-meta"],
  force: true,
});
fs.writeFileSync(path.join(packsDir, "user.yaml"), "active_pack: bmad\nenabled_packs:\n  - bh-dev-assist\n  - bmad\n", "utf8");
// need bmad in packs for readActivePack? readActivePack returns bmad even if unknown with +unknown
r = checkTopic(root, { topic: "样例题", workflow: "bh-dev-assist", expectActive: true });
if (r.ok || !r.errors.some((e) => e.code === "T06")) {
  throw new Error("expected T06 got " + JSON.stringify(r.errors));
}

console.log(JSON.stringify({ ok: true, contract: CONTRACT_FILE, tmp }, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
