#!/usr/bin/env node
/**
 * register-mission.mjs — 把 Mission 注册进 BH 控制台（入口定时 job + 节点一次性 job）。
 * 实现见 lib/runner.js（与控制台 POST /api/v1/superagent/missions 共用）。
 * 用法：node agentic-workflow/cli/register-mission.mjs [--req ...] [--tpl rd-5step] [--cron "0 21 * * *"] [--port 8787] [--auto]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createConsoleClient } from "../lib/bh.js";
import { loadTemplate, instantiate, resolveTemplate } from "../lib/templates.js";
import { registerMission } from "../lib/runner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const a = { req: "mall-admin 与 mall-goods 商品规格同步", tpl: "rd-5step", cron: "0 21 * * *", port: Number(process.env.BH_CONSOLE_PORT || 8787), auto: false };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--req") a.req = argv[++i] || a.req;
    else if (x === "--source") a.source = argv[++i];
    else if (x === "--tpl") a.tpl = argv[++i] || a.tpl;
    else if (x === "--cron") a.cron = argv[++i] || a.cron;
    else if (x === "--port") a.port = Number(argv[++i] || a.port);
    else if (x === "--auto") a.auto = true;
  }
  return a;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const tpl = resolveTemplate(a.tpl, a.source);
  if (!tpl) { console.error("模板不存在或同名，请用 --source team 或 personal 指定来源:", a.tpl, "（可用:", fs.readdirSync(path.join(__dirname, "..", "templates", "missions")).join(", "), "）"); process.exit(1); }
  const plan = instantiate(tpl, { requirement: a.req });
  const client = createConsoleClient(`http://127.0.0.1:${a.port}`);
  const h = await client.health();
  if (h.status !== 200) { console.error("BH 控制台不可用:", a.port); process.exit(1); }

  const r = await registerMission(plan, { cron: a.cron, client, autoApprove: false });
  if (!r.ok) { console.error("注册失败:", JSON.stringify(r.error || r)); process.exit(1); }
  console.log("Mission:", r.missionId, "· 模板:", tpl.id, "(" + (tpl.source || "team") + ")", "· 入口 job:", r.entryJobId, "· cron=" + a.cron);
  for (const [nid, jid] of Object.entries(r.jobIds)) console.log("  节点:", nid, "→", jid);
  console.log("完成。调度器按 cron 触发 mission-tick；页面可手动 tick/命令/恢复。");
}

main().catch((e) => { console.error(e); process.exit(1); });
