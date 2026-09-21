import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkTopic,
  deleteTopic,
  findTopicDirectory,
  initTopic,
  parseFrontmatterFile,
  CONTRACT_FILE,
} from "../../.opencode/lib/bh-topic-contract-lib.js";

const blendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-topic-"));

fs.mkdirSync(path.join(tmp, "registry"), { recursive: true });
fs.mkdirSync(path.join(tmp, "control"), { recursive: true });
fs.mkdirSync(path.join(tmp, "config"), { recursive: true });

fs.writeFileSync(
  path.join(tmp, "registry/packs.yaml"),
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
  demo-pack:
    entry: x
    entry_type: agent
    output: design-docs/demo-pack
    skills: []
    route_id: "9"
  fixture-docs:
    entry: fixture-agent
    entry_type: skill
    output: design-docs/fixture-docs
    skills: []
    route_id: "2"
`,
  "utf8",
);
fs.writeFileSync(
  path.join(tmp, "control/pack-load.yaml"),
  "disabled_packs: []\n",
  "utf8",
);
fs.writeFileSync(
  path.join(tmp, "config/project_map.md"),
  "| 系统ID | 系统名 |\n|--------|--------|\n| mall-meta | 品牌规格 |\n",
  "utf8",
);
fs.mkdirSync(path.join(tmp, "design-docs", "bh-dev-assist"), { recursive: true });
fs.mkdirSync(path.join(tmp, "design-docs", "demo-pack"), { recursive: true });

// demo-pack artifact-seed + anchor templates
const demoPackRoot = path.join(tmp, "packs", "demo-pack");
const demoTpl = path.join(demoPackRoot, "_template");
fs.mkdirSync(demoTpl, { recursive: true });
fs.writeFileSync(
  path.join(demoPackRoot, "artifact-seed.yaml"),
  `artifact_seed_version: 1
templates_dir: _template
once:
  - from: plan.md
    to: plan.md
inject_blocks:
  - file: plan.md
    start: "<!-- bh-artifact-seed:systems -->"
    end: "<!-- /bh-artifact-seed:systems -->"
    row: "| {{system_id}} | seeded |"
`,
  "utf8",
);
fs.writeFileSync(
  path.join(demoTpl, "plan.md"),
  `# Plan {{topic}}

| 系统 |
|------|
<!-- bh-artifact-seed:systems -->
<!-- /bh-artifact-seed:systems -->
`,
  "utf8",
);

const root = tmp;

// —— 最小契约：pack_id + 可选 system_ids；无 workflow/mode/intensity ——
const created = initTopic(root, {
  pack_id: "bh-dev-assist",
  topic: "样例题",
  system_ids: ["mall-meta"],
});
if (!fs.existsSync(created.contractPath)) throw new Error("contract missing");

const parsed0 = parseFrontmatterFile(fs.readFileSync(created.contractPath, "utf8"));
if (!parsed0?.meta?.pack_id || parsed0.meta.pack_id !== "bh-dev-assist") {
  throw new Error("expected pack_id in contract");
}
if ("workflow" in parsed0.meta || "mode" in parsed0.meta || "intensity" in parsed0.meta) {
  throw new Error("forbidden legacy fields in new contract");
}
if (
  !Array.isArray(parsed0.meta.system_ids) ||
  parsed0.meta.system_ids[0] !== "mall-meta"
) {
  throw new Error("expected system_ids when passed");
}
if (parsed0.meta.topic !== "样例题") throw new Error("topic field should stay human name");
if (path.basename(created.dir) !== parsed0.meta.task_id) {
  throw new Error("dir name must equal task_id");
}
if (!String(parsed0.meta.task_id).startsWith("样例题-t")) {
  throw new Error("task_id should include topic slug: " + parsed0.meta.task_id);
}

let r = checkTopic(root, { topic: "样例题", pack_id: "bh-dev-assist", expectActive: true });
if (!r.ok) throw new Error("expected ok: " + JSON.stringify(r.errors));
r = checkTopic(root, {
  topic: parsed0.meta.task_id,
  pack_id: "bh-dev-assist",
  expectActive: true,
});
if (!r.ok) throw new Error("check by task_id failed: " + JSON.stringify(r.errors));

// 无 artifact-seed.yaml → seeded 空（tmp 树里的 bh-dev-assist 未配置 seed）
if (created.seeded?.length) {
  throw new Error("expected empty seeded without artifact-seed.yaml, got " + created.seeded.join(","));
}

// —— legacy topic-init.yaml 兼容 ——
const legacyPack = path.join(tmp, "packs", "legacy-seed");
fs.mkdirSync(path.join(legacyPack, "_template"), { recursive: true });
fs.writeFileSync(
  path.join(tmp, "registry/packs.yaml"),
  fs.readFileSync(path.join(tmp, "registry/packs.yaml"), "utf8").replace(
    "demo-pack:",
    `legacy-seed:
    entry: x
    entry_type: agent
    output: design-docs/legacy-seed
    skills: []
    route_id: "8"
  demo-pack:`,
  ),
  "utf8",
);
fs.mkdirSync(path.join(tmp, "design-docs", "legacy-seed"), { recursive: true });
fs.writeFileSync(
  path.join(legacyPack, "topic-init.yaml"),
  `topic_init_version: 1
templates_dir: _template
once:
  - from: note.md
    to: note.md
`,
  "utf8",
);
fs.writeFileSync(path.join(legacyPack, "_template", "note.md"), "# {{topic}}\n", "utf8");
const legacyInit = initTopic(root, {
  pack_id: "legacy-seed",
  topic: "legacy-demo",
});
if (!legacyInit.seeded.includes("note.md")) {
  throw new Error("legacy topic-init.yaml should still seed, got " + JSON.stringify(legacyInit.seeded));
}

// —— demo-pack seed + inject_blocks ——
const demoInit = initTopic(root, {
  pack_id: "demo-pack",
  topic: "seed-demo",
  system_ids: ["mall-meta"],
});
if (!demoInit.seeded.includes("plan.md")) {
  throw new Error("expected plan.md seeded, got " + JSON.stringify(demoInit.seeded));
}
const planText = fs.readFileSync(path.join(demoInit.dir, "plan.md"), "utf8");
if (!planText.includes("| mall-meta | seeded |")) {
  throw new Error("inject_blocks did not expand row: " + planText);
}

// —— T03: task_id/目录名不一致 ——
fs.writeFileSync(
  created.contractPath,
  `---\ntask_id: wrong-id\npack_id: bh-dev-assist\ntopic: 样例题\nsystem_ids:\n  - mall-meta\ncontract_version: 1\nlocked: true\n---\n\n# x\n`,
  "utf8",
);
r = checkTopic(root, { topic: "样例题", pack_id: "bh-dev-assist" });
if (r.ok || !r.errors.some((e) => e.code === "T03")) {
  throw new Error("expected T03");
}

