/**
 * 完成问询 — 用户段 + 系统段（固定 JSON）拼接与解析
 */

export const SYSTEM_COMPLETION_ASK_PROMPT = `请仅回复一个 JSON 对象（不要 markdown 代码围栏），格式如下：
{
  "batch_completion": {
    "completed": true,
    "summary": "完成了什么",
    "artifacts": ["相对路径"],
    "blocked_reason": null,
    "open_question": null
  }
}

若尚未完成，设 completed 为 false，并在 summary 说明进度；若有阻塞，填写 blocked_reason 与 open_question。`;

export const DEFAULT_USER_COMPLETION_ASK_PROMPT =
  "请说明本次任务是否已经做完。若尚未完成，说明进度；若有问题，直接问。";

/**
 * @param {string} [userPrompt]
 */
export function composeCompletionAskPrompt(userPrompt) {
  const user = String(userPrompt || "").trim() || DEFAULT_USER_COMPLETION_ASK_PROMPT;
  return `${user}\n\n${SYSTEM_COMPLETION_ASK_PROMPT}`;
}

/** @deprecated 等同默认用户段 + 系统段；新代码请用 composeCompletionAskPrompt */
export const DEFAULT_COMPLETION_ASK_PROMPT = composeCompletionAskPrompt(
  DEFAULT_USER_COMPLETION_ASK_PROMPT,
);

/**
 * 批跑运行纪律 — 由 runner 统一追加到每次初始任务 prompt（不追加到完成确认）。
 * 防止 Agent 用无超时/超长命令（mvn 首次拉依赖、npm install 等）把回合挂死。
 */
export const RUN_DISCIPLINE_BLOCK = `【批跑运行纪律】
- 需要联网下载/拉依赖的长命令（mvn、gradle、npm install 等）执行前先探测网络与本地缓存；本机网络可能不可用。
- 所有长命令必须给 bash 显式短超时（默认 120s，最多 300s），禁止 600s 无输出悬挂。
- 编译/验证优先用仓库内或本机已有工具链与依赖缓存；缺工具就明确回报，不要反复搜索、不要无限重试。
- 工具长时间无输出时，主动输出一行文字说明现状与下一步。`;

/**
 * 初始任务 prompt + 运行纪律（空 prompt 也返回纪律块，保证纪律始终在场）。
 * @param {string} [prompt]
 */
export function composeRunPrompt(prompt) {
  const base = String(prompt || "").trim();
  return base ? `${base}\n\n${RUN_DISCIPLINE_BLOCK}` : RUN_DISCIPLINE_BLOCK;
}

/**
 * 从整段文本里取出最后一个含 batch_completion 的 JSON 对象（避免两段 JSON 拼在一起时从首 `{` 切到末 `}`）。
 * @param {string} text
 * @returns {string|null}
 */
export function extractBatchCompletionJson(text) {
  const raw = String(text || "");
  const key = raw.lastIndexOf('"batch_completion"');
  if (key < 0) return null;
  const start = raw.lastIndexOf("{", key);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}

/**
 * @param {string} text
 */
export function parseBatchCompletion(text) {
  const raw = String(text || "").trim();
  if (!raw) return { ok: false, reason: "empty" };
  /** @type {string|null} */
  let jsonStr = extractBatchCompletionJson(raw);
  if (!jsonStr) {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) jsonStr = extractBatchCompletionJson(fenced[1]) || fenced[1].trim();
  }
  if (!jsonStr) {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) jsonStr = raw.slice(start, end + 1);
  }
  if (!jsonStr) return { ok: false, reason: "no_json" };
  try {
    const j = JSON.parse(jsonStr);
    const bc = j?.batch_completion;
    if (!bc || typeof bc !== "object") return { ok: false, reason: "missing_batch_completion" };
    return { ok: true, completion: bc };
  } catch {
    return { ok: false, reason: "parse_error" };
  }
}

/**
 * @param {Record<string, unknown>} completion
 */
export function formatBatchCompletionOutput(completion) {
  return JSON.stringify({ batch_completion: completion }, null, 2);
}

/**
 * 完成询问发出后：必须等到「新的已完成助手轮」才解析。
 * 不能凭拼接后的全文变长就解析（推理片段 / 生成中都会让全文变长）。
 * @param {{
 *   awaitingCompletionReply?: boolean,
 *   inFlight?: boolean,
 *   turn?: { text?: string, completed?: number, userCreated?: number },
 *   askBeforeCompleted?: number,
 *   askBeforeLast?: string,
 * }} opts
 * @returns {"idle"|"wait"|"parse"}
 */
export function completionAskReplyState(opts) {
  if (!opts?.awaitingCompletionReply) return "idle";
  if (opts.inFlight) return "wait";
  const turn = opts.turn || {};
  const text = String(turn.text || "").trim();
  if (!text) return "wait";
  if (Number(turn.completed || 0) <= Number(opts.askBeforeCompleted || 0)) return "wait";
  if (text === String(opts.askBeforeLast || "").trim()) return "wait";
  if (Number(turn.completed || 0) <= Number(turn.userCreated || 0)) return "wait";
  return "parse";
}

/**
 * 第一次询问：idleConfirmMs 到了就可以问。
 * apiIdle 只能在已有完成正文（replyReady）时加速，不能单凭 session idle 立刻问。
 * 之后必须再等 idleConfirmMs，禁止同一轮 poll 里问完立刻再问。
 * @param {{
 *   awaitingCompletionReply?: boolean,
 *   awaitingWorkerAfterRongrong?: boolean,
 *   completionVerified?: boolean,
 *   idleLongEnough?: boolean,
 *   apiIdle?: boolean,
 *   replyReady?: boolean,
 *   askCount?: number,
 * }} opts
 */
export function shouldPostCompletionAsk(opts) {
  if (
    opts?.awaitingCompletionReply ||
    opts?.awaitingWorkerAfterRongrong ||
    opts?.completionVerified
  ) {
    return false;
  }
  const askCount = Number(opts?.askCount || 0);
  if (askCount === 0) {
    if (opts?.idleLongEnough) return true;
    return Boolean(opts?.apiIdle && opts?.replyReady);
  }
  return Boolean(opts?.idleLongEnough);
}

/**
 * 是否应判 empty_idle：仅当会话完全静默（无在途工具、从未落盘任何工具）且超过 floorMs。
 * in-flight 工具（mvn 等长命令）未结束时不能当空转误杀。
 * @param {{ inFlight: boolean, hasCompletedToolActivity: boolean, elapsedMs: number, floorMs?: number }} opts
 */
export function shouldForceEmptyIdle(opts) {
  if (opts?.inFlight) return false;
  if (opts?.hasCompletedToolActivity) return false;
  const elapsedMs = Number(opts?.elapsedMs || 0);
  const floorMs = Number(opts?.floorMs || 180000);
  return elapsedMs >= floorMs;
}

/**
 * welcome 门禁口播 — 不得当作 L1 完成
 * @param {string} text
 */
export function isWelcomeGateText(text) {
  const t = String(text || "");
  return (
    /bh-start-topic/i.test(t) ||
    /开题/i.test(t) ||
    /收到任务/i.test(t) ||
    (/请先/i.test(t) && /开题|start-topic/i.test(t))
  );
}

/**
 * @param {{ completed?: boolean, blocked_reason?: string|null, open_question?: string|null }} completion
 */
export function isL1Complete(completion) {
  return completion?.completed === true;
}
