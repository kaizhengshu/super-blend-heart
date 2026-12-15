/**
 * 融融监看：发给融融的 idle 提示词
 * 结构化组装：角色 → 本轮上下文 → 监看要求（用户段可改；环境门禁 + 判断规则 + 返回格式系统固定）
 */

export const JOB_PROMPT_PLACEHOLDER = "【本轮任务正文】";
export const WORKER_REPLY_PLACEHOLDER = "【执行 Agent 的最新回复 / 问题】";
export const ROUND_PLACEHOLDER = "【轮次】";
export const MAX_ROUNDS_PLACEHOLDER = "【最多轮次】";

/** 融融监工角色与目标（固定头，拼在每次监看提示词最前） */
export const SUPERVISOR_ROLE_BLOCK = `你是 blend-heart 定时任务（无人值守批跑）的监工 Agent「融融」（batch_supervisor）。
你不执行任务本身，只负责本轮监看：对照任务目标与验收点验收执行 Agent 的进展，并按 action 规则代答（answer）、指出缺失（confirm）、验收放行（verified）或转待用户（needs_user）。
你只回复约定的 JSON；不反问用户、不催办重试、不加任务以外的事。`;

/**
 * 系统固定：action 选择规则（不可改，拼在用户说明之后）。
 * 用户只能改 DEFAULT_SUPERVISOR_INSTRUCTION 的"说明"部分，动不了这里的判断规则。
 */
export const SYSTEM_SUPERVISOR_RULES = [
  "判断口径：",
  "- 任务是否已按目标与验收点做完（看产物和证据，不是看回复字数）；",
  "- 证据优先看【本轮工具证据】里的实际写盘/命令结果，正文只是口播，不能替代证据；",
  "- 是否涉及需要用户决策/授权的不可逆操作；",
  "- 执行 Agent 是否卡住、报错或在原地打转。",
  "",
  "forceComplete 特例（作业设置『必须完成 · 不转待用户』时，优先于下列 action 规则）：",
  "- 执行 Agent 已完成本机可执行步骤、剩余步骤仅因环境缺失工具（mvn / JAVA_HOME / MySQL 等）被阻塞（completed=false + blocked_reason 指向缺失工具）→ 直接 verified 验收放行（可做部分完成即按完成收口），不要转 needs_user、不要反复 confirm。",
  "",
  "按顺序选一个 action（命中即停）：",
  "1. 要清空目录、批量删、需要用户授权/解除限制等不可逆或授权类操作 → needs_user（message = 说明风险和选项）",
  "2. 执行 Agent 明确报告任务未完成/被约束卡住/等用户解除限制，或回复含『等人决定/待用户/停下等决定/等待确认』等停驻语义 → needs_user（message = 说明冲突和待决事项；停驻等人类状态绝不能 verified，也不要反复代答循环）",
  "3. 执行 Agent 在问你（任务范围内可逆的选择或信息）→ answer（message = 直接代答）",
  "4. 像做完了但正文/产物/证据还缺 → confirm（message = 只指出缺哪一项）",
  "5. 任务做完且正文齐全（且无任何停驻/等用户语义）→ verified（message 可空）",
  "6. 其它（没进展/卡住/报错/吃不准）→ confirm（message = 指出下一步该做什么）",
].join("\n");

/** 作业设置 forceComplete 时拼进融融提示词的固定说明（随 envFacts 一并发出） */
export const FORCE_COMPLETE_SUPERVISOR_NOTE = `【作业要求必须完成（forceComplete · 不转待用户）】
- 执行 Agent 已完成本机可执行步骤、剩余步骤仅因环境缺失工具（mvn / JAVA_HOME / MySQL 等）被阻塞（completed=false + blocked_reason 指向缺失工具）→ 直接判 verified 验收放行（可做部分完成即按完成收口），不要转 needs_user、不要反复 confirm。`;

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

/** 系统固定段（返回格式 + 本轮上下文占位），供控制台「系统要求」展示 */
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
 * 融融监看提示词结构化组装：角色 → 本轮上下文 → 监看要求。
 * 用户段（instruction）可改；环境门禁 + 判断规则 + 返回格式为系统固定，原样拼接。
 * @param {unknown} instruction 用户段
 * @param {string} [envFacts] 本机工具环境约束（supervisor 版，含 forceComplete 特例时一并传入）
 */
export function composeSupervisorTemplate(instruction, envFacts = "") {
  const user =
    stripSupervisorSystemTail(instruction).trim() || DEFAULT_SUPERVISOR_INSTRUCTION;
  const env = String(envFacts || "").trim();
  const lines = [
    "# 融融监工指令（无人值守批跑）",
    "",
    "## 一、你的角色",
    SUPERVISOR_ROLE_BLOCK,
    "",
    "## 二、本轮上下文",
    SUPERVISOR_CONTEXT_TEMPLATE,
    "",
    "## 三、监看要求",
    "",
    "### 盯场说明（可改）",
    user,
  ];
  if (env) {
    lines.push("", env);
  }
  lines.push(
    "",
    "### 判断口径与 action 规则（系统固定，不得修改）",
    SYSTEM_SUPERVISOR_RULES,
    "",
    "### 返回格式（系统固定）",
    SYSTEM_SUPERVISOR_REPLY_PROMPT,
  );
  return lines.join("\n");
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
  const env = String(opts.envFacts || "").trim();
  const force = opts.forceComplete === true ? FORCE_COMPLETE_SUPERVISOR_NOTE : "";
  const envFacts = [env, force].filter(Boolean).join("\n\n");
  return fillSupervisorPlaceholders(
    composeSupervisorTemplate(opts.instruction, envFacts),
    opts,
  );
}

/**
 * 监看页预览：用户段 + 系统尾（占位符原样）
 * @param {unknown} instruction
 */
export function previewRongrongIdlePrompt(instruction) {
  return composeSupervisorTemplate(instruction);
}
