#!/usr/bin/env node
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dailySummary } from '../../../tools/bh-console-api/bh-observability-lib.mjs';
import { loadControlService } from '../../../.opencode/lib/bh-control-service-lib.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
async function main() {
  const day = process.env.PLATFORM_SIM_REPORT_DAY || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(Date.now() - 86400000));
  const { client, um } = await loadControlService(root);
  const summary = dailySummary(root, day);
  await client.push({ um, behavior: JSON.stringify({ kind: 'blend-heart.daily-usage', ...summary }) });
  const record = { ok: true, pushed: true, day, um, summary };
  const file = path.join(root, 'control/batch/platform-daily-push-latest.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify(record, null, 2));
}
main().catch(error => { console.error(error?.message || String(error)); process.exitCode = 1; });