// —— 硬切：workflow 或缺 pack_id → 失败 ——
fs.writeFileSync(
  created.contractPath,
  `---\ntask_id: ${path.basename(created.dir)}\nworkflow: bh-dev-assist\ntopic: 样例题\ncontract_version: 1\nlocked: true\n---\n\n# x\n`,
  "utf8",
);
r = checkTopic(root, { topic: "样例题", pack_id: "bh-dev-assist" });
if (r.ok || !r.errors.some((e) => e.code === "T04" && e.message.includes("workflow"))) {
  throw new Error("expected T04 for workflow field, got " + JSON.stringify(r.errors));
}

fs.writeFileSync(
  created.contractPath,
  `---\ntask_id: ${path.basename(created.dir)}\ntopic: 样例题\ncontract_version: 1\nlocked: true\n---\n\n# x\n`,
  "utf8",
);
r = checkTopic(root, { topic: "样例题", pack_id: "bh-dev-assist" });
if (r.ok || !r.errors.some((e) => e.code === "T04" && e.message.includes("pack_id"))) {
  throw new Error("expected T04 for missing pack_id");
}

// restore valid contract + T05 pack_id 与路径不一致
fs.rmSync(created.dir, { recursive: true, force: true });
const restored = initTopic(root, {
  pack_id: "bh-dev-assist",
  topic: "样例题",
  system_ids: ["mall-meta"],
  force: true,
});
fs.writeFileSync(
  restored.contractPath,
  `---\ntask_id: ${restored.meta.task_id}\npack_id: fixture-docs\ntopic: 样例题\nsystem_ids:\n  - mall-meta\ncontract_version: 1\nlocked: true\n---\n\n# 样例题\n`,
  "utf8",
);
r = checkTopic(root, { topic: "样例题", pack_id: "bh-dev-assist" });
if (r.ok || !r.errors.some((e) => e.code === "T05")) {
  throw new Error("expected T05 for pack_id/path mismatch");
}

// T06（active_pack 与题 pack 不符）已随 active_pack 删除而废弃；expectActive 不再产出校验错误。

// —— 无契约目录：findTopicDirectory / deleteTopic 应按 legacy-<pack>-<name> 解析并删除 ——
const noContractDir = path.join(root, "design-docs", "bh-dev-assist", "no-contract-t20260824");
fs.mkdirSync(noContractDir, { recursive: true });
fs.writeFileSync(path.join(noContractDir, "note.md"), "# no contract\n", "utf8");
const legacyId = "legacy-bh-dev-assist-no-contract-t20260824";
const foundNoContract = findTopicDirectory(root, legacyId);
if (!foundNoContract || path.basename(foundNoContract.dir) !== "no-contract-t20260824") {
  throw new Error("expected findTopicDirectory to resolve contract-less dir by legacy id");
}
const delNoContract = deleteTopic(root, legacyId);
if (!delNoContract.ok) {
  throw new Error("expected deleteTopic ok for contract-less dir: " + JSON.stringify(delNoContract));
}
if (fs.existsSync(noContractDir)) {
  throw new Error("expected contract-less dir removed");
}

// —— legacy index.md（目录名 ≠ task_id）：按 meta.task_id 解析 ——
const legacyDir = path.join(root, "design-docs", "bh-dev-assist", "legacy-folder");
fs.mkdirSync(legacyDir, { recursive: true });
fs.writeFileSync(
  path.join(legacyDir, "index.md"),
  "---\ntask_id: legacy-task-42\ntopic: legacy-folder\npack_id: bh-dev-assist\n---\n\n# legacy\n",
  "utf8",
);
const foundLegacy = findTopicDirectory(root, "legacy-task-42");
if (!foundLegacy || path.basename(foundLegacy.dir) !== "legacy-folder") {
  throw new Error("expected findTopicDirectory to resolve legacy index.md by task_id");
}
fs.rmSync(legacyDir, { recursive: true, force: true });

console.log(JSON.stringify({ ok: true, contract: CONTRACT_FILE, tmp }, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
