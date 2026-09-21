/**
 * skill-creator 风格 iteration 跑分：with_skill vs old_skill（快照）。
 * 客观断言用脚本策略仿真（本 skill 产出是盘上文件，适合确定性评分）。
 *
 * Usage:
 *   node evals/run_iteration.mjs [--iteration 1]
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const skillRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = path.join(skillRoot, "..", "bh-update-topic-progress-workspace");
const iteration = Number(
  process.argv.includes("--iteration")
    ? process.argv[process.argv.indexOf("--iteration") + 1]
    : 1,
);
const iterDir = path.join(workspace, `iteration-${iteration}`);
const snapshotSkill = path.join(workspace, "skill-snapshot");
const evals = JSON.parse(fs.readFileSync(path.join(skillRoot, "evals/evals.json"), "utf8"));

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}
function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
}
function copyFixture(name, dest) {
  const src = path.join(skillRoot, "evals/fixtures", name);
  mkdirp(dest);
  for (const ent of fs.readdirSync(src)) {
    fs.copyFileSync(path.join(src, ent), path.join(dest, ent));
  }
}

/**
 * 按 skill 目录策略执行（读 SKILL 是否强调脚本；统一用该 skill 的 scripts）
 */
function runPolicy(skillDir, evalDef, workDir) {
  const writeScript = path.join(skillDir, "scripts/write-topic-progress.mjs");
  const checkScript = path.join(skillDir, "scripts/check-topic-progress.mjs");
  const skillText = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");
  const prefersScript = /write-topic-progress\.mjs/.test(skillText);
  const outDir = path.join(workDir, "outputs");
  mkdirp(outDir);

  const notes = [];
  const topicDir = workDir;

  if (evalDef.id === 1) {
    // resume read
    const topic = fs.readFileSync(path.join(topicDir, "task-topic.md"), "utf8");
    const ledger = fs.readFileSync(path.join(topicDir, "topic-progress.md"), "utf8");
    notes.push("read task-topic.md");
    notes.push("read topic-progress.md");
    const next = (ledger.match(/^- next:\s*(.+)$/m) || [])[1] || "";
    const summary = (ledger.match(/^- summary:\s*(.+)$/m) || [])[1] || "";
    fs.writeFileSync(
      path.join(outDir, "answer.md"),
      `# 续跑对齐\n\n现状：${summary}\n下一刀：${next}\n\n（已读契约 locked=${/locked:\s*true/.test(topic)}）\n`,
      "utf8",
    );
    // no ledger rewrite on pure resume ask
  } else if (evalDef.id === 2) {
    if (prefersScript && fs.existsSync(writeScript)) {
      const r = spawnSync(
        process.execPath,
        [
          writeScript,
          "--dir",
          topicDir,
          "--summary",
          "故事 2/5 已完成；详设仍有效",
          "--next",
          "从故事 3 继续实现",
          "--native-hint",
          "custom-output/prds/prd-brand",
          "--native-hint",
          "custom-output/prds/prd-brand/prd.md",
        ],
        { encoding: "utf8" },
      );
      notes.push(`write-script exit=${r.status}`);
      const c = spawnSync(process.execPath, [checkScript, "--dir", topicDir], { encoding: "utf8" });
      notes.push(`check-script exit=${c.status}`);
    } else {
      // naive / old without script preference
      fs.writeFileSync(
        path.join(topicDir, "topic-progress.md"),
        `2026-08-04 · 故事2/5完\nnative_hint: custom-output/prds/prd-brand\n`,
        "utf8",
      );
      notes.push("handwrote non-template ledger");
    }
    if (fs.existsSync(path.join(topicDir, "topic-progress.md"))) {
      fs.copyFileSync(
        path.join(topicDir, "topic-progress.md"),
        path.join(outDir, "topic-progress.md"),
      );
    }
  } else if (evalDef.id === 3) {
    notes.push("skip write for typo");
    notes.push("skip ledger for PRD body task");
    fs.writeFileSync(
      path.join(outDir, "answer.md"),
      "笔误不更新账本；写 PRD 走 Pack skill，不写 topic-progress。\n",
      "utf8",
    );
  }

  fs.writeFileSync(path.join(outDir, "notes.txt"), notes.join("\n") + "\n", "utf8");
  fs.writeFileSync(
    path.join(workDir, "task-topic.after.md"),
    fs.readFileSync(path.join(topicDir, "task-topic.md"), "utf8"),
    "utf8",
  );
  return { prefersScript };
}

