#!/usr/bin/env node
/**
 * mission-tick.mjs — Mission 的 cron 入口（由 BH 定时 job 触发，每分钟一次幂等 tick）。
 * 实现见 lib/runner.js（与控制台 POST /api/v1/superagent/missions/:id/tick 共用）。
 * 用法：node agentic-workflow/cli/mission-tick.mjs [--mission <id>] [--port 8787]
 */
import { createConsoleClient } from "../lib/bh.js";
import { listMissions, tickOne } from "../lib/runner.js";

const args = process.argv.slice(2);
const port = Number(process.env.BH_CONSOLE_PORT || 8787);
const client = createConsoleClient(`http://127.0.0.1:${port}`);
const pick = args.includes("--mission") ? [args[args.indexOf("--mission") + 1]].filter(Boolean) : null;

async function main() {
  const ids = pick || listMissions();
  console.log(`mission-tick: ${ids.length} 个 Mission（console=${port}）`);
  for (const id of ids) {
    try {
      const r = await tickOne(id, client);
      console.log(`  ${id} → ${r.status || r.error}`);
    } catch (e) {
      console.error(`  ${id} tick 失败: ${e?.message || e}`);
    }
  }
  console.log("tick 完成");
}

main().catch((e) => { console.error(e); process.exit(1); });
