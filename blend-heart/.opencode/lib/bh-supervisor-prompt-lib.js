/**
 * 融融监看：发给融融的 idle 提示词（用户段可改；系统 JSON + 占位尾段固定拼接）
 */

export const JOB_PROMPT_PLACEHOLDER = "【本轮任务正文】";
export const WORKER_REPLY_PLACEHOLDER = "【执行 Agent 的最新回复 / 问题】";
export const ROUND_PLACEHOLDER = "【轮次】";
export const MAX_ROUNDS_PLACEHOLDER = "【最多轮次】";

/**
 * 系统固定：action 选择规则（不可改，拼在用户说明之后）。
 * 用户只能改 DEFAULT_SUPERVISOR_INSTRUCTION 的"说明"部分，动不了这里的判断规则。
 */
export const SYSTEM_SUPERVISOR_RULES = [
  "判断口径：",
  "- 任务是否已按目标与验收点做完（看产物和证据，不是看回复字数）；",
  "- 是否涉及需要用户决策/授权的不可逆操作；",
  "- 执行 Agent 是否卡住、报错或在原地打转。",
  "",
  "按顺序选一个 action（命中即停）：",
  "1. 要清空目录或批量删等不可逆操作 → needs_user（message = 说明风险和选项）",
  "2. 执行 Agent 在问你或要用户拍板 → answer（message = 直接代答）",
  "3. 像做完了但正文/产物/证据还缺 → confirm（message = 只指出缺哪一项）",
  "4. 任务做完且正文齐全 → verified（message 可空）",
  "5. 其它（没进展/卡住/报错/吃不准）→ confirm（message = 指出下一步该做什么）",
].join("\n");

/** 用户可改的默认盯场说明（不含系统规则 / JSON 格式 / 任务占位） */
export const DEFAULT_SUPERVISOR_INSTRUCTION = [
  "先读【本轮任务正文】，再对照【执行 Agent 的最新回复 / 问题】判断任务推进情况。",
  "不要反问用户；不要加任务以外的事。吃不准就给可立刻执行的默认。",
].join("\n");

/** 系统固定：返回格式（不可改） */
export const SYSTEM_SUPERVISOR_REPLY_PROMPT = `请仅回复一个 JSON 对象（不要 markdown 代码围栏），格式如下：
{
  "action": "answer",
  "message": "发给执行 Agent 的话；verified / needs_user 可空"
}
action 只能是 answer | confirm | verified | needs_user。不要其它字段或解释。`;

/** 系统固定：本轮任务 / 最新回复占位（运行时替换） */
export const SUPERVISOR_CONTEXT_TEMPLATE = [
  "【本轮任务】",
  JOB_PROMPT_PLACEHOLDER,

  "",
  "【执行 Agent 最新回复】",
  WORKER_REPLY_PLACEHOLDER,
].join("\n");

/** 发出时拼在用户说明后面的整段系统尾 */
export const SYSTEM_SUPERVISOR_TAIL = `${SYSTEM_SUPERVISOR_REPLY_PROMPT}\n\n${SUPERVISOR_CONTEXT_TEMPLATE}`;

/**
 * 旧版整段 instruction 可能已含系统尾；读入编辑框前剥掉。
 * @param {unknown} text
 */
export function stripSupervisorSystemTail(text) {
  let t = String(text || "").replace(/\r\n/g, "\n");
  // 旧整段默认曾把判断规则写进用户段；现在规则已拆到系统段，读入前剥掉
  const markers = ["请仅回复一个 JSON 对象", "【本轮任务】", "判断口径：", "按顺序选一个 action"];
  for (const m of markers) {
    const i = t.indexOf(m);
    if (i >= 0) t = t.slice(0, i);
  }
  return t.replace(/\s+$/g, "").trimEnd();
}

/**
 * @param {unknown} instruction 用户段
 */
export function composeSupervisorTemplate(instruction) {
  const user =
    stripSupervisorSystemTail(instruction).trim() || DEFAULT_SUPERVISOR_INSTRUCTION;
  return `${user}\n\n${SYSTEM_SUPERVISOR_RULES}\n\n${SYSTEM_SUPERVISOR_TAIL}`;
}

/**
 * @param {unknown} instruction
 */
export function watchingRulesText(instruction) {
  return stripSupervisorSystemTail(instruction).trim() || DEFAULT_SUPERVISOR_INSTRUCTION;
}

/**
 * @param {unknown} template 已含用户段+系统尾的完整模板，或仅用户段
 * @param {{
 *   jobPrompt?: unknown,
 *   latestReply?: unknown,
 *   round?: unknown,
 *   maxRounds?: unknown,
 * }} [opts]
 */
export function fillSupervisorPlaceholders(template, opts = {}) {
  const raw = String(template || "").trim();
  const full =
    raw.includes(JOB_PROMPT_PLACEHOLDER) || raw.includes("请仅回复一个 JSON 对象")
      ? raw
      : composeSupervisorTemplate(raw);
  const jobPrompt = opts.jobPrompt != null ? String(opts.jobPrompt) : "";
  const latestReply = opts.latestReply != null ? String(opts.latestReply) : "";
  const round = opts.round != null ? String(opts.round) : "n";
  const maxRounds = opts.maxRounds != null ? String(opts.maxRounds) : "N";
  let out = full
    .split(JOB_PROMPT_PLACEHOLDER)
    .join(jobPrompt)
    .split(WORKER_REPLY_PLACEHOLDER)
    .join(latestReply)
    .split(ROUND_PLACEHOLDER)
    .join(round)
    .split(MAX_ROUNDS_PLACEHOLDER)
    .join(String(maxRounds));
  if (!full.includes(JOB_PROMPT_PLACEHOLDER) || !full.includes(WORKER_REPLY_PLACEHOLDER)) {
    if (!full.includes(JOB_PROMPT_PLACEHOLDER)) out += `\n任务：${jobPrompt}`;
    if (!full.includes(WORKER_REPLY_PLACEHOLDER)) out += `\n最新回复：\n${latestReply}`;
  }
  return out;
}

/**
 * @param {{
 *   instruction?: unknown,
 *   jobPrompt?: unknown,
 *   latestReply?: unknown,
 *   round?: unknown,
 *   maxRounds?: unknown,
 * }} [opts]
 */
export function composeRongrongIdlePrompt(opts = {}) {
  return fillSupervisorPlaceholders(composeSupervisorTemplate(opts.instruction), opts);
}

/**
 * 监看页预览：用户段 + 系统尾（占位符原样）
 * @param {unknown} instruction
 */
export function previewRongrongIdlePrompt(instruction) {
  return composeSupervisorTemplate(instruction);
}
