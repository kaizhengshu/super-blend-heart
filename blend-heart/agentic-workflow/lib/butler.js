/**
 * 融融管家：需求拆解 / 模板匹配 / 异常归因 / 复盘建议。
 * 全部是「提案」：产出建议，不直接改状态（提案-提交）。
 * LLM 接线留到页面层（调用融融会话）；这里先给确定性的匹配与归因规则。
 */

/** 关键词打分匹配模板（LLM 语义匹配的兜底） */
export function matchTemplate(requirement, templates) {
  const q = String(requirement || "").toLowerCase();
  const scored = templates.map((t) => {
    const hay = [t.id, t.name, t.description, ...(t.tags || []), ...(t.params || []).map((p) => p.key)].join(" ").toLowerCase();
    let score = 0;
    for (const w of q.split(/[\s，,。；;]+/)) {
      if (w.length >= 2 && hay.includes(w)) score += 1;
    }
    // 通用研发模板兜底
    if (t.id === "rd-5step") score += 0.5;
    return { template: t, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
}

/** 需求 → 五段式计划提案（确定性骨架；LLM 版本在此基础上丰富 prompt） */
export function proposePlan(requirement, templates = []) {
  const tpl = templates.find((t) => t.id === "rd-5step");
  const plan = tpl
    ? instantiateTplForProposal(tpl, requirement)
    : {
        title: "通用研发流程 · " + String(requirement).slice(0, 20),
        goal: String(requirement),
        nodes: ["research", "design", "impl", "verify", "retro"].map((id) => ({ id, kind: "task" })),
      };
  return { kind: "PlanProposal", plan, notes: ["提案需人工预览确认后落盘", "闸门只加不减", "夜间窗口默认开启"] };
}

function instantiateTplForProposal(tpl, requirement) {
  return {
    id: "proposal-" + Date.now().toString(36),
    title: `${tpl.name} · ${String(requirement).slice(0, 20)}`,
    goal: String(requirement),
    maxParallel: tpl.defaults?.maxParallel ?? 2,
    defaultWindow: tpl.defaults?.timeWindow,
    memory: tpl.memory || {},
    nodes: (tpl.nodes || []).map((n) => ({ ...n, prompt: String(n.prompt || "").replace("{requirement}", String(requirement)) })),
  };
}

/** 根据 Mission 状态做异常归因建议（确定性规则；LLM 补语义） */
export function attributeFailure(state) {
  const suggestions = [];
  for (const n of state.nodes) {
    if (n.status === "failed") suggestions.push({ nodeId: n.id, reason: "执行失败", options: ["重试", "跳过", "转人工"] });
    if (n.status === "stuck" || n.skippedReason?.includes("卡点")) suggestions.push({ nodeId: n.id, reason: "卡点", options: ["催办", "跳过", "重试", "转人工"] });
  }
  if (state.attentions?.length) suggestions.push({ nodeId: null, reason: "等待人工", options: ["处理审批", "延后"] });
  return { suggestions, note: "归因仅供参考；是否执行由人与确定性层决定。" };
}

/** 复盘：把本次成功流程沉淀为模板候选（提案） */
export function proposeRetro(state) {
  if (state.status !== "succeeded") return null;
  return {
    kind: "TemplateProposal",
    note: "本次流程可沉淀为团队模板候选，人审后发布。",
    evidence: state.final?.evidence || [],
  };
}

/**
 * 融融管家 LLM 接线：经控制台 agent 会话提问（实连走融融；stub/离线回退确定性归因）。
 * 管家只给建议（提案-提交），不改状态。
 */
export async function butlerAsk(client, question, { missionState = null } = {}) {
  const base = missionState ? attributeFailure(missionState) : { suggestions: [] };
  let llm = null;
  try {
    const r = await client.agentChat({ message: String(question || "") });
    llm = (r.body && (r.body.reply || r.body.message || r.body.text)) || null;
  } catch {
    llm = null;
  }
  const deterministic = base.suggestions.length
    ? base.suggestions.map((s) => `${s.nodeId || "mission"}:${s.reason}`).join("；")
    : "当前无异常建议";
  return {
    reply: llm || `（离线确定性归因）${deterministic}`,
    suggestions: base.suggestions,
    source: llm ? "llm" : "deterministic",
  };
}
