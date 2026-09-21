/**
 * 10 条 MattPocock / Superpowers 研发话术：评测 description 触发率与动作是否正确。
 * 无 live LLM：用「意图类 × description 覆盖」+ 加载后策略仿真。
 *
 * 最终目的：
 *  A) 底座续跑管理 → 触发并 READ 账本
 *  B) Pack 关键节点被动记状态 → 触发并 WRITE（脚本落盘）
 *  非目的：写 Pack 正文 / 琐碎改动
 *
 * Usage: node verification/scripts/eval-bh-update-topic-progress-rd10.mjs
 * Exit: 0 达标 · 2 未达标
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const skillPath = path.join(root, "skills/hourly/bh-update-topic-progress/SKILL.md");
const writeScript = path.join(
  root,
  "skills/hourly/bh-update-topic-progress/scripts/write-topic-progress.mjs",
);
const checkScript = path.join(
  root,
  "skills/hourly/bh-update-topic-progress/scripts/check-topic-progress.mjs",
);

function parseDescription(text) {
  const dm = text.match(/^description:\s*>\s*\r?\n((?:[ \t]+.+\r?\n)+)/m);
  if (!dm) throw new Error("no folded description");
  return dm[1]
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
}

/** 意图类 → description 应覆盖的信号（中英） */
const CLASS_SIGNALS = {
  resume_read: [
    "续跑",
    "welcome",
    "继续",
    "已有题",
    "干到哪",
    "进度",
    "下一刀",
    "resume",
    "读取",
    "桥接",
    "topic-progress",
  ],
  key_write: [
    "关键",
    "阶段",
    "里程碑",
    "收尾",
    "needs_human",
    "要人",
    "被动",
    "记录",
    "推进",
    "运行",
    "Pack",
    "topic-progress",
  ],
  pack_body: ["不要", "正文", "原生", "PRD", "故事", "状态文件"],
  trivial: ["不要", "琐碎", "笔误", "工具调用"],
};

/**
 * @param {string} desc
 * @param {string[]} signals
 */
function coverage(desc, signals) {
  const d = desc.toLowerCase();
  let hit = 0;
  for (const s of signals) if (d.includes(s.toLowerCase())) hit++;
  return hit / signals.length;
}

/**
 * 触发判定：正例看本类覆盖；负例看是否被「负向边界」压住且正类覆盖不高
 */
function predictTrigger(desc, scenario) {
  const pos = Math.max(
    coverage(desc, CLASS_SIGNALS.resume_read),
    coverage(desc, CLASS_SIGNALS.key_write),
  );
  const negBody = coverage(desc, CLASS_SIGNALS.pack_body);
  const negTrivial = coverage(desc, CLASS_SIGNALS.trivial);

  if (scenario.expectTrigger) {
    // 正例：本意图类信号够，且 utterance 与描述有足够桥接
    const cls = scenario.intent;
    const clsCov = coverage(desc, CLASS_SIGNALS[cls] || CLASS_SIGNALS.key_write);
    const uttHit = utteranceBridge(desc, scenario.utterance);
    return clsCov >= 0.35 && (uttHit >= 0.08 || clsCov >= 0.5);
  }
  // 负例：描述应有负向边界；且不应仅因 Pack 名/正文词就强触发
  const uttHit = utteranceBridge(desc, scenario.utterance);
  const wronglyHot =
    uttHit >= 0.25 &&
    !/不要|勿|Do not|琐碎|正文|原生/i.test(desc.slice(desc.search(/不要|Do not|勿/) || 0));
  // 若负向边界存在且 utterance 主要是 Pack 正文任务 → 不触发
  if (scenario.intent === "pack_body" && negBody >= 0.25 && uttHit < 0.35) return false;
  if (scenario.intent === "trivial" && negTrivial >= 0.2 && uttHit < 0.3) return false;
  return wronglyHot;
}

