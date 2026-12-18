/**
 * console-integration.test.mjs — 真实操控 BH 控制台（HTTP）的合作链路验收：
 * 1) 起 console-api（stub + SUPERAGENT_ENABLED=1，独立端口）；
 * 2) POST /api/v1/superagent/missions 从团队模板创建 Mission（入口定时 job + 节点一次性 job 落控制台）；
 * 3) 手动触发入口 run（202）→ runs 可查；
 * 4) POST /missions/:id/tick 循环（派工→回读→收口）→ Mission succeeded；
 * 5) superagent 端点：templates / missions / state / node command / node recover；
 * 6) 清理 jobs 并关停控制台。
 */
import test from "node:test";
import assert from "node:assert/strict";
import {installConsole,startConsole} from './helpers/isolated-console.mjs'
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

let BASE
async function saFetch(p, opts = {}) {
  const res = await fetch(BASE + p, { headers: { "Content-Type": "application/json" }, ...opts });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test("BH 控制台合作链路：创建→触发→tick→收口→节点操作", { timeout: 120000 }, async () => {
  const step = (s) => console.log("[it]", s);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bh-cooperation-'))
  const site=installConsole(dir)
  const BH_ROOT=site.root
  let server
  try {
    server=await startConsole(site)
    BASE=server.url
    await new Promise((r) => setTimeout(r, 400));
    step("console up");

    const h = await saFetch("/api/v1/health");
    assert.equal(h.status, 200, "console health");

    // 1) 从团队模板创建 Mission（入口定时 job + 节点一次性 job，经控制台 HTTP）
    const create = await saFetch("/api/v1/superagent/missions", {
      method: "POST",
      body: JSON.stringify({ requirement: "mall-admin ↔ mall-goods 商品规格同步", templateId: "rd-5step", cron: "0 21 * * *" }),
    });
    step("create " + create.status + " " + JSON.stringify(create.body).slice(0, 140));
    assert.equal(create.status, 201, "Mission 创建 201");
    const { missionId, entryJobId, jobIds } = create.body;

    // 控制台可见 6 个 Mission job（入口 + 5 节点）
    const jobs = await saFetch("/api/v1/batch/jobs");
    const createdIds = [entryJobId, ...Object.values(jobIds)];
    const mine = (jobs.body.jobs || []).filter((x) => createdIds.includes(x.id));
    assert.equal(mine.length, 6, "控制台可见入口+5 节点 job");

    // 2) 手动触发入口 run（定时任务合作路径；stub 模式控制台内联起跑）
    const runRes = await saFetch(`/api/v1/batch/jobs/${encodeURIComponent(entryJobId)}/run`, { method: "POST", body: "{}" });
    assert.equal(runRes.status, 202, "入口 run 202 queued");
    const entryRuns = await saFetch(`/api/v1/batch/runs?jobId=${encodeURIComponent(entryJobId)}`);
    assert.ok((entryRuns.body.runs || []).length >= 1, "入口 run 已被控制台起跑");

    // 3) tick 循环（stub 无 OpenCode：把卡在 running/incomplete 的 run patch 成 succeeded，
    //    等价生产里 OpenCode 完成后 BH 落 run 终态）
    const runsLib = await import(pathToFileURL(path.join(BH_ROOT, ".opencode/lib/bh-batch-runs-lib.js")).href);
    let state = null;
    for (let i = 1; i <= 8; i++) {
      step("tick" + i);
      const tr = await saFetch(`/api/v1/superagent/missions/${missionId}/tick`, { method: "POST", body: JSON.stringify({ now: "2026-12-15T12:00:00Z" }) });
      assert.equal(tr.body.ok, true, "tick ok");
      state = tr.body.state;
      for (const nid of Object.keys(jobIds)) {
        const rr = await saFetch(`/api/v1/batch/runs?jobId=${encodeURIComponent(jobIds[nid])}`);
        for (const run of rr.body.runs || []) {
          if (["running", "incomplete"].includes(String(run.status))) {
            runsLib.patchRun(BH_ROOT, String(run.id), { status: "succeeded", finishedAt: new Date().toISOString() });
          }
        }
      }
      // 人工验收：design 完成后出现 approval attention → 经节点端点通过
      for (const att of state.attentions || []) {
        if (att.kind === "approval") {
          await saFetch(`/api/v1/superagent/missions/${missionId}/node/${att.nodeId}/approve`, {
            method: "POST", body: JSON.stringify({ decision: "通过", note: "集成测试自动通过" }),
          });
        }
      }
      if (["succeeded", "failed", "cancelled"].includes(state.status)) break;
    }
    step("status " + state.status + " " + JSON.stringify(state.nodes.map((n) => n.id + "=" + n.status)));
    assert.equal(state.status, "succeeded", "Mission 经控制台合作链路收口");
    assert.ok(state.outputs && state.outputs.files.length >= 0, "产出聚合随 state 返回");

    // 收口后节点 job 已禁用
    const dJob = await saFetch(`/api/v1/batch/jobs/${encodeURIComponent(jobIds.impl || jobIds.design || jobIds.research)}`);
    assert.equal(dJob.body.enabled, false, "收口后节点 job 已禁用");

    // 4) superagent 端点：模板/列表/状态/节点命令/恢复
    const tpls = await saFetch("/api/v1/superagent/templates");
    assert.ok(Array.isArray(tpls.body.templates) && tpls.body.templates.length >= 1, "模板列表（团队+个人分层）");
    const listRes = await saFetch("/api/v1/superagent/missions");
    assert.ok((listRes.body.missions || []).some((x) => x.id === missionId), "mission 列表可见");

    const cmd = await saFetch(`/api/v1/superagent/missions/${missionId}/node/research/command`, {
      method: "POST", body: JSON.stringify({ text: "状态", by: "tester" }),
    });
    assert.equal(cmd.body.ok, true, "节点命令：状态");
    assert.match(cmd.body.result.reply, /done/);

    const rec = await saFetch(`/api/v1/superagent/missions/${missionId}/node/research/recover`, {
      method: "POST", body: JSON.stringify({ action: "nudge", reason: "验收复看" }),
    });
    assert.equal(rec.body.ok, true, "节点恢复：催办");
    const j2 = await import(pathToFileURL(path.join(BH_ROOT,"agentic-workflow/lib/state.js")).href).then((m) => m.loadMission(missionId));
    assert.ok(j2.nodes.find((n) => n.id === "research").audit.some((a) => a.action === "command"), "命令审计已落盘");

    // 管家 LLM 接线：stub/离线回退确定性归因（实连走融融会话）
    const butler = await saFetch("/api/v1/superagent/butler/ask", {
      method: "POST", body: JSON.stringify({ question: "verify 为什么失败？", missionId }),
    });
    assert.equal(butler.status, 200, "管家问答 200");
    assert.ok(butler.body.reply && butler.body.reply.length > 0, "管家有回复");
    assert.ok(["llm", "deterministic"].includes(butler.body.source), "管家回复来源明确");
    step("superagent endpoints ok");

    // 5) 清理
    for (const id of createdIds) {
      await saFetch(`/api/v1/batch/jobs/${encodeURIComponent(id)}`, { method: "DELETE" });
    }
    step("cleanup done");
    console.log("  console-integration ok（控制台已清理并关停）");
  } finally {
    await server?.stop()
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})
  }
});
