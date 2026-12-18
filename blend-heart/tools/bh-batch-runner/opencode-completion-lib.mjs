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

完成口径：
- completed=true 表示：本机环境下所有可执行的步骤都已做完。因环境缺失工具（mvn / JAVA_HOME / MySQL 等）或未获授权而无法执行的步骤，不属于"未完成"：把它们写进 blocked_reason / open_question，completed 仍为 true。
- completed=false 只用于：还有本机可执行的步骤没有做。此时 summary 必须写清楚还差什么、下一步怎么做。
- 不要因为某步"因环境/权限无法执行"就返回 completed=false，也不要把完成确认当作再次提问的机会。`;

/** 作业设置 forceComplete（必须完成、不转待用户）时追加给执行 Agent 的固定段 */
export const FORCE_COMPLETE_WORKER_BLOCK = `【作业要求必须完成（forceComplete · 不转待用户）】
本作业没有"转待用户"的出口，系统不会替你询问用户。
- 若剩余步骤仅因环境缺失工具（mvn / JAVA_HOME / MySQL 等）或未获授权而无法执行：直接设 completed=true，原因写进 blocked_reason，后续需要人工处理的事项写进 open_question。
- 不要返回 completed=false 等待用户或融融再确认；否则会陷入反复确认的死循环。`;

/** 提示词任务（kind=prompt）产物与开题纪律 — runner 按 kind 追加到初始任务提示词 */
export const PROMPT_TASK_TOPIC_RULE_BLOCK = `【提示词任务 · 可用 Pack 能力，但落 Pack 产物根必须开题】
- 提示词任务默认不建题；产物优先写任务提示词明确指定的路径（业务仓 / 工作区目录）。
- 若你判断需要借用 Pack 能力（skills/pack/、Pack 工作流）或把产物落到 Pack 产物根（../design-docs/<pack>/），必须先开题：
  1) 在该目录生成 task-topic.md（pack_id / topic / task_id / system_ids，system_ids 从 project_map 的系统 ID 填）；
  2) 同目录生成 topic-progress.md（summary / next），收口前更新账本。
  工具：node tools/topic/bh-topic-init.mjs --pack <pack_id> --topic <题名> --system-ids <ids>；账本用 /bh-update-topic-progress。
- 未开题前禁止在 ../design-docs/ 下创建任何产物；运行结束后系统会对本次新建且缺契约的题目录自动补契约与账本。`;

export const DEFAULT_USER_COMPLETION_ASK_PROMPT =
  "请说明本次任务是否已经做完。若尚未完成，说明进度；若有问题，直接问。";

/**
 * @param {string} [userPrompt]
 * @param {{ forceComplete?: boolean }} [opts]
 */
export function composeCompletionAskPrompt(userPrompt, opts = {}) {
  const user = String(userPrompt || "").trim() || DEFAULT_USER_COMPLETION_ASK_PROMPT;
  const parts = [user, SYSTEM_COMPLETION_ASK_PROMPT];
  if (opts?.forceComplete === true) parts.push(FORCE_COMPLETE_WORKER_BLOCK);
  return parts.join("\n\n");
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
 * 角色与目标块 — 让执行 Agent 明确「你是谁、在什么环境、要做什么」。
 * @param {string} [detail] 作业信息补充描述（如：本次作业：xxx（id）· 执行角色：build）
 */
export function composeRoleBlock(detail = "") {
  const d = String(detail || "").trim();
  const who = d
    ? `你是 blend-heart 定时任务（无人值守批跑）的执行 Agent。\n${d}`
    : "你是 blend-heart 定时任务（无人值守批跑）的执行 Agent。";
  return `${who}\n你的目标：独立完成「二、本次任务」中本机可执行的步骤，并按「三、执行要求」收口；不等待人工确认、不弹窗提问。`;
}

/**
 * 展示用清洗：去掉 env-gate 的 HTML 注释与内部「【本机工具环境】」标题，
 * 由「四、本机工具环境」节标题承担，避免同一标题出现两次。
 * @param {string} envGate
 */
function cleanEnvGateForPrompt(envGate) {
  return String(envGate || "")
    .replace(/<!--\s*\[bh-env-gate\]\s*begin\s*-->/gi, "")
    .replace(/<!--\s*\[bh-env-gate\]\s*end\s*-->/gi, "")
    .replace(/^\s*【本机工具环境】\s*/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * 初始任务 prompt 结构化组装：角色与目标 → 本次任务 → 执行要求 → 本机工具环境。
 * 无人值守任务执行规范与批跑运行纪律由系统提示词注入（composeExecutionSystem），不在用户消息内重复；
 * 空 prompt 也返回完整模板，保证角色与收口要求始终在场。
 * @param {string} [prompt]
 * @param {{ envGate?: string, role?: string, kind?: string }} [opts] envGate：本机工具环境门禁；role：角色块补充描述；kind：任务类型（prompt 追加产物/开题纪律）
 */
export function composeRunPrompt(prompt, opts = {}) {
  const base = String(prompt || "").trim();
  const envGate = String(opts.envGate || "").trim();
  const lines = [
    "# 定时任务执行指令（无人值守批跑）",
    "",
    "## 一、角色与目标",
    composeRoleBlock(opts.role),
    "",
    "## 二、本次任务",
    base || "（任务正文为空，请直接按「三、执行要求」收口。）",
    "",
    "## 三、执行要求",
    opts.nativeOutput ? "- 按本次任务规定的格式直接交付结果，无法完成时明确说明缺项。" : "- 本机可执行步骤做完后，按任务约定的 batch_completion JSON 回复收口；因环境缺失工具或未获授权无法执行的步骤写 blocked_reason，不返回 completed=false 干等。",
    "- 无人值守任务执行规范与批跑运行纪律已由系统提示词注入（优先级最高，压缩、续跑后依然有效），本条不重复。",
  ];
  if (envGate) {
    lines.push("", "## 四、本机工具环境", cleanEnvGateForPrompt(envGate));
  }
  if (String(opts.kind || "") === "prompt") {
    lines.push("", "## 五、提示词任务产物与开题", PROMPT_TASK_TOPIC_RULE_BLOCK);
  }
  return lines.join("\n");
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
/**
 * 首任务提示词落位后，Agent 全程零输出（无正文、无已完成工具、无在途工具）持续超过 silentMs，
 * 且不在完成确认/融触验收等待中、未达重试上限 → 判定为上游 LLM 静默失败，触发换新会话重发。
 * @param {{ zeroOutput: boolean, awaitingCompletionReply?: boolean, awaitingWorkerAfterRongrong?: boolean, elapsedSilentMs?: number, retries?: number, retryLimit?: number, silentMs?: number }} opts
 */
export function shouldRetryUpstreamSilent(opts) {
  if (opts?.awaitingCompletionReply || opts?.awaitingWorkerAfterRongrong) return false;
  if (!opts?.zeroOutput) return false;
  const silentMs = Number(opts?.silentMs || 45000);
  if (Number(opts?.elapsedSilentMs || 0) < silentMs) return false;
  const retries = Number(opts?.retries || 0);
  const retryLimit = Number(opts?.retryLimit ?? 1);
  return retries < retryLimit;
}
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
