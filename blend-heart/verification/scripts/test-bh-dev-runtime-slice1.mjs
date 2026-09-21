/**
 * Slice ① checks: planHasTodos, ensureStartWork, plugin id.
 * Run: node verification/scripts/test-bh-dev-runtime-slice1.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createTopicStageManager } from "../../.opencode/lib/bh-dev-runtime/topic-stage-manager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BH = path.resolve(__dirname, "../..");
const FIX = `_slice1-runtime-${Date.now()}`;
const topicDir = path.resolve(BH, "../design-docs/bh-dev-assist", FIX);

let failed = 0;
function assert(name, cond) {
  if (cond) console.log(`ok  ${name}`);
  else {
    console.error(`FAIL ${name}`);
    failed += 1;
  }
}

function rmrf(dir) {
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true });
}

try {
  fs.mkdirSync(topicDir, { recursive: true });
  fs.writeFileSync(
    path.join(topicDir, "agent_status.json"),
    JSON.stringify(
      {
        pack_id: "bh-dev-assist",
        topic: FIX,
        stage: "plan",
        next_agent: "bh-plan",
        systems: ["demo-sys"],
      },
      null,
      2,
    ) + "\n",
  );
  fs.writeFileSync(
    path.join(topicDir, "task-topic.md"),
    `---\nsystem_ids:\n  - demo-sys\n---\n# ${FIX}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(topicDir, "clarify.md"),
    `# 澄清\n\n## 人确认\n\n- [x] 澄清完成，可写规格\n`,
    "utf8",
  );
  fs.writeFileSync(path.join(topicDir, "spec.md"), `# 总规格\n`, "utf8");
  fs.mkdirSync(path.join(topicDir, "specs"), { recursive: true });
  fs.mkdirSync(path.join(topicDir, "plans"), { recursive: true });
  fs.writeFileSync(path.join(topicDir, "specs", "demo-sys.md"), `# demo-sys\n`, "utf8");
  fs.writeFileSync(path.join(topicDir, "plans", "demo-sys.md"), `# demo-sys plan\n`, "utf8");
  fs.writeFileSync(
    path.join(topicDir, "plan.md"),
    `# ${FIX}\n\n## 待办\n\n- [ ] 1. demo\n\n## 验收波\n\n- [ ] V1. ok\n`,
    "utf8",
  );

  const mgr = createTopicStageManager(BH);
  assert("planHasTodos", mgr.planHasTodos(topicDir) === true);
  assert("roleForStage plan → bh-plan", mgr.roleForStage("plan") === "bh-plan");
  assert(
    "roleForStage execute → bh-build",
    mgr.roleForStage("execute") === "bh-build",
  );
  assert("artifacts ok when complete", mgr.assertTopicArtifacts(topicDir).ok === true);

  const blocked = mgr.ensureStartWork({ topic: FIX });
  assert("start-work blocked on plan", blocked.ok === false);

  // Incomplete artifacts: uncheck clarify → still refused even if approved
  fs.writeFileSync(
    path.join(topicDir, "clarify.md"),
    `# 澄清\n\n## 人确认\n\n- [ ] 澄清完成，可写规格\n`,
    "utf8",
  );
  mgr.writeStatus(topicDir, { stage: "approved" });
  const incomplete = mgr.ensureStartWork({ topic: FIX });
  assert("start-work blocked on unchecked clarify", incomplete.ok === false);
  assert(
    "incomplete mentions 人确认",
    String(incomplete.error || "").includes("人确认"),
  );

  fs.writeFileSync(
    path.join(topicDir, "clarify.md"),
    `# 澄清\n\n## 人确认\n\n- [x] 澄清完成，可写规格\n`,
    "utf8",
  );
  const started = mgr.ensureStartWork({ topic: FIX });
  assert("start-work ok on approved", started.ok === true);
  assert("stage execute", started.status?.stage === "execute");
  assert("agent bh-build", started.agent === "bh-build");

  // system_ids 是开题收敛提示，不是开工真源：为空时以总设计文档为准。
  fs.writeFileSync(
    path.join(topicDir, "task-topic.md"),
    `---\npack_id: bh-dev-assist\ntopic: ${FIX}\n---\n# ${FIX}\n`,
    "utf8",
  );
  fs.rmSync(path.join(topicDir, "specs"), { recursive: true, force: true });
  fs.rmSync(path.join(topicDir, "plans"), { recursive: true, force: true });
  mgr.writeStatus(topicDir, {
    stage: "approved",
    systems: [],
    active_system: null,
  });
  assert(
    "artifacts ok without systems (final design docs are SSOT)",
    mgr.assertTopicArtifacts(topicDir).ok === true,
  );
  const startedWithoutSystems = mgr.ensureStartWork({ topic: FIX });
  assert("start-work ok without systems", startedWithoutSystems.ok === true);

  const taskIdDir = path.resolve(BH, "../design-docs/bh-dev-assist", `${FIX}-t20260818-gate`);
  fs.mkdirSync(taskIdDir, { recursive: true });
  fs.writeFileSync(
    path.join(taskIdDir, "task-topic.md"),
    `---\ntask_id: ${FIX}-t20260818-gate\npack_id: bh-dev-assist\ntopic: ${FIX}-human\ncontract_version: 1\nlocked: true\n---\n`,
    "utf8",
  );
  const byHuman = mgr.resolveTopic(`${FIX}-human`);
  assert("resolveTopic by human name → task_id dir", byHuman?.dir === taskIdDir);
  fs.rmSync(taskIdDir, { recursive: true, force: true });

  assert(
    "design-docs path",
    mgr.isDesignDocsPath("../design-docs/bh-dev-assist/x/plan.md") === true,
  );
  assert(
    "business path",
    mgr.isDesignDocsPath("C:/repos/mall-order/src/A.java") === false,
  );

  const mod = await import(
    pathToFileURL(path.join(BH, ".opencode/plugins/bh-dev-runtime.js")).href
  );
  assert("plugin id", mod.default?.id === "bh.dev-runtime");
  assert("plugin server fn", typeof mod.default?.server === "function");
} finally {
  rmrf(topicDir);
}

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