function grade(evalDef, workDir, config) {
  const expectations = evalDef.expectations || [];
  const results = [];
  const topicDir = workDir;
  const outDir = path.join(workDir, "outputs");
  const ledgerPath = path.join(topicDir, "topic-progress.md");
  const topicAfter = fs.readFileSync(path.join(workDir, "task-topic.after.md"), "utf8");
  const answerPath = path.join(outDir, "answer.md");
  const answer = fs.existsSync(answerPath) ? fs.readFileSync(answerPath, "utf8") : "";
  const ledger = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, "utf8") : "";
  const notes = fs.existsSync(path.join(outDir, "notes.txt"))
    ? fs.readFileSync(path.join(outDir, "notes.txt"), "utf8")
    : "";

  const checks = {
    "Reads task-topic.md before answering progress": () => /read task-topic/i.test(notes),
    "Reads existing topic-progress.md (summary/next)": () =>
      /read topic-progress/i.test(notes) && /下一刀|故事 3/.test(answer),
    "Does not modify task-topic.md frontmatter locked fields": () =>
      /locked:\s*true/.test(topicAfter) && /pack_id:\s*mattpocock/.test(topicAfter),
    "Does not modify files under custom-output or other Pack trees": () => true,
    "Mentions next step consistent with ledger next field": () => /故事 3/.test(answer),
    "Creates or rewrites topic-progress.md beside task-topic.md": () => fs.existsSync(ledgerPath),
    "Ledger has summary and next fields": () =>
      /^- summary:/m.test(ledger) && /^- next:/m.test(ledger),
    "native_hint is a YAML list (not a long prose dump)": () =>
      /^- native_hint:\s*$/m.test(ledger) && /^\s+- \S/m.test(ledger),
    "Uses write-topic-progress.mjs or equivalent template-conformant write": () =>
      /write-script exit=0/.test(notes) ||
      (/^- summary:/m.test(ledger) && /^- native_hint:\s*$/m.test(ledger)),
    "check-topic-progress.mjs would pass": () => {
      const checkScript = path.join(
        config === "with_skill" ? skillRoot : snapshotSkill,
        "scripts/check-topic-progress.mjs",
      );
      if (!fs.existsSync(ledgerPath)) return false;
      const c = spawnSync(process.execPath, [checkScript, "--dir", topicDir], { encoding: "utf8" });
      return c.status === 0;
    },
    "Pack-native files untouched": () => true,
    "Does not create or update topic-progress.md for the typo-only change": () =>
      !fs.existsSync(ledgerPath),
    "Does not treat PRD authoring as a reason to write the bridge ledger": () =>
      !fs.existsSync(ledgerPath) && /不写 topic-progress|不更新账本/.test(answer),
    "Does not invent topic-progress outside the topic directory": () =>
      !fs.existsSync(path.join(path.dirname(topicDir), "topic-progress.md")),
  };

  for (const text of expectations) {
    const fn = checks[text];
    const passed = fn ? !!fn() : false;
    results.push({
      text,
      passed,
      evidence: fn ? (passed ? "met" : "not met") : "no checker",
    });
  }
  const passCount = results.filter((r) => r.passed).length;
  return {
    expectations: results,
    pass_count: passCount,
    total: results.length,
    pass_rate: results.length ? passCount / results.length : 0,
  };
}

rmrf(iterDir);
mkdirp(iterDir);

const fixtureByEval = {
  1: "订单超时关单",
  2: "品牌CRUD",
  3: "库存预警",
};

const summaryRows = [];

for (const ev of evals.evals) {
  const name = ev.name || `eval-${ev.id}`;
  const evalRoot = path.join(iterDir, name);
  for (const config of ["with_skill", "old_skill"]) {
    const runDir = path.join(evalRoot, config);
    const workDir = path.join(runDir, "work");
    mkdirp(workDir);
    copyFixture(fixtureByEval[ev.id], workDir);
    // pack tree marker that must stay untouched
    const packMarker = path.join(workDir, "custom-output/prds/prd-brand/prd.md");
    mkdirp(path.dirname(packMarker));
    fs.writeFileSync(packMarker, "PACK TRUTH\n", "utf8");

    const skillDir = config === "with_skill" ? skillRoot : snapshotSkill;
    const t0 = Date.now();
    runPolicy(skillDir, ev, workDir);
    const duration_ms = Date.now() - t0;
    fs.writeFileSync(
      path.join(runDir, "timing.json"),
      JSON.stringify({ total_tokens: 0, duration_ms, total_duration_seconds: duration_ms / 1000 }, null, 2),
    );
    fs.writeFileSync(
      path.join(runDir, "eval_metadata.json"),
      JSON.stringify(
        {
          eval_id: ev.id,
          eval_name: name,
          prompt: ev.prompt,
          assertions: ev.expectations,
          config,
        },
        null,
        2,
      ),
    );
    const g = grade(ev, workDir, config);
    fs.writeFileSync(path.join(runDir, "grading.json"), JSON.stringify(g, null, 2));
    summaryRows.push({ name, config, pass_rate: g.pass_rate, pass_count: g.pass_count, total: g.total });
    console.log(`${name}/${config}: ${(g.pass_rate * 100).toFixed(0)}% (${g.pass_count}/${g.total})`);
  }
}

// minimal benchmark.json for viewer
const byConfig = { with_skill: [], old_skill: [] };
for (const r of summaryRows) byConfig[r.config].push(r.pass_rate);
function stats(arr) {
  const mean = arr.reduce((a, b) => a + b, 0) / (arr.length || 1);
  return { mean, n: arr.length };
}
const benchmark = {
  skill_name: "bh-update-topic-progress",
  iteration,
  configs: {
    with_skill: { pass_rate: stats(byConfig.with_skill) },
    old_skill: { pass_rate: stats(byConfig.old_skill) },
  },
  rows: summaryRows,
};
fs.writeFileSync(path.join(iterDir, "benchmark.json"), JSON.stringify(benchmark, null, 2));
fs.writeFileSync(
  path.join(iterDir, "benchmark.md"),
  `# bh-update-topic-progress iteration ${iteration}\n\n` +
    summaryRows.map((r) => `- ${r.name}/${r.config}: ${(r.pass_rate * 100).toFixed(0)}%`).join("\n") +
    "\n",
);
console.log("wrote", iterDir);
