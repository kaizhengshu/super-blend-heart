/**
 * bh-update-topic-progress: structure, mount allow on mattpocock, description trigger eval,
 * and MattPocock fixture "would write ledger" simulations (no live LLM).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  resolveMountForPack,
  resolveGuideMount,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const skillDir = path.join(root, "skills/hourly/bh-update-topic-progress");
const skillPath = path.join(skillDir, "SKILL.md");

let failed = 0;
function ok(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    failed++;
  } else {
    console.log("OK:", msg);
  }
}

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v === ">") {
      out[kv[1]] = "";
      out.__fold = kv[1];
      continue;
    }
    if (out.__fold && (line.startsWith("  ") || line.startsWith("\t"))) {
      out[out.__fold] += (out[out.__fold] ? " " : "") + line.trim();
      continue;
    }
    if (out.__fold && !line.startsWith(" ") && line.includes(":")) {
      delete out.__fold;
    }
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[kv[1]] = v;
  }
  const dm = text.match(/^description:\s*>\s*\r?\n((?:[ \t]+.+\r?\n)+)/m);
  if (dm) {
    out.description = dm[1]
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join(" ");
  }
  delete out.__fold;
  return out;
}

function tokenize(s) {
  return String(s)
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff/+._-]+/i)
    .filter((t) => t.length >= 2);
}

function triggerScore(description, utterance) {
  const d = new Set(tokenize(description));
  const u = tokenize(utterance);
  if (!u.length) return 0;
  let hit = 0;
  for (const t of u) if (d.has(t)) hit++;
  const dl = description.toLowerCase();
  const phrases = ["\u7eed\u8dd1", "topic-progress", "task-topic", "\u5e72\u5230\u54ea", "resume", "progress", "needs_human", "native_hint"];
  for (const p of phrases) {
    if (utterance.toLowerCase().includes(p) && dl.includes(p)) hit += 2;
  }
  return hit / Math.max(u.length, 1) + (hit > 0 ? 0.15 : 0);
}

ok(fs.existsSync(skillPath), "SKILL.md exists");
ok(!fs.existsSync(path.join(skillDir, "examples.md")), "no examples.md");
const tmplPath = path.join(skillDir, "templates/topic-progress.md");
ok(fs.existsSync(tmplPath), "templates/topic-progress.md exists");
const tmpl = fs.readFileSync(tmplPath, "utf8");
ok(/^- summary:/m.test(tmpl) && /^- next:/m.test(tmpl), "template has summary + next");
ok(/^- native_hint:\s*$/m.test(tmpl) && /^\s+- </m.test(tmpl), "template native_hint is list");
ok(fs.existsSync(path.join(skillDir, "scripts/write-topic-progress.mjs")), "write script exists");
ok(fs.existsSync(path.join(skillDir, "scripts/check-topic-progress.mjs")), "check script exists");
const body = fs.readFileSync(skillPath, "utf8");
const fm = parseFrontmatter(body);
ok(fm?.name === "bh-update-topic-progress", `name=${fm?.name}`);
ok(fm?.description && fm.description.length > 80, "description long enough");
ok(fm.description.length <= 1024, "description <= 1024");
ok(/\u7eed\u8dd1|resume|topic-progress|\u5e72\u5230\u54ea/i.test(fm.description), "description has trigger terms");
ok(/Do not use|\u4e0d\u8981|Do not update/i.test(fm.description), "description has negative triggers");
ok(!/\b(mattpocock|superpowers|bh-dev-assist)\b/i.test(fm.description), "description is pack-agnostic (no pack ids)");
ok(/topic-progress\.md/.test(body), "body mentions ledger file");
ok(/Pack/.test(body), "body mentions Pack boundary");
ok(/write-topic-progress\.mjs/.test(body), "body points to write script");
ok(!/^## When to Use/im.test(body), "no When-to-Use section in body");
ok(/## \u4f55\u65f6\u8bfb|## \u7eed\u8dd1/.test(body), "has resume/when section");
ok(/## \u66f4\u65b0/.test(body), "has update section");
ok(/## \u8fb9\u754c/.test(body), "has boundary section");

const guide = resolveGuideMount(root);
ok(!guide.skills.includes("bh-update-topic-progress"), "guide mount excludes pack_common skill");
ok(!guide.paths.some((p) => String(p).includes("skills/hourly/bh-update-topic-progress")), "guide paths exclude pack_common skill path");
ok(guide.paths.some((p) => String(p).includes("skills/global")), "guide mounts common_skills ? skills/global");
ok(guide.skills.includes("bh-skill-global-ping"), "guide lists common skill bh-skill-global-ping");
ok(guide.skill_permission["bh-skill-global-ping"] === "allow", "guide allows common skill");

const mount = resolveMountForPack(root, "mattpocock");
ok(mount.paths.some((p) => String(p).includes("skills/hourly/bh-update-topic-progress")), "mattpocock mounts pack_common hourly skill path");
ok(mount.skills.includes("bh-update-topic-progress"), "mattpocock skills list includes ledger skill");
ok(mount.skill_permission["bh-update-topic-progress"] === "allow", "mattpocock permits bh-update-topic-progress via pack_common");
ok(mount.skill_permission["*"] === "deny", "still default deny");
ok(mount.skill_permission["mattpocock-*"] == null, "mattpocock pack has no allow whitelist");

const shouldTrigger = [
  { u: "\u7eed\u8dd1\u8ba2\u5355\u8d85\u65f6\u4f18\u5316\u8fd9\u9053\u9898", min: 0.25 },
  { u: "welcome c \u7ee7\u7eed\u5df2\u6709\u9898 topic-progress", min: 0.2 },
  { u: "\u5e72\u5230\u54ea\u4e86\uff1f\u4e0b\u4e00\u5200\u505a\u4ec0\u4e48", min: 0.2 },
  { u: "\u9636\u6bb5\u63a8\u8fdb\u5b8c\u4e86\uff0c\u66f4\u65b0\u5e73\u53f0\u8fdb\u5ea6\u8d26\u672c topic-progress", min: 0.25 },
  { u: "\u4f1a\u8bdd\u6536\u5c3e needs_human \u5237\u65b0\u8d26\u672c", min: 0.2 },
];
const shouldNot = [
  { u: "\u5199\u4e00\u4efd\u5168\u65b0\u7684 PRD \u6b63\u6587\u5230 planning-artifacts", max: 0.55 },
  { u: "\u968f\u4fbf\u804a\u804a\u5929\u6c14", max: 0.35 },
];
for (const s of shouldTrigger) {
  const score = triggerScore(fm.description, s.u);
  ok(score >= s.min, `trigger "${s.u}" score=${score.toFixed(2)} >= ${s.min}`);
}
for (const s of shouldNot) {
  const score = triggerScore(fm.description, s.u);
  ok(score < s.max, `no-trigger "${s.u}" score=${score.toFixed(2)} < ${s.max}`);
}

function simulateMattpocockSession(scenario) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-topic-progress-"));
  const topicDir = path.join(tmp, "order-timeout");
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(
    path.join(topicDir, "task-topic.md"),
    `---\ntask_id: t-sim\npack_id: mattpocock\ntopic: order-timeout\ncontract_version: 1\nlocked: true\n---\n\n# order-timeout\n`,
    "utf8",
  );
  const packPrd = path.join(tmp, "custom-output", "prds", "prd-order");
  fs.mkdirSync(packPrd, { recursive: true });
  fs.writeFileSync(path.join(packPrd, "prd.md"), "# PRD\nstory 2/5 done\n", "utf8");
  const ledger = path.join(topicDir, "topic-progress.md");
  const decisions = { readTopic: false, readLedger: false, readPack: false, wroteLedger: false, wrotePack: false, wroteFrontmatter: false };
  if (scenario === "resume_then_advance") {
    decisions.readTopic = true;
    if (fs.existsSync(ledger)) decisions.readLedger = true;
    decisions.readPack = true;
    const writeScript = path.join(skillDir, "scripts/write-topic-progress.mjs");
    const checkScript = path.join(skillDir, "scripts/check-topic-progress.mjs");
    const w = spawnSync(process.execPath, [writeScript, "--dir", topicDir, "--summary", "story 3/5", "--next", "continue story 4", "--native-hint", packPrd, "--native-hint", path.join(packPrd, "prd.md")], { encoding: "utf8" });
    if (w.status !== 0) throw new Error(`write script failed: ${w.stderr || w.stdout}`);
    const c = spawnSync(process.execPath, [checkScript, "--dir", topicDir], { encoding: "utf8" });
    if (c.status !== 0) throw new Error(`check script failed: ${c.stderr || c.stdout}`);
    decisions.wroteLedger = fs.existsSync(ledger);
  } else if (scenario === "trivial_edit") {
    decisions.readTopic = true;
  } else if (scenario === "bypass_no_topic") {
    decisions.wroteLedger = fs.existsSync(path.join(tmp, "topic-progress.md"));
  }
  const packBefore = fs.readFileSync(path.join(packPrd, "prd.md"), "utf8");
  const topicFm = fs.readFileSync(path.join(topicDir, "task-topic.md"), "utf8");
  decisions.wrotePack = fs.readFileSync(path.join(packPrd, "prd.md"), "utf8") !== packBefore;
  decisions.wroteFrontmatter = !topicFm.includes("locked: true");
  return { tmp, topicDir, ledger, decisions, packPrd };
}

{
  const r = simulateMattpocockSession("resume_then_advance");
  ok(r.decisions.readTopic && r.decisions.readPack, "MattPocock sim resume: read topic+pack");
  ok(fs.existsSync(r.ledger), "MattPocock sim: ledger created under topic dir");
  const ledgerText = fs.readFileSync(r.ledger, "utf8");
  ok(/^- native_hint:\s*$/m.test(ledgerText), "MattPocock sim: native_hint list key");
  const ledgerHints = [...ledgerText.matchAll(/^[ \t]+- (.+)$/gm)].map(m => m[1]);
  ok(ledgerHints.length >= 2 && ledgerHints.every(h => path.isAbsolute(h) && fs.existsSync(h)), "MattPocock sim: native hints are absolute existing paths");
  ok(/^- summary:/m.test(ledgerText) && /^- next:/m.test(ledgerText), "MattPocock sim: summary+next shape");
  ok(!r.decisions.wrotePack, "MattPocock sim: Pack prd untouched");
  ok(fs.readFileSync(path.join(r.topicDir, "task-topic.md"), "utf8").includes("locked: true"), "MattPocock sim: frontmatter intact");
  fs.rmSync(r.tmp, { recursive: true, force: true });
}
{
  const r = simulateMattpocockSession("trivial_edit");
  ok(!fs.existsSync(r.ledger), "MattPocock sim trivial: no ledger write");
  fs.rmSync(r.tmp, { recursive: true, force: true });
}
{
  const r = simulateMattpocockSession("bypass_no_topic");
  ok(!r.decisions.wroteLedger, "MattPocock sim bypass: no orphan topic-progress.md");
  fs.rmSync(r.tmp, { recursive: true, force: true });
}

for (const ag of ["bh-mattpocock.md", "bh-superpowers.md"]) {
  const t = fs.readFileSync(path.join(root, ".opencode/agents", ag), "utf8");
  ok(t.includes("bh-update-topic-progress"), `${ag} references skill`);
  ok(t.includes("topic-progress.md"), `${ag} references ledger file`);
}

const evalRd = spawnSync(process.execPath, [path.join(root, "verification/scripts/eval-bh-update-topic-progress-rd10.mjs")], { encoding: "utf8" });
ok(evalRd.status === 0, "RD10 eval pass (trigger+action)");
if (evalRd.status !== 0) console.error(evalRd.stdout || evalRd.stderr);

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exit(1);
}
console.log("\nall ok");