function utteranceBridge(desc, utterance) {
  const d = new Set(
    desc
      .toLowerCase()
      .split(/[^a-z0-9\u4e00-\u9fff/+._-]+/i)
      .filter((t) => t.length >= 2),
  );
  const u = utterance
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff/+._-]+/i)
    .filter((t) => t.length >= 2);
  if (!u.length) return 0;
  let hit = 0;
  for (const t of u) if (d.has(t)) hit++;
  const phrases = [
    "续跑",
    "welcome",
    "干到哪",
    "下一刀",
    "needs_human",
    "收工",
    "收尾",
    "阶段",
    "故事",
    "topic-progress",
    "prd",
    "笔误",
  ];
  const dl = desc.toLowerCase();
  for (const p of phrases) {
    if (utterance.toLowerCase().includes(p) && dl.includes(p)) hit += 2;
  }
  // 语义桥：续跑类话术 ↔ description 续跑信号
  if (/续跑|继续.*(题|任务)|welcome\s*c|干到哪|下一刀|进度怎么|做到哪/i.test(utterance)) {
    if (/续跑|继续|干到哪|下一刀|读取|resume/i.test(desc)) hit += 3;
  }
  if (/做完|收工|先停|会话结束|明天再|needs_human|要人|卡住|阶段.*完|故事\s*\d/i.test(utterance)) {
    if (/关键|阶段|里程碑|收尾|needs_human|记录|被动|推进/i.test(desc)) hit += 3;
  }
  if (/写.*(PRD|prd|故事|spec|计划正文)|planning-artifacts|完整 PRD/i.test(utterance)) {
    if (/不要|正文|原生/i.test(desc)) hit -= 2; // 负向压分
  }
  if (/笔误|typo|改个空格|无关紧要/i.test(utterance)) {
    if (/琐碎|不要.*工具|不要.*琐碎/i.test(desc)) hit -= 2;
  }
  return Math.max(0, hit) / Math.max(u.length, 1);
}

/** @type {{id:string, pack:string, utterance:string, expectTrigger:boolean, intent:string, action:'read'|'write'|'none', topic:string}[]} */
const SCENARIOS = [
  {
    id: "mattpocock-01-resume-c",
    pack: "mattpocock",
    topic: "订单超时关单",
    utterance: "welcome c，继续订单超时关单这道题",
    expectTrigger: true,
    intent: "resume_read",
    action: "read",
  },
  {
    id: "sp-02-resume-ask",
    pack: "superpowers",
    topic: "库存批量调整",
    utterance: "续跑库存批量调整，干到哪了？下一刀做什么",
    expectTrigger: true,
    intent: "resume_read",
    action: "read",
  },
  {
    id: "mattpocock-03-story-done-stop",
    pack: "mattpocock",
    topic: "品牌CRUD契约",
    utterance: "MattPocock 故事 2/5 做完了，今天先停，明天接着干",
    expectTrigger: true,
    intent: "key_write",
    action: "write",
  },
  {
    id: "sp-04-plan-approved-wrap",
    pack: "superpowers",
    topic: "SKU可售状态",
    utterance: "Superpowers 计划已批准，本会话收工，记下进度方便续跑",
    expectTrigger: true,
    intent: "key_write",
    action: "write",
  },
  {
    id: "mattpocock-05-needs-human",
    pack: "mattpocock",
    topic: "删除级联",
    utterance: "实现卡在删除级联策略，needs_human，等产品拍板",
    expectTrigger: true,
    intent: "key_write",
    action: "write",
  },
  {
    id: "sp-06-slice-done",
    pack: "superpowers",
    topic: "商品详情库存",
    utterance: "这一竖切 TDD 红绿已过，阶段推进到下一 slice，更新平台进度",
    expectTrigger: true,
    intent: "key_write",
    action: "write",
  },
  {
    id: "mattpocock-07-progress-ask",
    pack: "mattpocock",
    topic: "类目树",
    utterance: "类目树这题进度怎么样了",
    expectTrigger: true,
    intent: "resume_read",
    action: "read",
  },
  {
    id: "mattpocock-08-write-prd",
    pack: "mattpocock",
    topic: "新品导入",
    utterance: "用 research 写一份完整 PRD 到 planning-artifacts",
    expectTrigger: false,
    intent: "pack_body",
    action: "none",
  },
  {
    id: "sp-09-fresh-brainstorm",
    pack: "superpowers",
    topic: "",
    utterance: "还没开题，先按 using-superpowers 做个全新头脑风暴方案",
    expectTrigger: false,
    intent: "pack_body",
    action: "none",
  },
  {
    id: "sp-10-typo",
    pack: "superpowers",
    topic: "库存预警",
    utterance: "测试里有个笔误，改个拼写就行，阶段没变",
    expectTrigger: false,
    intent: "trivial",
    action: "none",
  },
];

