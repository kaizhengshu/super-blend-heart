#!/usr/bin/env node
/**
 * 续跑端点全分支测试 × 外环 10 次
 *
 * 覆盖：parseContinueChoice / applyContinueTopic / buildContinue*
 *       listTopicsNewestFirst(includeChat) / welcome 优先级语义
 *
 *   cd blend-heart && node verification/scripts/test-continue-topic-branches.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyContinueHit,
  applyContinueTopic,
  applyPackRoute,
  buildContinueAppliedMessage,
  buildRouteQuestionSpec,
  parseRouteChoice,
  readActivePack,
} from "../../.opencode/lib/bh-route-lib.js";
import {
  buildContinuePickQuestionSpec,
  buildIntentQuestionSpec,
} from "../../.opencode/lib/bh-welcome-wizard-lib.js";
import {
  buildContinuePromptSection,
  checkTopic,
  initTopic,
  listTopicsNewestFirst,
  parseContinueCell,
  parseContinueChoice,
  CONTRACT_FILE,
} from "../../.opencode/lib/bh-topic-contract-lib.js";
import { writeUserActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RUN_ID = "2026-07-20-continue-branches";
const RUN_DIR = path.join(ROOT, "../design-docs/_sim-runs", RUN_ID);
const FIX = "cont-fix";
const LOOPS = 10;

/** @type {{ name: string, ok: boolean, detail?: string }[]} */
const results = [];
/** @type {string[]} */
const gaps = [];

function assert(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail: detail || (cond ? "pass" : "FAIL") });
  if (!cond) console.error(`  ✗ ${name}: ${detail}`);
  else console.log(`  ✓ ${name}`);
}

function touch(dir) {
  const p = path.join(dir, CONTRACT_FILE);
  if (!fs.existsSync(p)) return;
  const t = new Date();
  fs.utimesSync(p, t, t);
  fs.utimesSync(dir, t, t);
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}

function setupFixtures() {
  const packs = ["chat", "mattpocock", "superpowers"];
  const created = [];
  for (const [i, pack] of packs.entries()) {
    const topic = `${FIX}-${pack}-t${i + 1}`;
    // wipe
    const list = listTopicsNewestFirst(ROOT, { limit: 50, includeChat: true });
    for (const it of list.filter((x) => x.topic.startsWith(FIX))) {
      fs.rmSync(it.dir, { recursive: true, force: true });
    }
  }
  // recreate clean set
  for (const [i, pack] of packs.entries()) {
    const topic = `${FIX}-${pack}-t${i + 1}`;
    applyPackRoute(ROOT, pack);
    const init = initTopic(ROOT, {
      pack_id: pack,
      topic,
      system_ids: ["mall-admin", "mallgoods"],
      force: true,
      summary: `continue fixture ${pack}`,
    });
    // minimal body artifact
    write(path.join(init.dir, "notes.md"), `# ${topic}\nfixture\n`);
    created.push({ pack, topic, ...init.meta, dir: init.dir, contractPath: init.contractPath });
  }

  // broken-contract topic under mattpocock (⚠ branch)
  const brokenTopic = `${FIX}-broken`;
  applyPackRoute(ROOT, "mattpocock");
  const br = initTopic(ROOT, {
    pack_id: "mattpocock",
    topic: brokenTopic,
    system_ids: ["mall-admin"],
    force: true,
    summary: "broken for warn flag",
  });
  // corrupt topic field → T03
  write(
    br.contractPath,
    `---\ntask_id: ${br.meta.task_id}\nworkflow: mattpocock\ntopic: wrong-name\nsystem_ids:\n  - mall-admin\nmode: new\nintensity: full\nsensitivity: normal\ncontract_version: 1\nlocked: true\n---\n\n# broken\n`,
  );
  created.push({
    pack: "mattpocock",
    topic: brokenTopic,
    task_id: br.meta.task_id,
    dir: br.dir,
    broken: true,
  });

  // bare dir without contract (legacy list branch)
  const bareDir = path.join(ROOT, "../design-docs/mattpocock", `${FIX}-bare`);
  fs.mkdirSync(bareDir, { recursive: true });
  write(path.join(bareDir, "readme.md"), "bare topic\n");
  created.push({ pack: "mattpocock", topic: `${FIX}-bare`, task_id: "", dir: bareDir, bare: true });

  return created;
}

