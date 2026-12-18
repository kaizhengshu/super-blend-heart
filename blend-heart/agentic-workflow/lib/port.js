/**
 * BhPort：superagent 只通过这里碰 BH。
 * - 真实现：upsertJob / run / 读 run/topic（待接入 bh-console 服务）
 * - stub：测试用，同步返回报告
 */

/** 组装节点提示词：entryPrompt + 主体 prompt + 验收口径 + 人工指令 + exitPrompt */
export function buildPrompt(node, ctx = {}) {
  const parts = [];
  if (node.entryPrompt) parts.push("【进入卡点】\n" + node.entryPrompt);
  if (node.prompt) parts.push("【任务】\n" + node.prompt);
  const accept = node.acceptance;
  if (accept && accept.length) {
    parts.push("【验收口径】\n" + accept.map((a) => "- " + a).join("\n"));
  }
  const instrs = ctx.instructions && ctx.instructions.length ? ctx.instructions : node.instructions;
  if (instrs && instrs.length) {
    parts.push("【人工指令】\n" + instrs.map((i) => "- " + i).join("\n"));
  }
  if (node.exitPrompt) parts.push("【出口自检】\n" + node.exitPrompt);
  if (ctx.memoryView) parts.push("【跨节点记忆】\n" + ctx.memoryView);
  return parts.join("\n\n");
}

/**
 * stub 端口：不碰真实 BH，只产出确定性报告。
 * node.report 可自定义；缺省按节点名生成。
 */
export function createStubPort(opts = {}) {
  return {
    kind: "stub",
    /** 准入条件检查：admission.requires 里的 depStatus/check/facts 对照 ctx.facts */
    checkAdmission(node, ctx = {}) {
      const req = node?.admission?.requires || {};
      const missing = [];
      for (const [k, v] of Object.entries(req)) {
        if (k === "artifacts") {
          const facts = ctx.facts?.artifacts || [];
          for (const a of v) if (!facts.includes(a)) missing.push("缺产物 " + a);
        } else if (k === "check") {
          const checks = Array.isArray(v) ? v : [v];
          for (const c of checks) {
            if (ctx.facts?.checks?.[c] !== true) missing.push("检查未通过 " + c);
          }
        } else if (k === "depStatus") {
          for (const d of v) {
            if (ctx.depStatus?.[d] !== "done") missing.push("依赖未完成 " + d);
          }
        }
      }
      return { ok: missing.length === 0, missing };
    },
    /** 执行节点（同步；真实现替换为异步调用 BH run 并轮询） */
    runNode(node, ctx = {}) {
      if (node.report) return node.report(ctx);
      const tokens = node.tokens ?? 5;
      return {
        status: "success",
        output: (node.name || node.id) + " 完成",
        evidence: node.evidence || [],
        tokens,
        memory: node.reportMemory || {},
      };
    },
    /** git / 运行过程深链 */
    openRunUrl(node, missionId) {
      const topicId = node.topicId || "";
      return topicId
        ? `http://127.0.0.1:8787/pack/topics/${encodeURIComponent(topicId)}`
        : `http://127.0.0.1:8787/batch/runs?jobId=job-${encodeURIComponent(node.id)}`;
    },
  };
}

/** 真实现接入点（下一轮接线）：函数签名契约 */
export const realPortContract = {
  createJob: async (node, missionId) => {},
  runNode: async (node, ctx) => {},
  readTopic: async (topicId) => {},
  getRun: async (runId) => {},
  openRunUrl: (node, missionId) => "",
};