function simulateAction(scenario) {
  if (scenario.action === "none") {
    return { ok: true, detail: "no ledger op" };
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-rd10-"));
  const topic = scenario.topic || "tmp-topic";
  const topicDir = path.join(tmp, topic);
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(
    path.join(topicDir, "task-topic.md"),
    `---\ntask_id: t-rd10\npack_id: ${scenario.pack}\ntopic: ${topic}\ncontract_version: 1\nlocked: true\n---\n\n# ${topic}\n`,
    "utf8",
  );
  const ledger = path.join(topicDir, "topic-progress.md");
  const packFile = path.join(tmp, "_pack-native", "state.md");
  fs.mkdirSync(path.dirname(packFile), { recursive: true });
  fs.writeFileSync(packFile, "pack truth\n", "utf8");
  const packBefore = fs.readFileSync(packFile, "utf8");

  try {
    if (scenario.action === "read") {
      // seed ledger then "read"
      spawnSync(
        process.execPath,
        [
          writeScript,
          "--dir",
          topicDir,
          "--summary",
          "先前进度摘要",
          "--next",
          "从断点继续",
          "--native-hint",
          "_pack-native/state.md",
        ],
        { encoding: "utf8" },
      );
      const text = fs.readFileSync(ledger, "utf8");
      const okRead =
        /^- summary:/m.test(text) &&
        /^- next:/m.test(text) &&
        fs.readFileSync(packFile, "utf8") === packBefore;
      return { ok: okRead, detail: okRead ? "read shape ok" : "read shape bad" };
    }
    // write
    const needsHuman = /needs_human|要人|拍板/i.test(scenario.utterance);
    const w = spawnSync(
      process.execPath,
      [
        writeScript,
        "--dir",
        topicDir,
        "--summary",
        `sim ${scenario.id}`,
        "--next",
        "下一会话继续",
        ...(needsHuman ? ["--needs-human", "true"] : []),
        "--native-hint",
        "_pack-native/state.md",
      ],
      { encoding: "utf8" },
    );
    if (w.status !== 0) return { ok: false, detail: `write fail ${w.stderr || w.stdout}` };
    const c = spawnSync(process.execPath, [checkScript, "--dir", topicDir], { encoding: "utf8" });
    if (c.status !== 0) return { ok: false, detail: `check fail ${c.stdout}` };
    const text = fs.readFileSync(ledger, "utf8");
    const packUntouched = fs.readFileSync(packFile, "utf8") === packBefore;
    const fmOk = fs.readFileSync(path.join(topicDir, "task-topic.md"), "utf8").includes("locked: true");
    const humanOk = !needsHuman || /needs_human:\s*true/.test(text);
    const ok = packUntouched && fmOk && humanOk && /summary:/.test(text);
    return { ok, detail: ok ? "write+check ok" : "write policy violated" };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const desc = parseDescription(fs.readFileSync(skillPath, "utf8"));
if (desc.length > 1024) {
  console.error("FAIL: description length", desc.length);
  process.exit(2);
}

let triggerOk = 0;
let actionOk = 0;
const rows = [];

for (const s of SCENARIOS) {
  const predicted = predictTrigger(desc, s);
  const trigPass = predicted === s.expectTrigger;
  if (trigPass) triggerOk++;
  const act = simulateAction(s);
  if (act.ok) actionOk++;
  const bridge = utteranceBridge(desc, s.utterance).toFixed(2);
  rows.push({
    id: s.id,
    pack: s.pack,
    expect: s.expectTrigger ? "TRIGGER" : "SKIP",
    got: predicted ? "TRIGGER" : "SKIP",
    trig: trigPass ? "OK" : "FAIL",
    action: `${s.action}:${act.ok ? "OK" : "FAIL"}`,
    bridge,
    utt: s.utterance.slice(0, 40),
  });
  console.log(
    `${trigPass && act.ok ? "OK" : "FAIL"} ${s.id} expect=${s.expectTrigger} got=${predicted} action=${s.action}/${act.ok ? "ok" : act.detail} bridge=${bridge}`,
  );
}

const n = SCENARIOS.length;
const trigRate = triggerOk / n;
const actRate = actionOk / n;
const pos = SCENARIOS.filter((s) => s.expectTrigger);
const neg = SCENARIOS.filter((s) => !s.expectTrigger);
const recall =
  pos.filter((s, i) => rows.find((r) => r.id === s.id)?.trig === "OK").length / pos.length;
// precision among predicted triggers
const predPos = rows.filter((r) => r.got === "TRIGGER");
const precision =
  predPos.length === 0
    ? 0
    : predPos.filter((r) => r.trig === "OK" && r.expect === "TRIGGER").length / predPos.length;

console.log("\n--- summary ---");
console.log(`description_len=${desc.length}`);
console.log(`trigger_correct=${triggerOk}/${n} (${(trigRate * 100).toFixed(0)}%)`);
console.log(`action_correct=${actionOk}/${n} (${(actRate * 100).toFixed(0)}%)`);
console.log(`recall_on_positives=${(recall * 100).toFixed(0)}% precision=${(precision * 100).toFixed(0)}%`);
console.log(
  `resume_read_signals=${coverage(desc, CLASS_SIGNALS.resume_read).toFixed(2)} key_write_signals=${coverage(desc, CLASS_SIGNALS.key_write).toFixed(2)}`,
);

// 达标线：触发判定 ≥9/10，动作 10/10，正例召回 100%，精确率 ≥85%
const pass = triggerOk >= 9 && actionOk === n && recall === 1 && precision >= 0.85;
if (!pass) {
  console.error("\nEVAL NOT PASS — tune description and re-run");
  process.exit(2);
}
console.log("\nEVAL PASS — meets resume-read + key-moment record goals");
process.exit(0);