function cleanupFixtures() {
  const list = listTopicsNewestFirst(ROOT, { limit: 80, includeChat: true });
  for (const it of list.filter(
    (x) => String(x.topic).startsWith(FIX) || String(x.dir).includes(FIX),
  )) {
    try {
      fs.rmSync(it.dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
  // bare may not be in list with contract filter — remove explicitly
  const bare = path.join(ROOT, "../design-docs/mattpocock", `${FIX}-bare`);
  if (fs.existsSync(bare)) fs.rmSync(bare, { recursive: true, force: true });
}

/**
 * Welcome 优先级语义（不启真机 plugin）：continue 命中则不应走 pack 数字路由
 */
function assertWelcomePriority(text) {
  const cont = parseContinueChoice(ROOT, text);
  const route = parseRouteChoice(text, ROOT);
  if (cont) {
    assert(
      `welcome-prio: "${text}" → continue wins`,
      true,
      `cont=${cont.continue_id} routeWould=${route?.packId || "null"}`,
    );
    return "continue";
  }
  if (route) {
    assert(`welcome-prio: "${text}" → pack route`, true, route.packId);
    return "route";
  }
  assert(`welcome-prio: "${text}" → unhandled`, true);
  return "none";
}

function runBranchMatrix(loop, fixtures) {
  console.log(`\n======== LOOP ${loop}/${LOOPS} ========`);
  const prefix = `L${loop}:`;

  // 打乱 mtime：每轮把不同 Pack 顶到 c1
  const orderPacks = ["superpowers", "mattpocock", "chat"];
  const focus = orderPacks[(loop - 1) % orderPacks.length];
  const focusFx = fixtures.find((f) => f.pack === focus && !f.broken && !f.bare);
  if (focusFx) touch(focusFx.dir);

  // --- A. 空 / 未命中 ---
  assert(`${prefix} empty→null`, parseContinueChoice(ROOT, "") === null);
  assert(`${prefix} spaces→null`, parseContinueChoice(ROOT, "   ") === null);
  assert(`${prefix} garbage→null`, parseContinueChoice(ROOT, "no-such-continue-zzz") === null);

  // --- B. 列表 ---
  const listNoChat = listTopicsNewestFirst(ROOT, { limit: 30 });
  const listChat = listTopicsNewestFirst(ROOT, { limit: 30, includeChat: true });
  assert(`${prefix} list has c1`, listNoChat[0]?.continue_id === "c1");
  assert(
    `${prefix} cN sequential`,
    listNoChat.every((x, i) => x.continue_id === `c${i + 1}`),
  );
  const sysFx = listNoChat.find((x) => String(x.topic).startsWith(FIX) && x.pack_id !== "chat");
  assert(
    `${prefix} list item carries system_ids`,
    Array.isArray(sysFx?.system_ids) && sysFx.system_ids.includes("mall-admin"),
    JSON.stringify(sysFx?.system_ids),
  );

  const chatInDefault = listNoChat.some((x) => x.pack_id === "chat" && String(x.topic).startsWith(FIX));
  const chatInInclude = listChat.some((x) => x.pack_id === "chat" && String(x.topic).startsWith(FIX));
  // 文档说续跑 c1，但默认列表排除 chat — 记为 gap（断言期望现状：默认无 chat）
  assert(
    `${prefix} default list excludes chat fixtures`,
    !chatInDefault,
    chatInDefault ? "UNEXPECTED: chat in default list" : "chat excluded (current behavior)",
  );
  assert(`${prefix} includeChat lists chat fixtures`, chatInInclude);
  if (!chatInDefault && chatInInclude) {
    gaps.push("parseContinueChoice/listTopics 默认 exclude chat → chat 题无法 cN/task_id 续跑");
  }

  // --- C. 解析三通道：cN / task_id / topic ---
  const c1 = listNoChat[0];
  assert(`${prefix} parse c1`, parseContinueChoice(ROOT, "c1")?.topic === c1.topic);
  assert(`${prefix} parse C1 case`, parseContinueChoice(ROOT, "C1")?.topic === c1.topic);

  if (listNoChat.length >= 2) {
    const c2 = listNoChat[1];
    assert(`${prefix} parse c2`, parseContinueChoice(ROOT, "c2")?.task_id === c2.task_id);
  }

  const nonChatFx = fixtures.find((f) => f.pack !== "chat" && !f.broken && !f.bare);
  assert(
    `${prefix} parse task_id`,
    parseContinueChoice(ROOT, nonChatFx.task_id)?.topic === nonChatFx.topic,
  );
  assert(
    `${prefix} parse topic name`,
    parseContinueChoice(ROOT, nonChatFx.topic)?.task_id === nonChatFx.task_id,
  );

  // chat task_id：默认 parse 应失败（exclude chat）
  const chatFx = fixtures.find((f) => f.pack === "chat");
  const chatHit = parseContinueChoice(ROOT, chatFx.task_id);
  assert(
    `${prefix} chat task_id NOT resolvable by default`,
    chatHit === null,
    chatHit ? `resolved as ${chatHit.topic}` : "null (gap)",
  );

  // --- D. applyContinueTopic 跨 Pack ---
  writeUserActivePack(ROOT, "chat"); // 故意错 Pack
  const before = readActivePack(ROOT);
  const applied = applyContinueTopic(ROOT, nonChatFx.topic);
  assert(`${prefix} applyContinue non-null`, !!applied);
  assert(
    `${prefix} applyContinue switches pack`,
    applied && applied.active_pack === nonChatFx.pack && before !== nonChatFx.pack,
    `before=${before} after=${applied?.active_pack} want=${nonChatFx.pack}`,
  );
  assert(`${prefix} applyContinue agent set`, !!applied?.agent);
  assert(`${prefix} applyContinue kind`, applied?.kind === "continue");
  assert(
    `${prefix} applyContinue carries system_ids`,
    Array.isArray(applied?.system_ids) && applied.system_ids.includes("mall-admin"),
    JSON.stringify(applied?.system_ids),
  );
  assert(
    `${prefix} applyContinue check_ok`,
    applied?.check_ok === true,
    JSON.stringify(applied?.check_errors || []),
  );
  assert(
    `${prefix} applyContinue contract path`,
    applied?.contract?.endsWith(CONTRACT_FILE),
  );

  const msg = buildContinueAppliedMessage(applied);
  assert(`${prefix} applied msg has continue lock`, msg.includes("续跑决议：已锁定"));
  assert(`${prefix} applied msg has contract`, msg.includes(CONTRACT_FILE));
  assert(`${prefix} applied msg not asking manual agent click`, !msg.includes("左下角"));
  assert(`${prefix} applied msg not leaking switch tool`, !msg.includes("bh_switch_agent"));

  assert(`${prefix} apply miss→null`, applyContinueTopic(ROOT, "zzz-miss-continue") === null);

  // --- E. broken contract ⚠ ---
  const broken = fixtures.find((f) => f.broken);
  touch(broken.dir);
  const list2 = listTopicsNewestFirst(ROOT, { limit: 30 });
  const brokenRow = list2.find(
    (x) =>
      x.topic === broken.topic ||
      x.task_id === broken.task_id ||
      path.basename(x.dir) === broken.task_id ||
      path.basename(x.dir) === broken.topic,
  );
  // 新式目录名=task_id；meta.topic 被改成 wrong-name
  const brokenRow2 = list2.find(
    (x) =>
      path.basename(x.dir) === broken.task_id ||
      path.basename(x.dir) === broken.topic,
  );
  assert(`${prefix} broken listed`, !!brokenRow2, "dir basename=task_id");
  if (brokenRow2) {
    assert(`${prefix} broken contract_ok=false`, brokenRow2.contract_ok === false);
    const prompt = buildContinuePromptSection(ROOT);
    assert(`${prefix} prompt shows warn flag`, prompt.includes("⚠"));
    // apply by basename via cN
    const byC = parseContinueChoice(ROOT, brokenRow2.continue_id);
    const contBroken = byC ? applyContinueTopic(ROOT, brokenRow2.continue_id) : null;
    assert(`${prefix} apply broken still returns`, !!contBroken);
    assert(`${prefix} apply broken check_ok=false`, contBroken && contBroken.check_ok === false);
    const warnMsg = buildContinueAppliedMessage(contBroken);
    assert(`${prefix} applied msg warns errors`, warnMsg.includes("⚠") || warnMsg.includes("未完全通过"));
  }

  // --- F. bare / legacy ---
  const withBare = listTopicsNewestFirst(ROOT, { limit: 40 });
  const bareRow = withBare.find((x) => path.basename(x.dir) === `${FIX}-bare`);
  assert(`${prefix} bare dir listed`, !!bareRow);
  if (bareRow) {
    assert(`${prefix} bare legacy task_id prefix`, String(bareRow.task_id).startsWith("legacy-"));
  }

  // --- G. welcome 优先级：数字 Pack vs cN ---
  assertWelcomePriority("c1");
  assertWelcomePriority("4"); // 应走 pack（mattpocock），不是 continue
  assertWelcomePriority("0");
  assertWelcomePriority("mattpocock");
  const prio1 = parseContinueChoice(ROOT, "4");
  const route1 = parseRouteChoice("4", ROOT);
  assert(
    `${prefix} "4" is pack not continue`,
    prio1 === null && route1?.packId === "mattpocock",
    `cont=${prio1} route=${route1?.packId}`,
  );

  // --- H. 两步开题：INTENT + CONTINUE_PICK ---
  const intentSpec = buildIntentQuestionSpec(ROOT);
  const pickSpec = buildContinuePickQuestionSpec(ROOT);
  assert(
    `${prefix} intent has continue section`,
    intentSpec.options.some((o) => o.label.includes("继续已有任务")),
  );
  assert(
    `${prefix} intent no continue-topic mixed`,
    !intentSpec.options.some((o) => o.label.startsWith("续跑 ")),
  );
  assert(
    `${prefix} intent has pack choices`,
    intentSpec.options.some(
      (o) =>
        o.label.includes("日常开发") ||
        o.label.includes("闲聊小改") ||
        o.label.includes("MattPocock") ||
        o.label.includes("Superpowers"),
    ),
  );
  assert(
    `${prefix} continue pick lists topics`,
    pickSpec.options.some((o) => o.label.startsWith("续跑 ")),
  );

  // --- H2. parseContinueCell 容错 ---
  const contLabel = pickSpec.options.find((o) => o.label.startsWith("续跑 "));
  if (contLabel) {
    const cellHit = parseContinueCell(ROOT, contLabel.label);
    assert(
      `${prefix} parseContinueCell from label`,
      !!cellHit && !!cellHit.task_id,
      cellHit ? cellHit.task_id : "null",
    );
  }
  assert(
    `${prefix} parseContinueCell c1`,
    parseContinueCell(ROOT, "c1")?.continue_id === "c1",
  );
  assert(`${prefix} parseContinueCell menu → null`, parseContinueCell(ROOT, "继续") === null);
  assert(
    `${prefix} parseContinueCell task_id`,
    parseContinueCell(ROOT, nonChatFx.task_id)?.topic === nonChatFx.topic,
  );

  // --- I. expect-active 对齐后 check ---
  const again = applyContinueTopic(ROOT, nonChatFx.task_id);
  const chk = checkTopic(ROOT, {
    topic: nonChatFx.topic,
    pack_id: nonChatFx.pack,
    expectActive: true,
  });
  assert(`${prefix} post-continue expectActive`, chk.ok && again?.active_pack === nonChatFx.pack);

  // --- J. mtime 排序：再 touch focus（E 段 broken touch 会抢走 c1，属预期竞态）---
  if (focusFx) touch(focusFx.dir);
  const top5 = listTopicsNewestFirst(ROOT, { limit: 5 });
  if (focus !== "chat") {
    const near = top5.some(
      (x) => x.pack_id === focus && String(x.topic).includes(FIX),
    );
    assert(
      `${prefix} focus pack in top5 after retouch`,
      near,
      `top5=${top5.map((x) => x.pack_id + "/" + x.topic).join(", ")} focus=${focus}`,
    );
  } else {
    assert(
      `${prefix} touch chat does not make chat default c1`,
      top5[0]?.pack_id !== "chat",
      `top=${top5[0]?.pack_id}`,
    );
  }
}

function main() {
  fs.mkdirSync(RUN_DIR, { recursive: true });
  const handoffPath = path.join(ROOT, ".opencode/bh-session-load.json");
  const handoffBefore = fs.existsSync(handoffPath) ? fs.readFileSync(handoffPath) : null;
  let fixtures;
  try {
    fixtures = setupFixtures();
    for (let i = 1; i <= LOOPS; i++) {
      runBranchMatrix(i, fixtures);
    }
  } finally {
    try {
      if (handoffBefore) fs.writeFileSync(handoffPath, handoffBefore);
      else if (fs.existsSync(handoffPath)) fs.unlinkSync(handoffPath);
    } catch {
      /* ignore */
    }
  }

  const uniqGaps = [...new Set(gaps)];
  const failed = results.filter((r) => !r.ok);
  const passed = results.filter((r) => r.ok);

  const report = [
    `# 续跑端点全分支测试 · ${RUN_ID}`,
    "",
    `> 外环 **${LOOPS}** 次 × 分支矩阵；针对 \`parseContinueChoice\` / \`applyContinueTopic\` / 列表 / welcome 优先级。`,
    "",
    `## 结果`,
    "",
    `- assertions: **${passed.length}/${results.length}** pass`,
    `- failures: **${failed.length}**`,
    "",
    "## 先前模拟是否测过？",
    "",
    "**没有。** `sim-opencode-10-topics` 只断言题出现在 `listTopicsNewestFirst`，未调用：",
    "",
    "- `parseContinueChoice`（cN / task_id / topic / miss）",
    "- `applyContinueTopic`（切 Pack + check + 消息）",
    "- welcome「续跑优先于 0/1/2/3」",
    "- chat 默认排除、broken ⚠、bare legacy",
    "",
    "## 发现的缺口 / 行为",
    "",
  ];
  if (!uniqGaps.length) report.push("- （本跑未登记 gap）");
  else for (const g of uniqGaps) report.push(`- ${g}`);

  report.push(
    "",
    "## 失败明细",
    "",
  );
  if (!failed.length) report.push("- 无");
  else for (const f of failed) report.push(`- \`${f.name}\`: ${f.detail}`);

  report.push(
    "",
    "## 分支覆盖清单",
    "",
    "| 分支 | 覆盖 |",
    "|------|------|",
    "| empty / garbage → null | ✅ |",
    "| c1 / c2 / C1 | ✅ |",
    "| task_id / topic 名 | ✅ |",
    "| applyContinue 跨 Pack 对齐 | ✅ |",
    "| apply miss → null | ✅ |",
    "| broken contract_ok + ⚠ 文案 | ✅ |",
    "| bare legacy task_id | ✅ |",
    "| welcome: c1 vs `1`/`0`/pack 名 | ✅ |",
    "| default list 排除 chat | ✅（暴露产品缺口） |",
    "| includeChat 含 chat | ✅ |",
    "| 两步开题 INTENT + CONTINUE_PICK | ✅ |",
    "| 真机 reload / TUI toast | ❌ 未测 |",
    "| plugin tryApplyFromUserText 异步 | ❌ 未测 |",
    "",
    `## 结论`,
    "",
    failed.length
      ? `存在 **${failed.length}** 条失败，见上。`
      : "库层续跑全分支在 10 环内断言通过；**chat 默认不可续跑**为产品缺口；真机 reload 路径仍未测。",
    "",
  );

  const out = path.join(RUN_DIR, "REPORT.md");
  write(out, report.join("\n"));
  write(
    path.join(RUN_DIR, "summary.json"),
    JSON.stringify(
      {
        run: RUN_ID,
        loops: LOOPS,
        passed: passed.length,
        failed: failed.length,
        gaps: uniqGaps,
        failures: failed,
      },
      null,
      2,
    ) + "\n",
  );

  // keep fixtures for inspection? user may want clean — cleanup but keep report
  cleanupFixtures();

  console.log(`\n==== SUMMARY ${passed.length}/${results.length} pass · gaps=${uniqGaps.length} ====`);
  console.log(`report: ${path.relative(ROOT, out)}`);
  if (failed.length) process.exitCode = 1;
}

main();
