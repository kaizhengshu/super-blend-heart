/**
 * mattpocock Pack 专项测试
 * - 投影：skills/pack/mattpocock 恰为全量 25 个技能
 * - 挂载：resolveLoadResult(packIdOverride) → entry=ask-matt / agent=bh-mattpocock
 * - 无重名冲突；permission.skill 覆盖全部 25 名
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveLoadResult,
  toLoadResultPublic,
  applyLoadResultToConfig,
} from "../../.opencode/lib/bh-load-result-lib.js";
import { listSkillNamesUnder } from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** 上游全量 25 个技能（engineering 18 + productivity 7） */
const EXPECTED = [
  // productivity
  "grill-me",
  "grilling",
  "handoff",
  "teach",
  "to-questionnaire",
  "wait-what",
  "writing-for-agents",
  // engineering
  "ask-matt",
  "code-review",
  "codebase-design",
  "diagnosing-bugs",
  "domain-modeling",
  "grill-with-docs",
  "implement",
  "improve-codebase-architecture",
  "prototype",
  "research",
  "resolving-merge-conflicts",
  "setup-matt-pocock-skills",
  "tdd",
  "to-spec",
  "to-tickets",
  "triage",
  "wayfinder",
  "wizard",
];

const expectedSet = new Set(EXPECTED);

// 1) 投影本身：恰为 25 个技能目录
const projected = listSkillNamesUnder(path.join(root, "skills/pack/mattpocock"));
if (projected.length !== EXPECTED.length || EXPECTED.some((n) => !projected.includes(n))) {
  throw new Error(
    `projection mismatch: expected ${EXPECTED.length}, got ${projected.length}: ${projected.join(",")}`,
  );
}

// 2) 挂载结果（packIdOverride，不写盘上 pack-load.yaml）
const lr = resolveLoadResult(root, { mode: "pack", packIdOverride: "mattpocock" });
if (lr.selection.packId !== "mattpocock") throw new Error("selection.packId");
if (lr.coreSlot.packId !== "mattpocock") throw new Error("coreSlot.packId");
if (lr.coreSlot.entry !== "ask-matt") throw new Error("coreSlot.entry");
if (lr.coreSlot.entry_type !== "skill") throw new Error("coreSlot.entry_type");
if (lr.coreSlot.agent !== "bh-mattpocock") throw new Error("coreSlot.agent");
if (lr.errors.length && lr._mount?.error) {
  throw new Error(`mount error: ${lr.errors.join(",")}`);
}

const names = lr.skills.names;
for (const n of EXPECTED) {
  if (!names.includes(n)) throw new Error(`missing mounted skill: ${n}`);
}
const dropped = lr.skills.dropped || [];
for (const d of dropped) {
  if (expectedSet.has(d.name)) throw new Error(`expected skill dropped: ${d.name}`);
}
if (!lr.skills.paths.some((p) => p.replace(/\\/g, "/").endsWith("skills/pack/mattpocock"))) {
  throw new Error("missing skills/pack/mattpocock in paths");
}

const config = { permission: { "*": "allow" } };
applyLoadResultToConfig(config, lr);
const perm = config.permission?.skill;
for (const n of EXPECTED) {
  if (perm?.[n] !== "allow") throw new Error(`permission.skill.${n} != allow`);
}

const pub = toLoadResultPublic(lr);
if (pub._mount) throw new Error("toLoadResultPublic must strip _mount");
console.log(
  JSON.stringify(
    {
      pack: "mattpocock",
      projected: projected.length,
      mountedTotal: names.length,
      entry: pub.coreSlot.entry,
      agent: pub.coreSlot.agent,
    },
    null,
    2,
  ),
);
console.log("test-mattpocock-pack: OK");
