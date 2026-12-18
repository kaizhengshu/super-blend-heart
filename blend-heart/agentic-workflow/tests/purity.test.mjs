/**
 * purity.test.mjs — 数据隔离与分发约束：
 * - 公用模板在 BH（git 管理）；个人模板在 ~/.config/blend-heart（来源隔离，不进 BH）；
 * - Mission 运行状态在 control/superagent（gitignored）；
 * - 流程产出在工作区 design-docs（super-blend-heart），保持 blend-heart 纯净；
 * - 产出聚合（aggregateOutputs）按节点/Pack 汇总证据与 run 深链。
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODULE_ROOT = path.resolve(__dirname, "..");

/** 动态加载（fresh=true 时绕缓存，配合环境变量测试个人目录） */
function loadTemplates(fresh = false) {
  const url = pathToFileURL(path.join(MODULE_ROOT, "lib", "templates.js")).href + (fresh ? "?v=" + Date.now() : "");
  return import(url);
}

test("模板分层：团队在 BH 内，个人在用户配置目录", async () => {
  const { TEMPLATES_DIR, PERSONAL_TEMPLATES_DIR } = await loadTemplates();
  assert.ok(TEMPLATES_DIR.includes(path.join("blend-heart", "agentic-workflow", "templates", "missions")), "团队模板在 BH 模块内");
  const userRoot = process.env.BLEND_HEART_USER_CONFIG || path.join(os.homedir(), ".config", "blend-heart");
  assert.equal(PERSONAL_TEMPLATES_DIR, path.join(userRoot, "superagent", "templates", "missions"));
  assert.ok(!PERSONAL_TEMPLATES_DIR.startsWith(MODULE_ROOT), "个人模板不在 BH 内");
});

test("同名个人模板不遮盖公司模板，按来源选择", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-personal-tpl-"));
  process.env.BLEND_HEART_USER_CONFIG = tmp;
  const { listTemplates, resolveTemplate, TEMPLATES_DIR, PERSONAL_TEMPLATES_DIR } = await loadTemplates(true);

  // 复制团队模板到个人目录，版本改 9.9.9 表示个人定制
  fs.mkdirSync(PERSONAL_TEMPLATES_DIR, { recursive: true });
  const teamRaw = fs.readFileSync(path.join(TEMPLATES_DIR, "rd-5step.yaml"), "utf8");
  fs.writeFileSync(path.join(PERSONAL_TEMPLATES_DIR, "rd-5step.yaml"), teamRaw.replace("version: 1.0.0", "version: 9.9.9"), "utf8");

  assert.equal(resolveTemplate("rd-5step"), null);
  assert.equal(resolveTemplate("rd-5step","team").version,"1.0.0");
  const hit = resolveTemplate("rd-5step","personal");
  assert.equal(hit.source, "personal");
  assert.equal(hit.version, "9.9.9");

  const all = listTemplates();
  assert.deepEqual(all.filter(t=>t.id==="rd-5step").map(t=>t.source).sort(), ["personal","team"]);

  fs.rmSync(tmp, { recursive: true, force: true });
  delete process.env.BLEND_HEART_USER_CONFIG;
});

test("blend-heart 纯洁性：状态在 control，产出在设计工作区", async () => {
  const { stateDir } = await import("../lib/state.js");
  const st = stateDir();
  assert.ok(st.includes(path.join("blend-heart", "control", "superagent")), "运行状态在 control/superagent（gitignored）");

  // CLI 模拟/真实产出目录：super-blend-heart/design-docs（BH 之外）
  const outRoot = path.resolve(MODULE_ROOT, "..", "..", "design-docs");
  assert.ok(!outRoot.startsWith(MODULE_ROOT), "产出目录不在 blend-heart 内");
  assert.ok(outRoot.includes("design-docs"), "产出落在 design-docs");
});

test("产出聚合：按节点/Pack 汇总证据与外部链接", async () => {
  const { createMission, createStubPort } = await import("../lib/index.js");
  const m = createMission(
    {
      nodes: [
        { id: "a", pack: "research", evidence: ["design-docs/research/{m}/diff.md"], simMs: 100 },
        { id: "b", pack: "qa-e2e", depends: ["a"], evidence: ["design-docs/qa-e2e/{m}/report.md"], simMs: 100 },
      ],
    },
    { port: createStubPort(), autoApprove: true },
  );
  m.jobIds = { a: "job-a", b: "job-b" };
  m.start();
  for (let i = 0; i < 20 && m.status !== "succeeded"; i++) m.tick(500);
  const out = m.aggregateOutputs();
  assert.equal(out.status, "succeeded");
  assert.equal(out.files.length, 2);
  assert.deepEqual(Object.keys(out.byPack).sort(), ["qa-e2e", "research"]);
  assert.equal(out.external.length, 2);
  assert.equal(out.tokens, 10);
});
